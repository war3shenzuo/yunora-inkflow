import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/server/app.ts';
import { DistributionRunner } from '../src/server/distributionRunner.ts';
import { buildCodexArgs, getCodexCliStatus, runCodexCli } from '../src/server/services/codexCli.ts';
import { publishArticle } from '../src/server/services/publisher.ts';
import { fetchSocialTrends, fetchTrends, fetchWechatRadarTrends } from '../src/server/services/trends.ts';
import { JsonStore } from '../src/server/store.ts';
import type { Article, DistributionTask, PublishAccount, Source, Template, VisualProject, VisualReference, WechatRadarArticle, WechatRadarFeed } from '../src/shared/types.ts';

let directory = '';
let store: JsonStore;
let app: ReturnType<typeof createApp>;
let distributionRunner: DistributionRunner;

before(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'yunora-test-'));
  store = new JsonStore(directory);
  await store.init();
  const publisher = async (_article: Article, account: PublishAccount) => ({ ok: true, status: 'submitted' as const, message: `[测试] 已提交到 ${account.name}` });
  const imageGenerator = async (_article: Article, outputDirectory: string, input: { prompt?: string; style: 'editorial' | 'technology' | 'warm' | 'minimal'; aspect: 'landscape' | 'wechat' | 'portrait' | 'square' }) => {
    const filename = 'cover-00000000-0000-4000-8000-000000000001.png';
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(path.join(outputDirectory, filename), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
    return { url: `/api/generated-images/${filename}`, filename, model: 'gpt-image-2' as const, prompt: input.prompt || '测试封面', style: input.style, aspect: input.aspect, width: 1280, height: 720, generatedAt: new Date().toISOString() };
  };
  distributionRunner = new DistributionRunner(store, publisher);
  app = createApp(store, { distributionRunner, publisher, imageGenerator });
  distributionRunner.start();
});

after(async () => { await rm(directory, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 }); });

describe('YUNORA InkFlow API', () => {
  it('reports health and seeded dashboard data', async () => {
    const health = await request(app).get('/api/health').expect(200);
    assert.equal(health.body.ok, true);
    const dashboard = await request(app).get('/api/dashboard').expect(200);
    assert.equal(dashboard.body.metrics.articles, 1);
    assert.ok(dashboard.body.metrics.totalWords > 100);
    const wechatRadar = await request(app).get('/api/wechat-radar/config').expect(200);
    assert.deepEqual(wechatRadar.body.feeds.map((feed: WechatRadarFeed) => feed.name), ['36氪 · 文章资讯', '美团技术团队', 'InfoQ 中文', '阮一峰的网络日志', 'Solidot 奇客']);
    assert.ok(wechatRadar.body.feeds.every((feed: WechatRadarFeed) => !feed.enabled));
  });

  it('creates, updates, duplicates and deletes an article', async () => {
    const created = await request(app).post('/api/articles').send({ title: '测试文章', content: '一段测试正文', channel: 'wechat' }).expect(201);
    const article = created.body as Article;
    assert.equal(article.title, '测试文章');
    assert.ok(article.wordCount > 0);

    const updated = await request(app).put(`/api/articles/${article.id}`).send({ title: '修改后的标题', status: 'ready', content: '修改后的正文内容' }).expect(200);
    assert.equal(updated.body.status, 'ready');
    assert.equal(updated.body.title, '修改后的标题');

    const duplicate = await request(app).post(`/api/articles/${article.id}/duplicate`).expect(201);
    assert.match(duplicate.body.title, /副本/);
    assert.notEqual(duplicate.body.id, article.id);

    await request(app).delete(`/api/articles/${article.id}`).expect(204);
    await request(app).get(`/api/articles/${article.id}`).expect(404);
  });

  it('generates a complete offline draft and transforms it', async () => {
    const generated = await request(app).post('/api/generate').send({
      topic: 'AI 如何改变内容团队', channel: 'wechat', audience: '内容从业者', tone: '清醒、具体', wordCount: 800,
      sourceIds: [], humanize: true, save: true,
    }).expect(201);
    assert.match(generated.body.title, /AI 如何改变内容团队/);
    assert.ok(generated.body.wordCount >= 700);
    assert.match(generated.body.content, /热点背后/);

    const transformed = await request(app).post('/api/transform').send({ action: 'titles', content: generated.body.content, instruction: '内容团队' }).expect(200);
    assert.match(transformed.body.content, /内容团队/);
  });

  it('generates, stores and serves an article cover through Codex ImageGen', async () => {
    const article = store.snapshot.articles[0];
    const previousImageProvider = store.snapshot.settings.imageProvider;
    await request(app).post(`/api/articles/${article.id}/generate-cover`).send({ prompt: '测试封面' }).expect(409);
    await request(app).put('/api/settings').send({ imageProvider: 'codex-cli' }).expect(200);
    try {
      const generated = await request(app).post(`/api/articles/${article.id}/generate-cover`).send({ prompt: '城市中的可信科技感', style: 'technology', aspect: 'landscape' }).expect(201);
      assert.equal(generated.body.image.model, 'gpt-image-2');
      assert.equal(generated.body.image.style, 'technology');
      assert.match(generated.body.article.coverUrl, /^\/api\/generated-images\/cover-/);
      assert.equal(store.snapshot.articles[0].coverUrl, generated.body.article.coverUrl);
      const image = await request(app).get(generated.body.image.url).expect(200);
      assert.match(image.headers['content-type'], /image\/png/);
      assert.ok(image.body.length > 40);
      await request(app).get('/api/generated-images/not-a-cover.png').expect(400);
    } finally {
      await store.mutate(db => { db.settings.imageProvider = previousImageProvider; db.articles[0].coverUrl = ''; });
    }
  });

  it('plans, generates, saves and downloads one visual project', async () => {
    const created = await request(app).post('/api/visual-projects').send({
      title: '夏日居家灵感', topic: '低成本提升出租屋质感', contentPrompt: '用自然光和真实生活细节呈现舒适空间',
      preset: 'photography', imageCount: 2, width: 600, height: 800, textMode: 'ai-copy',
      textPosition: 'bottom-left', textBackdrop: 'panel', typography: 'modern', textColor: '#ffffff',
    }).expect(201);
    let project = created.body as VisualProject;
    assert.equal(project.status, 'draft');
    project = (await request(app).post(`/api/visual-projects/${project.id}/plan`).expect(200)).body as VisualProject;
    assert.equal(project.status, 'planned');
    assert.equal(project.items.length, 2);
    assert.ok(project.items.every(item => item.imagePrompt.length > 10));

    project.items[0].overlayText = '住进夏天的光里';
    project = (await request(app).put(`/api/visual-projects/${project.id}`).send({ items: project.items }).expect(200)).body as VisualProject;
    await request(app).post(`/api/visual-projects/${project.id}/generate`).expect(202);
    for (let attempt = 0; attempt < 160; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 25));
      project = (await request(app).get(`/api/visual-projects/${project.id}`).expect(200)).body as VisualProject;
      if (project.status !== 'generating') break;
    }
    assert.equal(project.status, 'ready');
    assert.ok(project.items.every(item => item.sourceImageUrl?.startsWith('/api/generated-images/visual-source-')));
    assert.ok(project.items.every(item => item.finalImageUrl?.startsWith('/api/generated-images/visual-')));

    const previousFinal = project.items[0].finalImageUrl;
    project.items[0].overlayText = '更新后的准确中文';
    await request(app).put(`/api/visual-projects/${project.id}`).send({ items: project.items }).expect(200);
    project = (await request(app).post(`/api/visual-projects/${project.id}/items/${project.items[0].id}/render-text`).expect(200)).body as VisualProject;
    assert.notEqual(project.items[0].finalImageUrl, previousFinal);
    assert.ok(project.items[0].versions.some(version => version.url === previousFinal));

    const single = await request(app).get(`/api/visual-projects/${project.id}/items/${project.items[0].id}/download`).expect(200);
    assert.match(single.headers['content-type'], /image\/jpeg/);
    const archive = await request(app).get(`/api/visual-projects/${project.id}/download`).expect(200);
    assert.match(archive.headers['content-type'], /application\/zip/);
    assert.match(archive.headers['content-disposition'], /\.zip/);
    const listed = await request(app).get('/api/visual-projects?q=出租屋').expect(200);
    assert.ok(listed.body.some((item: VisualProject) => item.id === project.id));
  });

  it('creates visual references and reuses them in image planning', async () => {
    const suggested = await request(app).post('/api/visual-references/generate-prompt').send({
      description: '低饱和自然窗光，有轻微胶片颗粒的安静生活摄影', preset: 'photography',
    }).expect(200);
    assert.match(suggested.body.prompt, /自然|光线|色板/);

    const imageData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const created = await request(app).post('/api/visual-references').send({
      title: '安静窗光', prompt: '测试专用视觉方向：低饱和奶油色，自然窗光，可信材质，轻微胶片颗粒',
      preset: 'photography', tags: ['自然光', '低饱和'], imageData,
    }).expect(201);
    let reference = created.body as VisualReference;
    assert.match(reference.imageUrl, /^\/api\/generated-images\/visual-reference-/);
    await request(app).get(reference.imageUrl).expect(200).expect('Content-Type', /image\/jpeg/);

    const listed = await request(app).get('/api/visual-references?q=窗光').expect(200);
    assert.ok(listed.body.some((item: VisualReference) => item.id === reference.id));
    reference = (await request(app).put(`/api/visual-references/${reference.id}`).send({ tags: ['窗光', '胶片感'] }).expect(200)).body as VisualReference;
    assert.deepEqual(reference.tags, ['窗光', '胶片感']);

    const projectResponse = await request(app).post('/api/visual-projects').send({
      title: '引用视觉库测试', topic: '周末居家阅读', contentPrompt: '表现安静阅读时刻', visualReferenceIds: [reference.id],
      preset: 'photography', imageCount: 1, width: 600, height: 800, textMode: 'none',
      textPosition: 'bottom-left', textBackdrop: 'none', typography: 'modern', textColor: '#ffffff',
    }).expect(201);
    let project = projectResponse.body as VisualProject;
    assert.deepEqual(project.visualReferenceIds, [reference.id]);
    project = (await request(app).post(`/api/visual-projects/${project.id}/plan`).expect(200)).body as VisualProject;
    assert.match(project.items[0].imagePrompt, /测试专用视觉方向/);

    reference = (await request(app).post(`/api/visual-references/${reference.id}/generate-image`).expect(201)).body as VisualReference;
    assert.match(reference.imageUrl, /^\/api\/generated-images\/visual-/);
    await request(app).delete(`/api/visual-references/${reference.id}`).expect(204);
    project = (await request(app).get(`/api/visual-projects/${project.id}`).expect(200)).body as VisualProject;
    assert.deepEqual(project.visualReferenceIds, []);
  });

  it('supports template and knowledge-source CRUD', async () => {
    const templateResponse = await request(app).post('/api/templates').send({ name: '测试模板', category: '测试', content: '# {{title}}\n{{content}}', accent: '#123456' }).expect(201);
    const template = templateResponse.body as Template;
    assert.equal(template.accent, '#123456');
    await request(app).put(`/api/templates/${template.id}`).send({ description: '更新说明' }).expect(200);

    const sourceResponse = await request(app).post('/api/sources').send({ title: '研究笔记', type: 'text', content: '这是一条足够明确的研究素材，用来验证素材库的保存与读取。', tags: ['测试'] }).expect(201);
    const source = sourceResponse.body as Source;
    const sources = await request(app).get('/api/sources?q=研究').expect(200);
    assert.ok(sources.body.some((item: Source) => item.id === source.id));
    const topics = await request(app).post('/api/sources/suggest-topics').send({ sourceIds: [source.id] }).expect(200);
    assert.ok(topics.body.length >= 1);
  });

  it('parses technology RSS feeds and falls back when a source is unavailable', async () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
      <item><title>AI 终端进入产品验证期</title><link>https://example.com/ai-device</link><pubDate>${new Date().toUTCString()}</pubDate></item>
      <item><title>机器人团队开始关注真实交付</title><link>https://example.com/robot</link><pubDate>${new Date(Date.now() - 7_200_000).toUTCString()}</pubDate></item>
    </channel></rss>`;
    const mockFetch = (async () => new Response(rss, { status: 200, headers: { 'Content-Type': 'application/rss+xml' } })) as typeof fetch;
    const live = await fetchTrends('36氪', mockFetch);
    assert.equal(live.length, 2);
    assert.equal(live[0].source, 'live');
    assert.equal(live[0].platform, '36氪');
    assert.equal(live[0].url, 'https://example.com/ai-device');
    assert.match(live[0].heat, /刚刚|小时/);

    const failingFetch = (async () => { throw new Error('offline'); }) as typeof fetch;
    const fallback = await fetchTrends('少数派', failingFetch);
    assert.equal(fallback.length, 5);
    assert.ok(fallback.every(item => item.source === 'fallback' && item.platform === '少数派'));
  });

  it('aggregates configurable Bluesky, RSS and X follows with full source context', async () => {
    const calls: Array<{ url: string; authorization?: string }> = [];
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, authorization: headers.get('authorization') || undefined });
      if (url.includes('public.api.bsky.app')) return new Response(JSON.stringify({ feed: [{ post: {
        uri: 'at://did:plc:test/app.bsky.feed.post/abc123', author: { displayName: '测试大 V', handle: 'expert.bsky.social' },
        record: { text: '开源模型正在进入更重视真实产品体验的新阶段。', createdAt: '2026-07-17T01:00:00.000Z' }, likeCount: 42, repostCount: 5, replyCount: 3,
      } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('example.com/feed.xml')) return new Response(`<?xml version="1.0"?><rss><channel><item><title>官方发布新模型</title><link>https://example.com/news/model</link><description>包含性能、价格和开放范围。</description><pubDate>Thu, 17 Jul 2026 01:30:00 GMT</pubDate></item></channel></rss>`, { status: 200 });
      if (url.includes('api.x.com')) return new Response(JSON.stringify({
        data: [{ id: '100', text: 'We are releasing a new AI research update.', author_id: 'u1', created_at: '2026-07-17T02:00:00.000Z', public_metrics: { like_count: 120, retweet_count: 20, reply_count: 8 } }],
        includes: { users: [{ id: 'u1', name: 'AI Company', username: 'AICompany' }] },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      throw new Error(`unexpected URL: ${url}`);
    }) as typeof fetch;
    const items = await fetchSocialTrends({
      xBearerToken: 'x-secret-token',
      socialFollows: [
        { id: 'bsky', name: '测试大 V', type: 'bluesky', handle: 'expert.bsky.social', enabled: true },
        { id: 'rss', name: 'AI 公司', type: 'rss', handle: 'example.com', url: 'https://example.com/feed.xml', enabled: true, official: true },
        { id: 'x', name: 'AI Company', type: 'x', handle: 'AICompany', enabled: true, official: true },
      ],
    }, mockFetch, false);
    assert.equal(items.length, 3);
    assert.deepEqual(new Set(items.map(item => item.socialType)), new Set(['bluesky', 'rss', 'x']));
    assert.ok(items.every(item => item.author && item.excerpt && item.publishedAt));
    assert.equal(items.find(item => item.socialType === 'rss')?.official, true);
    assert.match(calls.find(call => call.url.includes('api.x.com'))?.url || '', /from%3AAICompany/);
    assert.equal(calls.find(call => call.url.includes('api.x.com'))?.authorization, 'Bearer x-secret-token');
    assert.equal(JSON.stringify(items).includes('x-secret-token'), false);
  });

  it('combines manually curated WeChat articles with opt-in RSS without client access', async () => {
    const manual: WechatRadarArticle = {
      id: 'manual-1', title: '人工确认的公众号文章', accountName: '测试公众号', url: 'https://mp.weixin.qq.com/s/manual-test',
      excerpt: '编辑人工填写的摘要。', publishedAt: '2026-07-17T03:00:00.000Z', createdAt: '2026-07-17T03:00:00.000Z', updatedAt: '2026-07-17T03:00:00.000Z',
    };
    const feed: WechatRadarFeed = {
      id: 'feed-1', name: '机构公开订阅', url: 'https://example.com/wechat-feed.xml', enabled: true, official: true,
      createdAt: '2026-07-17T03:00:00.000Z', updatedAt: '2026-07-17T03:00:00.000Z',
    };
    const mockFetch = (async () => new Response(`<?xml version="1.0"?><rss><channel><item><title>RSS 中的机构文章</title><link>https://example.com/articles/1</link><description>来自发布方主动提供的订阅。</description><pubDate>Thu, 17 Jul 2026 02:00:00 GMT</pubDate></item></channel></rss>`, { status: 200 })) as typeof fetch;
    const items = await fetchWechatRadarTrends([manual], [feed], mockFetch);
    assert.equal(items.length, 2);
    assert.equal(items[0].title, '人工确认的公众号文章');
    assert.equal(items[0].handle, '人工收录');
    assert.equal(items[1].author, '机构公开订阅');
    assert.equal(items[1].socialType, 'rss');
    assert.equal(items[1].official, true);
  });

  it('persists and validates free WeChat radar sources', async () => {
    await request(app).post('/api/wechat-radar/articles').send({
      title: '错误来源', accountName: '测试号', url: 'https://example.com/not-wechat', publishedAt: '2026-07-17T03:00:00.000Z',
    }).expect(400);
    const article = await request(app).post('/api/wechat-radar/articles').send({
      title: '值得关注的行业变化', accountName: '测试公众号', url: 'https://mp.weixin.qq.com/s/radar-test',
      excerpt: '人工填写，不解析公众号页面。', publishedAt: '2026-07-17T03:00:00.000Z',
    }).expect(201);
    await request(app).post('/api/wechat-radar/articles').send({
      title: '重复文章', accountName: '测试公众号', url: 'https://mp.weixin.qq.com/s/radar-test', publishedAt: '2026-07-17T03:00:00.000Z',
    }).expect(409);
    const feed = await request(app).post('/api/wechat-radar/feeds').send({
      name: '暂不启用的公开 RSS', url: 'https://example.com/feed.xml', enabled: false, official: true,
    }).expect(201);
    const config = await request(app).get('/api/wechat-radar/config').expect(200);
    assert.ok(config.body.articles.some((item: WechatRadarArticle) => item.id === article.body.id));
    assert.ok(config.body.feeds.some((item: WechatRadarFeed) => item.id === feed.body.id && !item.enabled));
    const trends = await request(app).get(`/api/trends?platform=${encodeURIComponent('公众号热文')}`).expect(200);
    assert.ok(trends.body.some((item: { title: string; handle: string }) => item.title === '值得关注的行业变化' && item.handle === '人工收录'));
    await request(app).delete(`/api/wechat-radar/feeds/${feed.body.id}`).expect(204);
    await request(app).delete(`/api/wechat-radar/articles/${article.body.id}`).expect(204);
  });

  it('exposes enabled X embed profiles without API credentials', async () => {
    const previousToken = store.snapshot.settings.xBearerToken;
    await store.mutate(db => { db.settings.xBearerToken = 'embed-secret-must-not-leak'; });
    try {
      const response = await request(app).get('/api/social/x-embeds').expect(200);
      assert.ok(response.body.length >= 3);
      assert.ok(response.body.every((profile: { handle: string; url: string }) => profile.handle && profile.url === `https://x.com/${profile.handle}`));
      assert.ok(response.body.some((profile: { handle: string }) => profile.handle === 'OpenAI'));
      assert.equal(JSON.stringify(response.body).includes('embed-secret-must-not-leak'), false);
      assert.equal(response.body.some((profile: Record<string, unknown>) => 'xBearerToken' in profile), false);
    } finally { await store.mutate(db => { db.settings.xBearerToken = previousToken; }); }
  });

  it('masks model, publishing and X API secrets when settings are read', async () => {
    await request(app).put('/api/settings').send({
      provider: 'openai-compatible', apiKey: 'secret-test-key', apiBase: 'https://example.com/v1', model: 'test-model',
      xBearerToken: 'x-secret-bearer',
      publishAccounts: [{ id: 'wx-test', name: '测试公众号', platform: 'wechat', enabled: true, appId: 'wx-id', appSecret: 'wechat-secret' }],
    }).expect(200);
    const settings = await request(app).get('/api/settings').expect(200);
    assert.equal(settings.body.hasApiKey, true);
    assert.equal(settings.body.apiKey, '••••••••••••');
    assert.equal(settings.body.hasXBearerToken, true);
    assert.equal(settings.body.xBearerToken, '••••••••••••');
    assert.equal(settings.body.publishAccounts[0].appSecret, '••••••••••••');
    assert.equal(JSON.stringify(settings.body).includes('secret-test-key'), false);
    assert.equal(JSON.stringify(settings.body).includes('wechat-secret'), false);
    assert.equal(JSON.stringify(settings.body).includes('x-secret-bearer'), false);
    await request(app).put('/api/settings').send({ apiKey: '••••••••••••', xBearerToken: '••••••••••••', temperature: 1.1, publishAccounts: settings.body.publishAccounts }).expect(200);
    assert.equal(store.snapshot.settings.apiKey, 'secret-test-key');
    assert.equal(store.snapshot.settings.publishAccounts[0].appSecret, 'wechat-secret');
    assert.equal(store.snapshot.settings.xBearerToken, 'x-secret-bearer');
  });

  it('configures text and image providers independently', async () => {
    const configured = await request(app).put('/api/settings').send({ provider: 'openai-compatible', imageProvider: 'codex-cli' }).expect(200);
    assert.equal(configured.body.provider, 'openai-compatible');
    assert.equal(configured.body.imageProvider, 'codex-cli');
    await request(app).put('/api/settings').send({ imageProvider: 'demo' }).expect(200);
    assert.equal(store.snapshot.settings.provider, 'openai-compatible');
    assert.equal(store.snapshot.settings.imageProvider, 'demo');
  });

  it('detects, enables and invokes a local Codex CLI executable', async () => {
    const fakeCli = path.join(directory, process.platform === 'win32' ? 'fake-codex.cmd' : 'fake-codex');
    const script = process.platform === 'win32'
      ? '@echo off\r\nif "%~1"=="--version" (echo codex-cli 9.9.9& exit /b 0)\r\nmore >nul\r\necho fake Codex response\r\n'
      : '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "codex-cli 9.9.9"; exit 0; fi\ncat >/dev/null\necho "fake Codex response"\n';
    await writeFile(fakeCli, script, 'utf8');
    if (process.platform !== 'win32') await chmod(fakeCli, 0o755);
    const previousExecutable = process.env.YUNORA_CODEX_EXECUTABLE;
    const previousProvider = store.snapshot.settings.provider;
    process.env.YUNORA_CODEX_EXECUTABLE = fakeCli;
    try {
      assert.deepEqual(buildCodexArgs('gpt-5').slice(-3), ['--model', 'gpt-5', '-']);
      assert.throws(() => buildCodexArgs('gpt-5 & whoami'), /不支持的字符/);

      await request(app).put('/api/settings').send({ provider: 'codex-cli', codexModel: '' }).expect(200);
      const status = await request(app).get('/api/codex-cli/status').expect(200);
      assert.equal(status.body.enabled, true);
      assert.equal(status.body.available, true);
      assert.equal(status.body.authenticated, true);
      assert.equal(status.body.transport, 'cli');
      assert.equal(status.body.imageGeneration.enabled, false);
      assert.match(status.body.version, /9\.9\.9/);

      assert.equal(await runCodexCli('只返回测试文字'), 'fake Codex response');
      const tested = await getCodexCliStatus(true);
      assert.equal(tested.lastRunOk, true);
      assert.ok(tested.lastRunAt);
    } finally {
      if (previousExecutable === undefined) delete process.env.YUNORA_CODEX_EXECUTABLE;
      else process.env.YUNORA_CODEX_EXECUTABLE = previousExecutable;
      await store.mutate(db => { db.settings.provider = previousProvider; });
    }
  });

  it('detects the project-local Codex SDK runtime without using the desktop app executable', async () => {
    const previousExecutable = process.env.YUNORA_CODEX_EXECUTABLE;
    delete process.env.YUNORA_CODEX_EXECUTABLE;
    try {
      const status = await getCodexCliStatus(false);
      assert.equal(status.available, true);
      assert.equal(status.transport, 'sdk');
      assert.match(status.executable, /codex-sdk/);
      assert.match(status.version || '', /codex-cli/);
    } finally {
      if (previousExecutable !== undefined) process.env.YUNORA_CODEX_EXECUTABLE = previousExecutable;
    }
  });

  it('uses the official WeChat draft and direct-publish endpoints', async () => {
    const calls: string[] = [];
    let uploadedCoverSize = 0;
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input); calls.push(url);
      if (url.includes('/cgi-bin/token')) return new Response(JSON.stringify({ access_token: 'token' }), { headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/material/add_material')) {
        const media = (init?.body as FormData).get('media');
        assert.ok(media instanceof Blob); uploadedCoverSize = media.size;
        return new Response(JSON.stringify({ media_id: 'cover-media' }), { headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/draft/add')) return new Response(JSON.stringify({ media_id: 'draft-media' }), { headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/freepublish/submit')) return new Response(JSON.stringify({ publish_id: 'publish-job' }), { headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/freepublish/get')) return new Response(JSON.stringify({ publish_status: 0, article_id: 'wx-article' }), { headers: { 'Content-Type': 'application/json' } });
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;
    const result = await publishArticle({ ...store.snapshot.articles[0], coverUrl: '' }, {
      id: 'wx-direct', name: '直发公众号', platform: 'wechat', enabled: true, appId: 'appid', appSecret: 'secret', publishMode: 'publish',
    }, { fetchImpl: mockFetch });
    assert.equal(result.status, 'published');
    assert.equal(result.externalId, 'wx-article');
    assert.match(result.message, /自动生成封面/);
    assert.ok(uploadedCoverSize > 1_000, '自动生成的微信公众号封面应为有效 PNG');
    assert.ok(calls.some(url => url.includes('/draft/add')));
    assert.ok(calls.some(url => url.includes('/freepublish/submit')));

    const generatedRoot = path.join(directory, 'generated-images');
    const filename = 'cover-00000000-0000-4000-8000-000000000002.png';
    await mkdir(generatedRoot, { recursive: true });
    await writeFile(path.join(generatedRoot, filename), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
    const localResult = await publishArticle({ ...store.snapshot.articles[0], coverUrl: `/api/generated-images/${filename}` }, {
      id: 'wx-local-cover', name: '本地封面公众号', platform: 'wechat', enabled: true, appId: 'appid', appSecret: 'secret', publishMode: 'publish',
    }, { fetchImpl: mockFetch, generatedImageRoot: generatedRoot });
    assert.equal(localResult.status, 'published');
    assert.equal(localResult.message.includes('自动生成封面'), false);
  });

  it('creates and completes one multi-account distribution task', async () => {
    const settings = store.snapshot.settings;
    await store.mutate(db => { db.settings.publishAccounts = [
      { id: 'dist-toutiao', name: '测试头条号', platform: 'toutiao', enabled: true, publishMode: 'publish' },
      { id: 'dist-xhs', name: '测试小红书', platform: 'xiaohongshu', enabled: true, publishMode: 'publish' },
    ]; });
    const created = await request(app).post(`/api/articles/${store.snapshot.articles[0].id}/distribute`).send({ accountIds: settings.publishAccounts.map(account => account.id) }).expect(202);
    let task = created.body as DistributionTask;
    for (let attempt = 0; attempt < 20 && !['completed', 'partial', 'failed'].includes(task.status); attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
      task = (await request(app).get(`/api/distributions/${task.id}`).expect(200)).body as DistributionTask;
    }
    assert.equal(task.status, 'completed');
    assert.equal(task.targets.length, 2);
    assert.ok(task.targets.every(target => target.status === 'submitted'));
  });

  it('creates a validated batch job', async () => {
    const response = await request(app).post('/api/jobs').send({ name: '回归测试任务', topics: ['选题一', '选题二'], channel: 'xiaohongshu' }).expect(201);
    assert.equal(response.body.status, 'pending');
    assert.equal(response.body.topics.length, 2);
    const jobs = await request(app).get('/api/jobs').expect(200);
    assert.ok(jobs.body.some((job: { name: string }) => job.name === '回归测试任务'));
  });

  it('enables optional HTTP authentication without hiding health checks', async () => {
    process.env.YUNORA_USER = 'editor';
    process.env.YUNORA_PASSWORD = 'test-password';
    try {
      await request(app).get('/api/health').expect(200);
      await request(app).get('/api/articles').expect(401);
      const authorized = await request(app).get('/api/articles').auth('editor', 'test-password').expect(200);
      assert.ok(Array.isArray(authorized.body));
    } finally {
      delete process.env.YUNORA_USER;
      delete process.env.YUNORA_PASSWORD;
    }
  });

  it('rejects invalid generation input with a 400', async () => {
    const response = await request(app).post('/api/generate').send({ topic: '', channel: 'invalid', wordCount: 20 }).expect(400);
    assert.equal(response.body.error.includes('['), true);
  });
});
