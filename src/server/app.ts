import dns from 'node:dns/promises';
import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import * as cheerio from 'cheerio';
import { marked } from 'marked';
import { z } from 'zod';
import type { AppSettings, Article, CoverAspect, CoverStyle, DistributionTask, GenerateRequest, GeneratedCover, Job, Platform, PublishAccount, SocialFollow, Source, Template, XEmbedProfile } from '../shared/types.js';
import { DistributionRunner, type AccountPublisher } from './distributionRunner.js';
import { JsonStore } from './store.js';
import { generateArticle, testModel, transformContent } from './services/ai.js';
import { BrowserPublisher } from './services/browserPublisher.js';
import { generateCodexArticleCover } from './services/codexImage.js';
import { getCodexCliStatus } from './services/codexCli.js';
import { generatedImageRoot, resolveGeneratedImage } from './services/generatedImages.js';
import { checkSocialFollow, fetchTrends } from './services/trends.js';
import { publishArticle, testWechatAccount } from './services/publisher.js';

const now = () => new Date().toISOString();
const countWords = (value: string) => value.replace(/\s|[#>*_`\-\[\]()]/g, '').length;
const asyncRoute = (handler: (request: Request, response: Response) => Promise<unknown>) =>
  (request: Request, response: Response, next: NextFunction) => { handler(request, response).catch(next); };

const platformSchema = z.enum(['wechat', 'xiaohongshu', 'toutiao', 'baijiahao', 'weibo', 'webhook']);
const generateSchema = z.object({
  topic: z.string().trim().min(2).max(200), brief: z.string().max(4000).optional(), channel: platformSchema,
  audience: z.string().max(200).default('泛知识读者'), tone: z.string().max(200).default('自然、准确'),
  wordCount: z.number().int().min(300).max(5000), templateId: z.string().optional(), trackId: z.string().optional(),
  sourceIds: z.array(z.string()).max(12).default([]), humanize: z.boolean().default(false), save: z.boolean().default(true),
});
const coverSchema = z.object({
  prompt: z.string().trim().max(1200).optional(),
  style: z.enum(['editorial', 'technology', 'warm', 'minimal']).default('editorial'),
  aspect: z.enum(['landscape', 'wechat', 'portrait', 'square']).default('landscape'),
});
const socialFollowSchema = z.object({
  id: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  type: z.enum(['bluesky', 'mastodon', 'rss', 'x']),
  handle: z.string().trim().min(1).max(240),
  url: z.string().trim().url().max(1000).optional().or(z.literal('')),
  enabled: z.boolean(),
  official: z.boolean().optional(),
  connectionStatus: z.enum(['unknown', 'connected', 'error']).optional(),
  connectionMessage: z.string().max(500).optional(),
  connectionCheckedAt: z.string().max(60).optional(),
}).superRefine((follow, context) => {
  if (follow.type === 'rss' && !follow.url) context.addIssue({ code: 'custom', path: ['url'], message: 'RSS 关注源必须填写订阅地址' });
  if (follow.type === 'x' && !/^[A-Za-z0-9_]{1,15}$/.test(follow.handle.replace(/^@/, ''))) context.addIssue({ code: 'custom', path: ['handle'], message: 'X Handle 应为 1–15 位字母、数字或下划线' });
  if (follow.type === 'mastodon' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(follow.handle.replace(/^@/, ''))) context.addIssue({ code: 'custom', path: ['handle'], message: 'Mastodon 账号格式应为 user@instance.social' });
});

function publicSettings(settings: AppSettings): AppSettings & { hasApiKey: boolean; hasXBearerToken: boolean } {
  return {
    ...settings,
    apiKey: settings.apiKey ? '••••••••••••' : '',
    xBearerToken: settings.xBearerToken ? '••••••••••••' : '',
    hasApiKey: Boolean(settings.apiKey),
    hasXBearerToken: Boolean(settings.xBearerToken),
    publishAccounts: settings.publishAccounts.map(account => ({
      ...account,
      appSecret: account.appSecret ? '••••••••••••' : '',
    })),
  };
}

function isPrivateIp(address: string): boolean {
  return /^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|fc|fd)/i.test(address) || /^172\.(1[6-9]|2\d|3[01])\./.test(address);
}

async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('仅支持 HTTP/HTTPS 地址');
  const records = await dns.lookup(url.hostname, { all: true });
  if (!records.length || records.some(record => isPrivateIp(record.address))) throw new Error('不允许访问本机或内网地址');
  return url;
}

async function fetchPublicPage(raw: string): Promise<globalThis.Response> {
  let url = await assertPublicUrl(raw);
  for (let redirects = 0; redirects < 5; redirects += 1) {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 YUNORA-InkFlow Reader/1.0' },
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status < 300 || response.status >= 400) return response;
    const location = response.headers.get('location');
    if (!location) throw new Error('网页重定向地址无效');
    url = await assertPublicUrl(new URL(location, url).toString());
  }
  throw new Error('网页重定向次数过多');
}

function findOr404<T extends { id: string }>(items: T[], id: string, label: string): T {
  const item = items.find(entry => entry.id === id);
  if (!item) {
    const error = new Error(`${label}不存在`) as Error & { status?: number };
    error.status = 404;
    throw error;
  }
  return item;
}

export interface AppServices {
  browserPublisher?: BrowserPublisher;
  distributionRunner?: DistributionRunner;
  publisher?: AccountPublisher;
  imageGenerator?: (article: Article, outputDirectory: string, input: { prompt?: string; style: CoverStyle; aspect: CoverAspect }) => Promise<GeneratedCover>;
}

export function createApp(store: JsonStore, services: AppServices = {}): express.Express {
  const app = express();
  const imageDirectory = generatedImageRoot(store.filePath);
  const activeImageGenerations = new Set<string>();
  const publisher: AccountPublisher = services.publisher || ((article, account) => publishArticle(article, account, { browserPublisher: services.browserPublisher, generatedImageRoot: imageDirectory }));
  const imageGenerator = services.imageGenerator || generateCodexArticleCover;
  app.disable('x-powered-by');
  app.use(express.json({ limit: '3mb' }));

  app.get('/api/health', (_request, response) => response.json({ ok: true, name: 'yunora-inkflow', time: now() }));
  app.use((request, response, next) => {
    const password = process.env.YUNORA_PASSWORD;
    if (!password) return next();
    const expected = Buffer.from(`${process.env.YUNORA_USER || 'yunora'}:${password}`).toString('base64');
    const provided = request.headers.authorization?.startsWith('Basic ') ? request.headers.authorization.slice(6) : '';
    const expectedBuffer = Buffer.from(expected); const providedBuffer = Buffer.from(provided);
    if (expectedBuffer.length === providedBuffer.length && timingSafeEqual(expectedBuffer, providedBuffer)) return next();
    response.setHeader('WWW-Authenticate', 'Basic realm="YUNORA InkFlow"');
    response.status(401).send('需要登录后访问 YUNORA昀光墨流');
  });

  app.get('/api/publish-artifacts/:filename', (request, response) => {
    if (!services.browserPublisher) return response.status(404).json({ error: '诊断文件不存在' });
    try {
      const file = services.browserPublisher.artifactFilePath(String(request.params.filename));
      if (!existsSync(file)) return response.status(404).json({ error: '诊断文件不存在' });
      return response.type('png').sendFile(file);
    } catch { return response.status(400).json({ error: '诊断文件名无效' }); }
  });
  app.get('/api/generated-images/:filename', (request, response) => {
    const file = resolveGeneratedImage(imageDirectory, String(request.params.filename));
    if (!file) return response.status(400).json({ error: '生成图片文件名无效' });
    if (!existsSync(file)) return response.status(404).json({ error: '生成图片不存在' });
    response.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    return response.sendFile(file);
  });

  app.get('/api/dashboard', (_request, response) => {
    const db = store.snapshot;
    const published = db.articles.filter(article => article.status === 'published').length;
    const totalWords = db.articles.reduce((sum, article) => sum + article.wordCount, 0);
    response.json({
      metrics: { articles: db.articles.length, published, sources: db.sources.length, totalWords },
      recentArticles: [...db.articles].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5),
      activeJobs: db.jobs.filter(job => ['pending', 'running'].includes(job.status)).slice(0, 5),
    });
  });

  app.get('/api/articles', (request, response) => {
    const query = String(request.query.q || '').toLowerCase();
    const status = String(request.query.status || 'all');
    const articles = [...store.snapshot.articles]
      .filter(article => status === 'all' || article.status === status)
      .filter(article => !query || `${article.title} ${article.topic} ${article.tags.join(' ')}`.toLowerCase().includes(query))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    response.json(articles);
  });
  app.get('/api/articles/:id', (request, response) => response.json(findOr404(store.snapshot.articles, String(request.params.id), '文章')));
  app.post('/api/articles', asyncRoute(async (request, response) => {
    const createdAt = now();
    const article: Article = {
      id: store.id(), title: String(request.body.title || '未命名文章'), topic: String(request.body.topic || ''), summary: String(request.body.summary || ''),
      content: String(request.body.content || ''), status: request.body.status || 'draft', channel: request.body.channel || 'wechat',
      coverUrl: String(request.body.coverUrl || ''), tags: Array.isArray(request.body.tags) ? request.body.tags.map(String).slice(0, 12) : [],
      wordCount: countWords(String(request.body.content || '')), sourceIds: Array.isArray(request.body.sourceIds) ? request.body.sourceIds : [],
      templateId: request.body.templateId, trackId: request.body.trackId, createdAt, updatedAt: createdAt,
    };
    await store.mutate(db => db.articles.push(article));
    response.status(201).json(article);
  }));
  app.put('/api/articles/:id', asyncRoute(async (request, response) => {
    const article = findOr404(store.snapshot.articles, String(request.params.id), '文章');
    const allowed = ['title', 'topic', 'summary', 'content', 'status', 'channel', 'coverUrl', 'tags', 'sourceIds', 'templateId', 'trackId'] as const;
    await store.mutate(() => {
      for (const key of allowed) if (request.body[key] !== undefined) Object.assign(article, { [key]: request.body[key] });
      article.wordCount = countWords(article.content); article.updatedAt = now();
    });
    response.json(article);
  }));
  app.delete('/api/articles/:id', asyncRoute(async (request, response) => {
    findOr404(store.snapshot.articles, String(request.params.id), '文章');
    await store.mutate(db => { db.articles = db.articles.filter(article => article.id !== String(request.params.id)); });
    response.status(204).end();
  }));
  app.post('/api/articles/:id/duplicate', asyncRoute(async (request, response) => {
    const source = findOr404(store.snapshot.articles, String(request.params.id), '文章');
    const createdAt = now();
    const copy: Article = { ...source, id: store.id(), title: `${source.title}（副本）`, status: 'draft', createdAt, updatedAt: createdAt, publishedAt: undefined, publishMessage: undefined };
    await store.mutate(db => db.articles.push(copy));
    response.status(201).json(copy);
  }));
  app.post('/api/articles/:id/generate-cover', asyncRoute(async (request, response) => {
    const article = findOr404(store.snapshot.articles, String(request.params.id), '文章');
    if (store.snapshot.settings.provider !== 'codex-cli') {
      const error = new Error('请先在系统设置中启用“本机 Codex CLI”，再使用内置生图。') as Error & { status?: number };
      error.status = 409;
      throw error;
    }
    const input = coverSchema.parse(request.body) as { prompt?: string; style: CoverStyle; aspect: CoverAspect };
    if (activeImageGenerations.has(article.id)) {
      const error = new Error('这篇文章已有一个封面生成任务正在运行，请稍候。') as Error & { status?: number };
      error.status = 409;
      throw error;
    }
    activeImageGenerations.add(article.id);
    try {
      const image = await imageGenerator(article, imageDirectory, input);
      await store.mutate(() => {
        article.coverUrl = image.url;
        article.updatedAt = now();
      });
      response.status(201).json({ article, image });
    } finally { activeImageGenerations.delete(article.id); }
  }));
  app.get('/api/articles/:id/export', asyncRoute(async (request, response) => {
    const article = findOr404(store.snapshot.articles, String(request.params.id), '文章');
    const format = String(request.query.format || 'markdown');
    const safeName = article.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
    if (format === 'html') {
      response.type('html').attachment(`${safeName}.html`).send(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${article.title}</title><body><article><h1>${article.title}</h1>${await marked(article.content)}</article></body></html>`);
    } else if (format === 'txt') {
      response.type('text/plain').attachment(`${safeName}.txt`).send(`${article.title}\n\n${article.content.replace(/[#*_>`]/g, '')}`);
    } else response.type('text/markdown').attachment(`${safeName}.md`).send(`# ${article.title}\n\n${article.content}`);
  }));
  app.post('/api/articles/:id/publish', asyncRoute(async (request, response) => {
    const article = findOr404(store.snapshot.articles, String(request.params.id), '文章');
    const account = findOr404(store.snapshot.settings.publishAccounts, String(request.body.accountId || ''), '发布账号');
    try {
      const result = await publisher(article, account);
      await store.mutate(() => {
        article.status = result.status === 'failed' || result.status === 'login_required' ? 'failed' : result.status === 'draft' ? 'ready' : 'published';
        if (result.status === 'published' || result.status === 'submitted') article.publishedAt = now();
        article.updatedAt = now(); article.publishMessage = result.message;
      });
      response.json(result);
    } catch (error) {
      await store.mutate(() => { article.status = 'failed'; article.updatedAt = now(); article.publishMessage = error instanceof Error ? error.message : '发布失败'; });
      throw error;
    }
  }));

  app.get('/api/distributions', (request, response) => {
    const articleId = String(request.query.articleId || '');
    response.json([...store.snapshot.distributions]
      .filter(task => !articleId || task.articleId === articleId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  });
  app.get('/api/distributions/:id', (request, response) => response.json(findOr404(store.snapshot.distributions, String(request.params.id), '分发任务')));
  app.post('/api/articles/:id/distribute', asyncRoute(async (request, response) => {
    if (!services.distributionRunner) {
      const error = new Error('统一分发服务未启动') as Error & { status?: number }; error.status = 503; throw error;
    }
    const article = findOr404(store.snapshot.articles, String(request.params.id), '文章');
    const accountIds = [...new Set(z.array(z.string()).min(1).max(20).parse(request.body.accountIds))];
    const accounts = accountIds.map(id => findOr404(store.snapshot.settings.publishAccounts, id, '发布账号'));
    if (accounts.some(account => !account.enabled)) throw new Error('选择的发布账号中包含已停用账号');
    const createdAt = now();
    const task: DistributionTask = {
      id: store.id(), articleId: article.id, articleTitle: article.title, status: 'pending', createdAt, updatedAt: createdAt,
      targets: accounts.map(account => ({ accountId: account.id, accountName: account.name, platform: account.platform, status: 'pending', message: '等待分发' })),
    };
    await store.mutate(db => db.distributions.push(task));
    services.distributionRunner.enqueue(task.id);
    response.status(202).json(task);
  }));
  app.post('/api/distributions/:id/retry', asyncRoute(async (request, response) => {
    if (!services.distributionRunner) {
      const error = new Error('统一分发服务未启动') as Error & { status?: number }; error.status = 503; throw error;
    }
    const previous = findOr404(store.snapshot.distributions, String(request.params.id), '分发任务');
    const retryTargets = previous.targets.filter(target => !['draft', 'submitted', 'published'].includes(target.status));
    if (!retryTargets.length) throw new Error('该任务没有需要重试的渠道');
    const article = findOr404(store.snapshot.articles, previous.articleId, '文章');
    const createdAt = now();
    const task: DistributionTask = {
      id: store.id(), articleId: article.id, articleTitle: article.title, status: 'pending', createdAt, updatedAt: createdAt,
      targets: retryTargets.map(target => ({ ...target, status: 'pending', message: '等待重试', startedAt: undefined, completedAt: undefined, externalId: undefined })),
    };
    await store.mutate(db => db.distributions.push(task));
    services.distributionRunner.enqueue(task.id);
    response.status(202).json(task);
  }));

  app.get('/api/templates', (_request, response) => response.json([...store.snapshot.templates].sort((a, b) => a.category.localeCompare(b.category))));
  app.post('/api/templates', asyncRoute(async (request, response) => {
    const createdAt = now();
    const template: Template = { id: store.id(), name: String(request.body.name || '新模板'), category: String(request.body.category || '自定义'), description: String(request.body.description || ''), accent: String(request.body.accent || '#b94b32'), content: String(request.body.content || '# {{title}}\n\n{{content}}'), createdAt, updatedAt: createdAt };
    await store.mutate(db => db.templates.push(template)); response.status(201).json(template);
  }));
  app.put('/api/templates/:id', asyncRoute(async (request, response) => {
    const template = findOr404(store.snapshot.templates, String(request.params.id), '模板');
    await store.mutate(() => { Object.assign(template, request.body, { id: template.id, updatedAt: now() }); }); response.json(template);
  }));
  app.delete('/api/templates/:id', asyncRoute(async (request, response) => {
    findOr404(store.snapshot.templates, String(request.params.id), '模板');
    await store.mutate(db => { db.templates = db.templates.filter(template => template.id !== String(request.params.id)); }); response.status(204).end();
  }));

  app.get('/api/sources', (request, response) => {
    const query = String(request.query.q || '').toLowerCase();
    response.json([...store.snapshot.sources].filter(source => !query || `${source.title} ${source.tags.join(' ')} ${source.content}`.toLowerCase().includes(query)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  });
  app.post('/api/sources', asyncRoute(async (request, response) => {
    const createdAt = now();
    const source: Source = { id: store.id(), title: String(request.body.title || '未命名素材'), type: request.body.type || 'text', url: request.body.url, content: String(request.body.content || '').slice(0, 200_000), tags: Array.isArray(request.body.tags) ? request.body.tags.map(String).slice(0, 20) : [], createdAt, updatedAt: createdAt };
    if (!source.content.trim()) throw new Error('素材内容不能为空');
    await store.mutate(db => db.sources.push(source)); response.status(201).json(source);
  }));
  app.put('/api/sources/:id', asyncRoute(async (request, response) => {
    const source = findOr404(store.snapshot.sources, String(request.params.id), '素材');
    await store.mutate(() => { Object.assign(source, request.body, { id: source.id, updatedAt: now() }); }); response.json(source);
  }));
  app.delete('/api/sources/:id', asyncRoute(async (request, response) => {
    findOr404(store.snapshot.sources, String(request.params.id), '素材');
    await store.mutate(db => { db.sources = db.sources.filter(source => source.id !== String(request.params.id)); }); response.status(204).end();
  }));
  app.post('/api/sources/import-url', asyncRoute(async (request, response) => {
    const url = await assertPublicUrl(String(request.body.url || ''));
    const pageResponse = await fetchPublicPage(url.toString());
    if (!pageResponse.ok) throw new Error(`网页读取失败 (${pageResponse.status})`);
    const html = (await pageResponse.text()).slice(0, 2_000_000); const $ = cheerio.load(html);
    $('script,style,noscript,svg,nav,footer,header,aside').remove();
    const title = $('meta[property="og:title"]').attr('content') || $('title').text().trim() || url.hostname;
    const content = ($('article').text() || $('main').text() || $('body').text()).replace(/\s+/g, ' ').trim().slice(0, 100_000);
    if (content.length < 80) throw new Error('网页中没有提取到足够的正文');
    const createdAt = now(); const source: Source = { id: store.id(), title, type: 'url', url: url.toString(), content, tags: [url.hostname], createdAt, updatedAt: createdAt };
    await store.mutate(db => db.sources.push(source)); response.status(201).json(source);
  }));
  app.post('/api/sources/suggest-topics', (request, response) => {
    const ids = Array.isArray(request.body.sourceIds) ? request.body.sourceIds : [];
    const sources = store.snapshot.sources.filter(source => ids.includes(source.id));
    const titles = sources.length ? sources.map(source => source.title) : store.snapshot.sources.slice(0, 4).map(source => source.title);
    response.json(titles.slice(0, 6).map((title, index) => ({ id: store.id(), title: `${title.slice(0, 30)}：${['被忽略的变化', '普通人的新机会', '三个关键判断'][index % 3]}`, score: 92 - index * 4, angle: ['反常识拆解', '具体场景切入', '趋势与行动'][index % 3] })));
  });

  app.get('/api/tracks', (_request, response) => response.json(store.snapshot.tracks));
  app.get('/api/trends', asyncRoute(async (request, response) => response.json(await fetchTrends(String(request.query.platform || '微博'), fetch, store.snapshot.settings))));
  app.get('/api/social/x-embeds', (_request, response) => {
    const profiles: XEmbedProfile[] = store.snapshot.settings.socialFollows
      .filter(follow => follow.enabled && follow.type === 'x')
      .map(follow => {
        const handle = follow.handle.replace(/^@/, '');
        return { id: follow.id, name: follow.name, handle, official: Boolean(follow.official), url: `https://x.com/${handle}` };
      });
    response.json(profiles);
  });

  app.post('/api/generate', asyncRoute(async (request, response) => {
    const input = generateSchema.parse(request.body) as GenerateRequest;
    const db = store.snapshot; const sources = db.sources.filter(source => input.sourceIds.includes(source.id));
    const template = input.templateId ? db.templates.find(entry => entry.id === input.templateId) : undefined;
    const track = input.trackId ? db.tracks.find(entry => entry.id === input.trackId) : undefined;
    let generated = await generateArticle(db.settings, input, { sources, template, track });
    if (input.humanize) generated = { ...generated, content: await transformContent(db.settings, generated.content, 'humanize') };
    if (!input.save) return response.json(generated);
    const createdAt = now(); const article: Article = { id: store.id(), topic: input.topic, ...generated, status: 'draft', channel: input.channel, coverUrl: '', wordCount: countWords(generated.content), sourceIds: input.sourceIds, templateId: input.templateId, trackId: input.trackId, createdAt, updatedAt: createdAt };
    await store.mutate(database => database.articles.push(article)); response.status(201).json(article);
  }));
  app.post('/api/transform', asyncRoute(async (request, response) => {
    const content = String(request.body.content || ''); if (!content.trim()) throw new Error('内容不能为空');
    const result = await transformContent(store.snapshot.settings, content, String(request.body.action || 'polish'), String(request.body.instruction || ''));
    response.json({ content: result });
  }));

  app.get('/api/settings', (_request, response) => response.json(publicSettings(store.snapshot.settings)));
  app.get('/api/codex-cli/status', asyncRoute(async (_request, response) => {
    response.json(await getCodexCliStatus(store.snapshot.settings.provider === 'codex-cli'));
  }));
  app.put('/api/settings', asyncRoute(async (request, response) => {
    const current = store.snapshot.settings;
    const next = { ...current, ...request.body } as AppSettings;
    delete (next as AppSettings & { hasApiKey?: boolean }).hasApiKey;
    delete (next as AppSettings & { hasXBearerToken?: boolean }).hasXBearerToken;
    if (!request.body.apiKey || String(request.body.apiKey).includes('••')) next.apiKey = current.apiKey;
    if (request.body.xBearerToken === undefined || String(request.body.xBearerToken).includes('••')) next.xBearerToken = current.xBearerToken;
    next.publishAccounts = (next.publishAccounts || []).map(account => {
      const previous = current.publishAccounts.find(item => item.id === account.id);
      const merged: PublishAccount = account.appSecret?.includes('••') ? { ...account, appSecret: previous?.appSecret || '' } : account;
      merged.publishMode ||= merged.platform === 'wechat' ? 'draft' : 'publish';
      merged.connectionStatus ||= merged.platform === 'webhook' ? 'connected' : previous?.connectionStatus || 'unknown';
      return merged;
    });
    next.temperature = Math.max(0, Math.min(2, Number(next.temperature) || 0.7));
    next.maxTokens = Math.max(256, Math.min(32_000, Number(next.maxTokens) || 5000));
    next.codexModel = String(next.codexModel || '').trim().slice(0, 120);
    next.xBearerToken = String(next.xBearerToken || '').trim().slice(0, 2000);
    next.socialFollows = z.array(socialFollowSchema).max(60).parse(next.socialFollows || []) as SocialFollow[];
    if (!['demo', 'openai-compatible', 'codex-cli'].includes(next.provider)) next.provider = current.provider;
    await store.mutate(db => { db.settings = next; }); response.json(publicSettings(next));
  }));
  app.post('/api/settings/test', asyncRoute(async (request, response) => {
    const merged = { ...store.snapshot.settings, ...request.body } as AppSettings;
    if (!request.body.apiKey || String(request.body.apiKey).includes('••')) merged.apiKey = store.snapshot.settings.apiKey;
    response.json({ ok: true, message: await testModel(merged) });
  }));
  app.post('/api/social-follows/:id/check', asyncRoute(async (request, response) => {
    const follow = findOr404(store.snapshot.settings.socialFollows, String(request.params.id), '关注源');
    const result = await checkSocialFollow(follow, store.snapshot.settings.xBearerToken);
    await store.mutate(() => {
      follow.connectionStatus = result.status;
      follow.connectionMessage = result.message;
      follow.connectionCheckedAt = now();
    });
    response.json(result);
  }));
  app.post('/api/publish-accounts/:id/connect', asyncRoute(async (request, response) => {
    const account = findOr404(store.snapshot.settings.publishAccounts, String(request.params.id), '发布账号');
    if (!services.browserPublisher || !['toutiao', 'xiaohongshu'].includes(account.platform)) throw new Error('该账号不使用浏览器登录');
    const result = await services.browserPublisher.openLogin(account);
    await store.mutate(() => { account.connectionStatus = result.status; account.connectionMessage = result.message; account.connectionCheckedAt = now(); });
    response.json(result);
  }));
  app.post('/api/publish-accounts/:id/check', asyncRoute(async (request, response) => {
    const account = findOr404(store.snapshot.settings.publishAccounts, String(request.params.id), '发布账号');
    const result = account.platform === 'wechat'
      ? await testWechatAccount(account)
      : ['toutiao', 'xiaohongshu'].includes(account.platform)
        ? services.browserPublisher ? await services.browserPublisher.checkConnection(account) : { status: 'error' as const, message: '浏览器发布服务未启动' }
        : { status: 'connected' as const, message: 'Webhook 将在实际分发时验证' };
    await store.mutate(() => { account.connectionStatus = result.status; account.connectionMessage = result.message; account.connectionCheckedAt = now(); });
    response.json(result);
  }));

  app.get('/api/jobs', (_request, response) => response.json([...store.snapshot.jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))));
  app.post('/api/jobs', asyncRoute(async (request, response) => {
    const topics = z.array(z.string().trim().min(2).max(200)).min(1).max(20).parse(request.body.topics);
    const createdAt = now(); const job: Job = { id: store.id(), name: String(request.body.name || `批量任务 ${createdAt.slice(5, 16).replace('T', ' ')}`), type: request.body.runAt ? 'scheduled' : 'batch', topics, channel: platformSchema.parse(request.body.channel || 'wechat') as Platform, status: 'pending', runAt: request.body.runAt, progress: 0, articleIds: [], createdAt, updatedAt: createdAt };
    await store.mutate(db => db.jobs.push(job)); response.status(201).json(job);
  }));
  app.delete('/api/jobs/:id', asyncRoute(async (request, response) => {
    const job = findOr404(store.snapshot.jobs, String(request.params.id), '任务');
    await store.mutate(() => { job.status = 'cancelled'; job.updatedAt = now(); }); response.status(204).end();
  }));

  const clientDir = path.join(process.cwd(), 'dist', 'client');
  app.use(express.static(clientDir));
  app.get('*path', (request, response, next) => {
    if (request.path.startsWith('/api/')) return next();
    response.sendFile(path.join(clientDir, 'index.html'));
  });

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    const typed = error as Error & { status?: number; issues?: unknown };
    const status = typed.status || (typed instanceof z.ZodError ? 400 : 500);
    response.status(status).json({ error: typed.message || '服务器内部错误', details: typed instanceof z.ZodError ? typed.issues : undefined });
  });
  return app;
}
