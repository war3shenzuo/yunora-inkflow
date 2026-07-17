import dns from 'node:dns/promises';
import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import * as cheerio from 'cheerio';
import { marked } from 'marked';
import { z } from 'zod';
import type { AppSettings, Article, CoverAspect, CoverStyle, DistributionTask, GenerateRequest, GeneratedCover, GeneratedVisualImage, Job, Platform, PublishAccount, SocialFollow, Source, Template, VisualProject, VisualProjectInput, VisualProjectItem, VisualReference, VisualPreset, WechatRadarArticle, WechatRadarFeed, XEmbedProfile } from '../shared/types.js';
import { DistributionRunner, type AccountPublisher } from './distributionRunner.js';
import { JsonStore } from './store.js';
import { generateArticle, generateVisualPlan, generateVisualReferencePrompt, testModel, transformContent } from './services/ai.js';
import { BrowserPublisher } from './services/browserPublisher.js';
import { generateCodexArticleCover } from './services/codexImage.js';
import { getCodexCliStatus } from './services/codexCli.js';
import { generatedImageRoot, resolveGeneratedImage } from './services/generatedImages.js';
import { generateVisualProjectImage, renderVisualFinal, saveVisualReferenceImage } from './services/visualImages.js';
import { createZipArchive } from './services/zip.js';
import { checkSocialFollow, checkWechatRadarFeed, fetchTrends, fetchWechatRadarTrends } from './services/trends.js';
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
  visualReferenceIds: z.array(z.string().min(1).max(100)).max(3).default([]),
});
const visualProjectSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  topic: z.string().trim().min(2).max(200),
  contentPrompt: z.string().trim().min(2).max(2000),
  visualPrompt: z.string().trim().max(2000).default(''),
  visualReferenceIds: z.array(z.string().min(1).max(100)).max(3).default([]),
  negativePrompt: z.string().trim().max(1000).default(''),
  preset: z.enum(['photography', 'illustration', 'brand']).default('photography'),
  imageCount: z.number().int().min(1).max(9).default(6),
  width: z.number().int().min(512).max(2048).default(1080),
  height: z.number().int().min(512).max(2048).default(1440),
  textMode: z.enum(['none', 'cover-only', 'ai-copy', 'custom']).default('cover-only'),
  textPosition: z.enum(['top-left', 'top-center', 'center', 'bottom-left', 'bottom-center']).default('bottom-left'),
  textBackdrop: z.enum(['none', 'shadow', 'panel']).default('shadow'),
  typography: z.enum(['modern', 'editorial', 'bold']).default('modern'),
  textColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#ffffff'),
});
const visualItemSchema = z.object({
  id: z.string().min(1).max(100), order: z.number().int().min(0).max(20), role: z.enum(['cover', 'content']),
  purpose: z.string().max(300), imagePrompt: z.string().trim().min(2).max(2400), composition: z.string().max(500),
  overlayText: z.string().max(80), continuity: z.string().max(500), status: z.enum(['planned', 'queued', 'generating', 'ready', 'failed']),
  sourceImageUrl: z.string().max(500).optional(), finalImageUrl: z.string().max(500).optional(), error: z.string().max(1000).optional(),
  versions: z.array(z.object({ url: z.string().max(500), createdAt: z.string().max(60) })).max(12).default([]),
});
const visualProjectUpdateSchema = visualProjectSchema.partial().extend({ items: z.array(visualItemSchema).min(1).max(9).optional() });
const visualReferenceSchema = z.object({
  title: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(2).max(2400),
  imageData: z.string().max(2_800_000).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  preset: z.enum(['photography', 'illustration', 'brand']).default('photography'),
  source: z.enum(['manual', 'generated']).default('manual'),
});
const visualReferenceUpdateSchema = visualReferenceSchema.partial();
const visualReferencePromptSchema = z.object({
  description: z.string().trim().min(2).max(1000),
  preset: z.enum(['photography', 'illustration', 'brand']).default('photography'),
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
const wechatArticleUrlSchema = z.string().trim().url().max(2000).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.toLowerCase() === 'mp.weixin.qq.com';
  } catch { return false; }
}, '请填写 https://mp.weixin.qq.com 开头的公众号文章地址');
const wechatRadarArticleSchema = z.object({
  title: z.string().trim().min(2).max(200),
  accountName: z.string().trim().min(1).max(100),
  url: wechatArticleUrlSchema,
  excerpt: z.string().trim().max(1200).optional().or(z.literal('')),
  publishedAt: z.string().datetime({ offset: true }).optional(),
});
const wechatRadarFeedSchema = z.object({
  name: z.string().trim().min(1).max(100),
  url: z.string().trim().url().max(1000).refine(value => {
    try { return ['http:', 'https:'].includes(new URL(value).protocol); }
    catch { return false; }
  }, 'RSS 仅支持 HTTP/HTTPS 地址'),
  enabled: z.boolean().default(true),
  official: z.boolean().optional(),
});
const wechatRadarFeedUpdateSchema = z.object({ enabled: z.boolean() });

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
  if (url.username || url.password) throw new Error('地址不能包含账号密码');
  if (url.hostname === 'localhost' || url.hostname.endsWith('.local') || isPrivateIp(url.hostname)) throw new Error('不允许访问本机或内网地址');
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
  imageGenerator?: (article: Article, outputDirectory: string, input: { prompt?: string; style: CoverStyle; aspect: CoverAspect; visualReferenceIds?: string[]; visualReferences?: VisualReference[] }) => Promise<GeneratedCover>;
  visualImageGenerator?: (settings: AppSettings, project: VisualProject, item: VisualProjectItem, outputDirectory: string, references?: VisualReference[]) => Promise<GeneratedVisualImage>;
  visualRenderer?: (sourcePath: string, outputDirectory: string, project: VisualProject, item: VisualProjectItem) => Promise<string>;
}

export function createApp(store: JsonStore, services: AppServices = {}): express.Express {
  const app = express();
  const imageDirectory = generatedImageRoot(store.filePath);
  const activeImageGenerations = new Set<string>();
  const activeVisualGenerations = new Set<string>();
  const publisher: AccountPublisher = services.publisher || ((article, account) => publishArticle(article, account, { browserPublisher: services.browserPublisher, generatedImageRoot: imageDirectory }));
  const imageGenerator = services.imageGenerator || generateCodexArticleCover;
  const visualImageGenerator = services.visualImageGenerator || generateVisualProjectImage;
  const visualRenderer = services.visualRenderer || renderVisualFinal;
  const visualReferencesByIds = (ids: string[] = []): VisualReference[] => {
    const uniqueIds = [...new Set(ids)];
    const references = uniqueIds.map(id => store.snapshot.visualReferences.find(reference => reference.id === id)).filter((reference): reference is VisualReference => Boolean(reference));
    if (references.length !== uniqueIds.length) {
      const error = new Error('选择的视觉示例不存在或已被删除') as Error & { status?: number };
      error.status = 400;
      throw error;
    }
    return references;
  };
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

  const runVisualGeneration = async (projectId: string, itemIds?: string[]) => {
    if (activeVisualGenerations.has(projectId)) return;
    activeVisualGenerations.add(projectId);
    try {
      const project = findOr404(store.snapshot.visualProjects, projectId, '图片组');
      const visualReferences = visualReferencesByIds(project.visualReferenceIds);
      const targets = project.items.filter(item => !itemIds || itemIds.includes(item.id));
      if (!targets.length) throw new Error('没有可生成的图片规划');
      await store.mutate(() => {
        project.status = 'generating'; project.updatedAt = now();
        for (const item of targets) { item.status = 'queued'; item.error = undefined; }
      });
      for (const item of targets) {
        await store.mutate(() => { item.status = 'generating'; project.updatedAt = now(); });
        try {
          const generated = await visualImageGenerator(store.snapshot.settings, project, item, imageDirectory, visualReferences);
          await store.mutate(() => {
            if (item.finalImageUrl) item.versions = [...item.versions, { url: item.finalImageUrl, createdAt: now() }].slice(-12);
            item.sourceImageUrl = generated.sourceUrl; item.finalImageUrl = generated.finalUrl;
            item.status = 'ready'; item.error = undefined; project.updatedAt = now();
          });
        } catch (error) {
          await store.mutate(() => {
            item.status = 'failed'; item.error = error instanceof Error ? error.message : '图片生成失败'; project.updatedAt = now();
          });
        }
      }
      await store.mutate(() => {
        const ready = project.items.filter(item => item.status === 'ready').length;
        const failed = project.items.filter(item => item.status === 'failed').length;
        project.status = ready === project.items.length ? 'ready' : ready > 0 ? 'partial' : failed === project.items.length ? 'failed' : 'planned';
        project.updatedAt = now();
      });
    } catch (error) {
      const project = store.snapshot.visualProjects.find(entry => entry.id === projectId);
      if (project) await store.mutate(() => { project.status = project.items.some(item => item.status === 'ready') ? 'partial' : 'failed'; project.updatedAt = now(); });
    } finally { activeVisualGenerations.delete(projectId); }
  };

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
    if (store.snapshot.settings.imageProvider !== 'codex-cli') {
      const error = new Error('请先在系统设置的“图片模型”中启用 Codex ImageGen。') as Error & { status?: number };
      error.status = 409;
      throw error;
    }
    const input = coverSchema.parse(request.body) as { prompt?: string; style: CoverStyle; aspect: CoverAspect; visualReferenceIds: string[] };
    const visualReferences = visualReferencesByIds(input.visualReferenceIds);
    if (activeImageGenerations.has(article.id)) {
      const error = new Error('这篇文章已有一个封面生成任务正在运行，请稍候。') as Error & { status?: number };
      error.status = 409;
      throw error;
    }
    activeImageGenerations.add(article.id);
    try {
      const image = await imageGenerator(article, imageDirectory, { ...input, visualReferences });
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

  app.post('/api/visual-references/generate-prompt', asyncRoute(async (request, response) => {
    const input = visualReferencePromptSchema.parse(request.body);
    response.json(await generateVisualReferencePrompt(store.snapshot.settings, input.description, input.preset as VisualPreset));
  }));
  app.get('/api/visual-references', (request, response) => {
    const query = String(request.query.q || '').toLowerCase();
    response.json([...store.snapshot.visualReferences]
      .filter(reference => !query || `${reference.title} ${reference.prompt} ${reference.tags.join(' ')}`.toLowerCase().includes(query))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)));
  });
  app.get('/api/visual-references/:id', (request, response) => response.json(findOr404(store.snapshot.visualReferences, String(request.params.id), '视觉示例')));
  app.post('/api/visual-references', asyncRoute(async (request, response) => {
    const input = visualReferenceSchema.parse(request.body);
    const createdAt = now();
    const imageUrl = input.imageData ? await saveVisualReferenceImage(input.imageData, imageDirectory) : '';
    const reference: VisualReference = {
      id: store.id(), title: input.title, prompt: input.prompt, imageUrl, tags: input.tags,
      preset: input.preset, source: input.source, createdAt, updatedAt: createdAt,
    };
    await store.mutate(db => db.visualReferences.push(reference));
    response.status(201).json(reference);
  }));
  app.put('/api/visual-references/:id', asyncRoute(async (request, response) => {
    const reference = findOr404(store.snapshot.visualReferences, String(request.params.id), '视觉示例');
    const input = visualReferenceUpdateSchema.parse(request.body);
    const imageUrl = input.imageData ? await saveVisualReferenceImage(input.imageData, imageDirectory) : undefined;
    await store.mutate(() => {
      if (input.title !== undefined) reference.title = input.title;
      if (input.prompt !== undefined) reference.prompt = input.prompt;
      if (input.tags !== undefined) reference.tags = input.tags;
      if (input.preset !== undefined) reference.preset = input.preset;
      if (input.source !== undefined) reference.source = input.source;
      if (imageUrl !== undefined) reference.imageUrl = imageUrl;
      reference.updatedAt = now();
    });
    response.json(reference);
  }));
  app.delete('/api/visual-references/:id', asyncRoute(async (request, response) => {
    const reference = findOr404(store.snapshot.visualReferences, String(request.params.id), '视觉示例');
    await store.mutate(db => {
      db.visualReferences = db.visualReferences.filter(entry => entry.id !== reference.id);
      for (const project of db.visualProjects) project.visualReferenceIds = project.visualReferenceIds.filter(id => id !== reference.id);
    });
    response.status(204).end();
  }));
  app.post('/api/visual-references/:id/generate-image', asyncRoute(async (request, response) => {
    const reference = findOr404(store.snapshot.visualReferences, String(request.params.id), '视觉示例');
    const createdAt = now();
    const project: VisualProject = {
      id: `reference-${reference.id}`, title: reference.title, topic: reference.title,
      contentPrompt: '创建一张能够清晰展示这套视觉语言的通用风格样张', visualPrompt: reference.prompt,
      visualReferenceIds: [], negativePrompt: '文字、字母、数字、Logo、水印、二维码', preset: reference.preset,
      imageCount: 1, width: 1080, height: 1080, textMode: 'none', textPosition: 'bottom-left',
      textBackdrop: 'none', typography: 'modern', textColor: '#ffffff', status: 'generating', items: [],
      createdAt, updatedAt: createdAt,
    };
    const item: VisualProjectItem = {
      id: store.id(), order: 0, role: 'cover', purpose: '展示可复用视觉语言',
      imagePrompt: `创建一张视觉风格样张。${reference.prompt}`.slice(0, 2400),
      composition: '单一视觉焦点，清楚展示色彩、光线、材质和空间层次',
      overlayText: '', continuity: '作为后续图片的统一视觉基准', status: 'generating', versions: [],
    };
    const generated = await visualImageGenerator(
      store.snapshot.settings, project, item, imageDirectory, reference.imageUrl ? [reference] : [],
    );
    await store.mutate(() => { reference.imageUrl = generated.finalUrl; reference.source = 'generated'; reference.updatedAt = now(); });
    response.status(201).json(reference);
  }));

  app.get('/api/visual-projects', (request, response) => {
    const query = String(request.query.q || '').toLowerCase();
    response.json([...store.snapshot.visualProjects]
      .filter(project => !query || `${project.title} ${project.topic} ${project.contentPrompt}`.toLowerCase().includes(query))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)));
  });
  app.get('/api/visual-projects/:id', (request, response) => response.json(findOr404(store.snapshot.visualProjects, String(request.params.id), '图片组')));
  app.post('/api/visual-projects', asyncRoute(async (request, response) => {
    const input = visualProjectSchema.parse(request.body) as VisualProjectInput;
    visualReferencesByIds(input.visualReferenceIds);
    const createdAt = now();
    const project: VisualProject = {
      id: store.id(), title: input.title || input.topic, topic: input.topic, contentPrompt: input.contentPrompt,
      visualPrompt: input.visualPrompt || '', visualReferenceIds: input.visualReferenceIds || [],
      negativePrompt: input.negativePrompt || '', preset: input.preset,
      imageCount: input.imageCount, width: input.width, height: input.height, textMode: input.textMode,
      textPosition: input.textPosition, textBackdrop: input.textBackdrop, typography: input.typography,
      textColor: input.textColor, status: 'draft', items: [], createdAt, updatedAt: createdAt,
    };
    await store.mutate(db => db.visualProjects.push(project));
    response.status(201).json(project);
  }));
  app.put('/api/visual-projects/:id', asyncRoute(async (request, response) => {
    const project = findOr404(store.snapshot.visualProjects, String(request.params.id), '图片组');
    if (activeVisualGenerations.has(project.id)) {
      const error = new Error('图片组正在生成，完成后再修改规划') as Error & { status?: number }; error.status = 409; throw error;
    }
    const input = visualProjectUpdateSchema.parse(request.body);
    if (input.visualReferenceIds) visualReferencesByIds(input.visualReferenceIds);
    await store.mutate(() => {
      const { items, ...fields } = input;
      Object.assign(project, fields);
      if (items) {
        project.items = items.map((item, index) => ({ ...item, order: index, role: index === 0 ? 'cover' : 'content' }));
        project.imageCount = project.items.length;
        if (!['ready', 'partial'].includes(project.status)) project.status = 'planned';
      }
      project.title = project.title.trim() || project.topic;
      project.updatedAt = now();
    });
    response.json(project);
  }));
  app.delete('/api/visual-projects/:id', asyncRoute(async (request, response) => {
    const project = findOr404(store.snapshot.visualProjects, String(request.params.id), '图片组');
    if (activeVisualGenerations.has(project.id)) {
      const error = new Error('图片组正在生成，暂时不能删除') as Error & { status?: number }; error.status = 409; throw error;
    }
    await store.mutate(db => { db.visualProjects = db.visualProjects.filter(entry => entry.id !== project.id); });
    response.status(204).end();
  }));
  app.post('/api/visual-projects/:id/plan', asyncRoute(async (request, response) => {
    const project = findOr404(store.snapshot.visualProjects, String(request.params.id), '图片组');
    if (activeVisualGenerations.has(project.id)) {
      const error = new Error('图片组正在生成，暂时不能重建规划') as Error & { status?: number }; error.status = 409; throw error;
    }
    const plan = await generateVisualPlan(store.snapshot.settings, project, visualReferencesByIds(project.visualReferenceIds));
    await store.mutate(() => {
      project.items = plan.map((item, index) => ({ ...item, id: store.id(), order: index, role: index === 0 ? 'cover' : 'content' }));
      project.status = 'planned'; project.updatedAt = now();
    });
    response.json(project);
  }));
  app.post('/api/visual-projects/:id/generate', asyncRoute(async (request, response) => {
    const project = findOr404(store.snapshot.visualProjects, String(request.params.id), '图片组');
    if (activeVisualGenerations.has(project.id)) {
      const error = new Error('图片组已有生成任务正在运行') as Error & { status?: number }; error.status = 409; throw error;
    }
    if (project.items.length !== project.imageCount) throw new Error('图片规划数量与配置数量不一致，请先重新生成规划');
    await store.mutate(() => { project.status = 'generating'; project.updatedAt = now(); });
    void runVisualGeneration(project.id);
    response.status(202).json(project);
  }));
  app.post('/api/visual-projects/:id/items/:itemId/regenerate', asyncRoute(async (request, response) => {
    const project = findOr404(store.snapshot.visualProjects, String(request.params.id), '图片组');
    const item = findOr404(project.items, String(request.params.itemId), '图片规划');
    if (activeVisualGenerations.has(project.id)) {
      const error = new Error('图片组已有生成任务正在运行') as Error & { status?: number }; error.status = 409; throw error;
    }
    await store.mutate(() => { item.status = 'queued'; item.error = undefined; project.status = 'generating'; project.updatedAt = now(); });
    void runVisualGeneration(project.id, [item.id]);
    response.status(202).json(project);
  }));
  app.post('/api/visual-projects/:id/items/:itemId/render-text', asyncRoute(async (request, response) => {
    const project = findOr404(store.snapshot.visualProjects, String(request.params.id), '图片组');
    const item = findOr404(project.items, String(request.params.itemId), '图片规划');
    if (activeVisualGenerations.has(project.id)) {
      const error = new Error('图片组正在生成，完成后再更新文字') as Error & { status?: number }; error.status = 409; throw error;
    }
    const source = item.sourceImageUrl ? resolveGeneratedImage(imageDirectory, item.sourceImageUrl) : null;
    if (!source || !existsSync(source)) throw new Error('这张图片还没有可用于排版的底图');
    const finalUrl = await visualRenderer(source, imageDirectory, project, item);
    await store.mutate(() => {
      if (item.finalImageUrl) item.versions = [...item.versions, { url: item.finalImageUrl, createdAt: now() }].slice(-12);
      item.finalImageUrl = finalUrl; item.status = 'ready'; item.error = undefined; project.updatedAt = now();
    });
    response.json(project);
  }));
  app.get('/api/visual-projects/:id/items/:itemId/download', asyncRoute(async (request, response) => {
    const project = findOr404(store.snapshot.visualProjects, String(request.params.id), '图片组');
    const item = findOr404(project.items, String(request.params.itemId), '图片');
    const file = item.finalImageUrl ? resolveGeneratedImage(imageDirectory, item.finalImageUrl) : null;
    if (!file || !existsSync(file)) {
      const error = new Error('图片文件不存在') as Error & { status?: number }; error.status = 404; throw error;
    }
    const safeName = project.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || '图片组';
    response.type('image/jpeg').attachment(`${String(item.order + 1).padStart(2, '0')}-${safeName}.jpg`).send(await readFile(file));
  }));
  app.get('/api/visual-projects/:id/download', asyncRoute(async (request, response) => {
    const project = findOr404(store.snapshot.visualProjects, String(request.params.id), '图片组');
    const ready = project.items.filter(item => item.status === 'ready' && item.finalImageUrl).sort((left, right) => left.order - right.order);
    if (!ready.length) throw new Error('图片组还没有可下载的成品');
    const safeName = project.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || '图片组';
    const entries = await Promise.all(ready.map(async item => {
      const file = resolveGeneratedImage(imageDirectory, item.finalImageUrl || '');
      if (!file || !existsSync(file)) throw new Error(`第 ${item.order + 1} 张图片文件不存在`);
      return { name: `${String(item.order + 1).padStart(2, '0')}-${safeName}.jpg`, data: await readFile(file) };
    }));
    response.type('application/zip').attachment(`${safeName}.zip`).send(createZipArchive(entries));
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
  app.get('/api/trends', asyncRoute(async (request, response) => {
    const platform = String(request.query.platform || '微博');
    if (platform === '公众号热文') {
      return response.json(await fetchWechatRadarTrends(store.snapshot.wechatRadarArticles, store.snapshot.wechatRadarFeeds));
    }
    return response.json(await fetchTrends(platform, fetch, store.snapshot.settings));
  }));
  app.get('/api/wechat-radar/config', (_request, response) => response.json({
    articles: [...store.snapshot.wechatRadarArticles].sort((left, right) => right.publishedAt.localeCompare(left.publishedAt)),
    feeds: [...store.snapshot.wechatRadarFeeds].sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
  }));
  app.post('/api/wechat-radar/articles', asyncRoute(async (request, response) => {
    const input = wechatRadarArticleSchema.parse(request.body);
    if (store.snapshot.wechatRadarArticles.some(article => article.url === input.url)) {
      const error = new Error('这篇公众号文章已经收录') as Error & { status?: number };
      error.status = 409;
      throw error;
    }
    const createdAt = now();
    const article: WechatRadarArticle = {
      id: store.id(), title: input.title, accountName: input.accountName, url: input.url,
      excerpt: input.excerpt || undefined, publishedAt: input.publishedAt || createdAt, createdAt, updatedAt: createdAt,
    };
    await store.mutate(database => database.wechatRadarArticles.push(article));
    response.status(201).json(article);
  }));
  app.delete('/api/wechat-radar/articles/:id', asyncRoute(async (request, response) => {
    findOr404(store.snapshot.wechatRadarArticles, String(request.params.id), '公众号文章');
    await store.mutate(database => { database.wechatRadarArticles = database.wechatRadarArticles.filter(article => article.id !== String(request.params.id)); });
    response.status(204).end();
  }));
  app.post('/api/wechat-radar/feeds', asyncRoute(async (request, response) => {
    const input = wechatRadarFeedSchema.parse(request.body);
    if (store.snapshot.wechatRadarFeeds.some(feed => feed.url === input.url)) {
      const error = new Error('这个 RSS 订阅源已经添加') as Error & { status?: number };
      error.status = 409;
      throw error;
    }
    const createdAt = now();
    const feed: WechatRadarFeed = {
      id: store.id(), name: input.name, url: input.url, enabled: input.enabled, official: input.official,
      connectionStatus: 'unknown', createdAt, updatedAt: createdAt,
    };
    await store.mutate(database => database.wechatRadarFeeds.push(feed));
    response.status(201).json(feed);
  }));
  app.put('/api/wechat-radar/feeds/:id', asyncRoute(async (request, response) => {
    const feed = findOr404(store.snapshot.wechatRadarFeeds, String(request.params.id), 'RSS 订阅源');
    const input = wechatRadarFeedUpdateSchema.parse(request.body);
    await store.mutate(() => { feed.enabled = input.enabled; feed.updatedAt = now(); });
    response.json(feed);
  }));
  app.delete('/api/wechat-radar/feeds/:id', asyncRoute(async (request, response) => {
    findOr404(store.snapshot.wechatRadarFeeds, String(request.params.id), 'RSS 订阅源');
    await store.mutate(database => { database.wechatRadarFeeds = database.wechatRadarFeeds.filter(feed => feed.id !== String(request.params.id)); });
    response.status(204).end();
  }));
  app.post('/api/wechat-radar/feeds/:id/check', asyncRoute(async (request, response) => {
    const feed = findOr404(store.snapshot.wechatRadarFeeds, String(request.params.id), 'RSS 订阅源');
    const result = await checkWechatRadarFeed(feed);
    await store.mutate(() => {
      feed.connectionStatus = result.status;
      feed.connectionMessage = result.message;
      feed.connectionCheckedAt = now();
      feed.updatedAt = now();
    });
    response.json(result);
  }));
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
    response.json(await getCodexCliStatus(
      store.snapshot.settings.provider === 'codex-cli',
      store.snapshot.settings.imageProvider === 'codex-cli',
    ));
  }));
  app.put('/api/settings', asyncRoute(async (request, response) => {
    const current = store.snapshot.settings;
    const submitted = { ...request.body } as Record<string, unknown>;
    const next = { ...current, ...submitted } as AppSettings;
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
    if (!['demo', 'codex-cli'].includes(next.imageProvider)) next.imageProvider = current.imageProvider;
    await store.mutate(db => { db.settings = next; }); response.json(publicSettings(next));
  }));
  app.post('/api/settings/test', asyncRoute(async (request, response) => {
    const submitted = { ...request.body } as Record<string, unknown>;
    const merged = { ...store.snapshot.settings, ...submitted } as AppSettings;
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
