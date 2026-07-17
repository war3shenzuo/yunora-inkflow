import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium, type BrowserContext, type Locator, type Page } from 'playwright-core';
import sharp from 'sharp';
import type { Article, Platform, PublishAccount, PublishOutcome } from '../../shared/types.js';
import { resolveGeneratedImage } from './generatedImages.js';

const defaultPublishUrls: Partial<Record<Platform, string>> = {
  toutiao: 'https://mp.toutiao.com/profile_v4/graphic/publish',
  xiaohongshu: 'https://creator.xiaohongshu.com/publish/publish?source=official',
};

export interface ConnectionResult {
  status: 'connected' | 'login_required' | 'error';
  message: string;
}

export interface BrowserPublishResult {
  ok: boolean;
  status: PublishOutcome;
  message: string;
  artifactUrl?: string;
}

export interface BrowserPublisherOptions {
  publishUrls?: Partial<Record<Platform, string>>;
  artifactRoot?: string;
  generatedImageRoot?: string;
}

interface OpenContext {
  context: BrowserContext;
  headed: boolean;
}

export class LoginRequiredError extends Error {}
export class BrowserPublishError extends Error {
  constructor(message: string, readonly artifactUrl?: string) { super(message); }
}

function plainText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[character] || character);
}

function splitCards(value: string, maximum = 560): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const paragraph of value.split(/\n+/).map(item => item.trim()).filter(Boolean)) {
    if (paragraph.length > maximum) {
      if (current) { chunks.push(current); current = ''; }
      for (let offset = 0; offset < paragraph.length; offset += maximum) chunks.push(paragraph.slice(offset, offset + maximum));
      continue;
    }
    const next = current ? `${current}\n\n${paragraph}` : paragraph;
    if (next.length > maximum) { chunks.push(current); current = paragraph; } else current = next;
  }
  if (current) chunks.push(current);
  return chunks;
}

async function firstVisible(page: Page, selectors: string[], timeout = 1_200): Promise<Locator | null> {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    try { if (await locator.isVisible({ timeout })) return locator; } catch { /* Try the next stable selector. */ }
  }
  return null;
}

async function fillEditable(page: Page, selectors: string[], value: string, label: string): Promise<void> {
  const locator = await firstVisible(page, selectors);
  if (!locator) throw new Error(`未找到${label}输入框，平台页面可能已更新`);
  const tagName = await locator.evaluate(element => element.tagName.toLowerCase());
  if (['input', 'textarea'].includes(tagName)) await locator.fill(value);
  else {
    await locator.click();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.insertText(value);
  }
}

function platformLabel(platform: Platform): string {
  return platform === 'toutiao' ? '头条号' : platform === 'xiaohongshu' ? '小红书' : platform;
}

export class BrowserPublisher {
  private readonly contexts = new Map<string, OpenContext>();
  readonly artifactRoot: string;

  constructor(private readonly profileRoot: string, private readonly options: BrowserPublisherOptions = {}) {
    this.artifactRoot = options.artifactRoot || path.join(path.dirname(profileRoot), 'publish-artifacts');
  }

  private publishUrl(platform: Platform): string | undefined {
    return this.options.publishUrls?.[platform] || defaultPublishUrls[platform];
  }

  private profileDirectory(account: PublishAccount): string {
    return path.join(this.profileRoot, account.id.replace(/[^a-zA-Z0-9_-]/g, '_'));
  }

  private async launch(account: PublishAccount, headed: boolean): Promise<BrowserContext> {
    const existing = this.contexts.get(account.id);
    if (existing && existing.headed === headed) return existing.context;
    if (existing) await this.close(account.id);
    const directory = this.profileDirectory(account);
    await mkdir(directory, { recursive: true });
    const executablePath = process.env.YUNORA_BROWSER_EXECUTABLE;
    const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const options = {
      headless: !headed,
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      viewport: { width: 1440, height: 980 },
      ...(executablePath ? { executablePath } : process.platform === 'win32' && existsSync(edgePath) ? { channel: 'msedge' as const } : {}),
    };
    try {
      const context = await chromium.launchPersistentContext(directory, options);
      this.contexts.set(account.id, { context, headed });
      context.on('close', () => this.contexts.delete(account.id));
      return context;
    } catch (error) {
      throw new Error(`无法启动发布浏览器：${error instanceof Error ? error.message : '请安装 Edge/Chromium，或设置 YUNORA_BROWSER_EXECUTABLE'}`);
    }
  }

  private async pageFor(account: PublishAccount, headed: boolean): Promise<Page> {
    const url = this.publishUrl(account.platform);
    if (!url) throw new Error('该账号不是浏览器发布渠道');
    const context = await this.launch(account, headed);
    const page = context.pages()[0] || await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForTimeout(1_500);
    return page;
  }

  private async isLoginPage(page: Page, platform: Platform): Promise<boolean> {
    const url = page.url();
    if (/\/login|\/auth\/page\/login/i.test(url)) return true;
    const markers = platform === 'toutiao'
      ? ['text=扫码登录', 'input[placeholder="手机号"]', 'input[placeholder="验证码"]']
      : ['text=短信登录', 'input[placeholder="手机号"]', 'input[placeholder="验证码"]'];
    return Boolean(await firstVisible(page, markers, 500));
  }

  async openLogin(account: PublishAccount): Promise<ConnectionResult> {
    if (!this.publishUrl(account.platform)) return { status: 'error', message: '该渠道不需要浏览器登录' };
    await this.pageFor(account, true);
    return { status: 'login_required', message: `已打开${platformLabel(account.platform)}登录窗口，请完成登录后回到昀光墨流点击“检测登录”` };
  }

  async checkConnection(account: PublishAccount): Promise<ConnectionResult> {
    if (!this.publishUrl(account.platform)) return { status: 'error', message: '该渠道不需要浏览器登录' };
    const hadContext = this.contexts.has(account.id);
    try {
      const page = await this.pageFor(account, hadContext ? this.contexts.get(account.id)!.headed : false);
      const loginRequired = await this.isLoginPage(page, account.platform);
      if (!loginRequired) {
        await this.close(account.id);
        return { status: 'connected', message: `${platformLabel(account.platform)}登录有效，可以自动分发` };
      }
      if (!hadContext) await this.close(account.id);
      return { status: 'login_required', message: `${platformLabel(account.platform)}尚未登录或登录已过期` };
    } catch (error) {
      if (!hadContext) await this.close(account.id);
      return { status: 'error', message: error instanceof Error ? error.message : '检测登录失败' };
    }
  }

  async publish(article: Article, account: PublishAccount): Promise<BrowserPublishResult> {
    if (process.env.YUNORA_PUBLISH_DRY_RUN === '1') {
      return { ok: true, status: 'submitted', message: `[演练] 已模拟提交到${platformLabel(account.platform)}` };
    }
    const page = await this.pageFor(account, false);
    try {
      if (await this.isLoginPage(page, account.platform)) throw new LoginRequiredError(`${platformLabel(account.platform)}登录已过期，请在系统设置中重新连接`);
      return account.platform === 'toutiao' ? await this.publishToutiao(page, article, account) : await this.publishXiaohongshu(page, article, account);
    } catch (error) {
      if (error instanceof LoginRequiredError) throw error;
      const artifactUrl = await this.captureFailure(page, account);
      throw new BrowserPublishError(error instanceof Error ? error.message : '浏览器发布失败', artifactUrl);
    } finally {
      await this.close(account.id);
    }
  }

  private async captureFailure(page: Page, account: PublishAccount): Promise<string | undefined> {
    try {
      await mkdir(this.artifactRoot, { recursive: true });
      const filename = `${account.platform}-${account.id.replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now()}.png`;
      await page.screenshot({ path: path.join(this.artifactRoot, filename), fullPage: true });
      return `/api/publish-artifacts/${encodeURIComponent(filename)}`;
    } catch { return undefined; }
  }

  private async assertSubmissionAccepted(page: Page, platform: Platform): Promise<void> {
    await page.waitForTimeout(2_000);
    if (await this.isLoginPage(page, platform)) throw new LoginRequiredError(`${platformLabel(platform)}登录在提交时失效，请重新连接后重试`);
    const candidates = page.locator('[role="alert"], [class*="error"], [class*="Error"], [class*="toast"], [class*="Toast"]');
    const count = Math.min(await candidates.count(), 30);
    for (let index = 0; index < count; index += 1) {
      const item = candidates.nth(index);
      if (!await item.isVisible().catch(() => false)) continue;
      const message = (await item.innerText().catch(() => '')).trim();
      if (/(发布失败|提交失败|上传失败|标题.*(?:不能为空|必填)|正文.*(?:不能为空|必填)|内容.*违规|操作过于频繁|请稍后重试)/.test(message)) {
        throw new Error(`${platformLabel(platform)}未接受提交：${message.slice(0, 180)}`);
      }
    }
  }

  artifactFilePath(filename: string): string {
    if (!/^[a-zA-Z0-9_.-]+\.png$/.test(filename)) throw new Error('无效的诊断文件名');
    return path.join(this.artifactRoot, filename);
  }

  private async publishToutiao(page: Page, article: Article, account: PublishAccount): Promise<BrowserPublishResult> {
    await fillEditable(page, [
      'textarea[placeholder*="文章标题"]', 'input[placeholder*="文章标题"]',
      '[contenteditable="true"][data-placeholder*="标题"]', '[contenteditable="true"][placeholder*="标题"]',
    ], article.title.slice(0, 30), '头条标题');
    await fillEditable(page, [
      '.ProseMirror[contenteditable="true"]', '.ql-editor[contenteditable="true"]',
      '[contenteditable="true"][data-placeholder*="正文"]', '[contenteditable="true"][data-placeholder*="内容"]',
    ], plainText(article.content), '头条正文');

    const generatedCover = this.options.generatedImageRoot ? resolveGeneratedImage(this.options.generatedImageRoot, article.coverUrl) : null;
    let coverUploaded = false;
    if (generatedCover && existsSync(generatedCover)) {
      for (const selector of ['[class*="cover"] input[type="file"]', '[class*="Cover"] input[type="file"]', 'input[type="file"][data-testid*="cover"]']) {
        const coverInput = page.locator(selector).first();
        if (await coverInput.count()) {
          await coverInput.setInputFiles(generatedCover);
          await page.waitForTimeout(1_000);
          coverUploaded = true;
          break;
        }
      }
    }
    if (!coverUploaded) {
      const noCover = await firstVisible(page, ['text=无封面', 'label:has-text("无封面")'], 600);
      if (noCover) await noCover.click();
    }
    const buttonText = account.publishMode === 'draft' ? /^(存草稿|保存草稿)$/ : /^(发布|发表|确认发布)$/;
    let button = page.getByRole('button', { name: buttonText }).last();
    if (!await button.isVisible({ timeout: 1_500 }).catch(() => false)) {
      button = page.locator(account.publishMode === 'draft' ? 'button:has-text("草稿")' : 'button:has-text("发布")').last();
    }
    if (!await button.isVisible({ timeout: 1_500 }).catch(() => false)) throw new Error('未找到头条发布按钮，平台页面可能已更新');
    await button.click();
    const confirm = page.getByRole('button', { name: /^(确认发布|确认|继续发布)$/ }).last();
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click();
    await this.assertSubmissionAccepted(page, account.platform);
    return account.publishMode === 'draft'
      ? { ok: true, status: 'draft', message: `已自动保存到头条号“${account.name}”草稿箱` }
      : { ok: true, status: 'submitted', message: `已自动提交到头条号“${account.name}”，等待平台审核` };
  }

  private async renderXiaohongshuCards(page: Page, article: Article, directory: string): Promise<string[]> {
    const content = plainText(article.content);
    const chunks = splitCards(content);
    if (chunks.length > 15) throw new Error('文章过长，转换后超过小红书单篇最多 16 张内容卡片，请精简后重试');
    const output: string[] = [];
    const generatedCover = this.options.generatedImageRoot ? resolveGeneratedImage(this.options.generatedImageRoot, article.coverUrl) : null;
    const hasGeneratedCover = Boolean(generatedCover && existsSync(generatedCover));
    const cards = hasGeneratedCover
      ? chunks.map((body, index) => ({ title: `${article.title} · ${index + 1}/${chunks.length}`, body, cover: false }))
      : [{ title: article.title, body: article.summary || '向下翻阅完整内容', cover: true }, ...chunks.map((body, index) => ({ title: `${article.title} · ${index + 1}/${chunks.length}`, body, cover: false }))];
    await page.setViewportSize({ width: 1080, height: 1440 });
    if (hasGeneratedCover && generatedCover) {
      const file = path.join(directory, 'card-01.png');
      await sharp(generatedCover).rotate().resize(1080, 1440, { fit: 'cover', position: 'attention' }).png().toFile(file);
      output.push(file);
    }
    for (let index = 0; index < cards.length; index += 1) {
      const card = cards[index];
      const displayIndex = output.length + 1;
      const total = cards.length + (hasGeneratedCover ? 1 : 0);
      await page.setContent(`<!doctype html><meta charset="utf-8"><style>
        *{box-sizing:border-box}body{margin:0;width:1080px;height:1440px;background:${card.cover ? '#f4efe6' : '#fbfaf7'};color:#181715;font-family:"Microsoft YaHei","PingFang SC",sans-serif;padding:96px;display:flex;flex-direction:column}
        .brand{font-size:26px;letter-spacing:4px;color:#a44a36}.rule{width:84px;height:7px;background:#b94b32;margin:36px 0 54px}h1{font-size:${card.cover ? 76 : 40}px;line-height:1.28;margin:0;white-space:pre-wrap}p{font-size:${card.cover ? 38 : 34}px;line-height:1.75;white-space:pre-wrap;margin:52px 0 0;flex:1}.foot{display:flex;justify-content:space-between;font-size:24px;color:#766f67;border-top:2px solid #d9d2c8;padding-top:28px}
      </style><body><div class="brand">YUNORA · 昀光墨流</div><div class="rule"></div><h1>${escapeHtml(card.title)}</h1><p>${escapeHtml(card.body)}</p><div class="foot"><span>${displayIndex} / ${total}</span><span>收藏后慢慢读</span></div></body>`);
      const file = path.join(directory, `card-${String(displayIndex).padStart(2, '0')}.png`);
      await page.screenshot({ path: file, type: 'png' });
      output.push(file);
    }
    return output;
  }

  private async publishXiaohongshu(page: Page, article: Article, account: PublishAccount): Promise<BrowserPublishResult> {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'yunora-xhs-'));
    try {
      const cardPage = await page.context().newPage();
      const files = await this.renderXiaohongshuCards(cardPage, article, directory);
      await cardPage.close();
      const imageTab = await firstVisible(page, ['text=上传图文', 'text=发布图文'], 800);
      if (imageTab) await imageTab.click();
      const fileInput = page.locator('input[type="file"]').first();
      if (!await fileInput.count()) throw new Error('未找到小红书图片上传入口，平台页面可能已更新');
      await fileInput.setInputFiles(files);
      await page.waitForTimeout(3_000);
      await fillEditable(page, [
        'input[placeholder*="填写标题"]', 'textarea[placeholder*="填写标题"]',
        'input[placeholder*="标题"]', 'textarea[placeholder*="标题"]',
      ], article.title.slice(0, 20), '小红书标题');
      const tags = article.tags.slice(0, 5).map(tag => `#${tag.replace(/^#/, '')}`).join(' ');
      const caption = `${article.summary || plainText(article.content).slice(0, 260)}\n\n${tags}`.trim().slice(0, 900);
      await fillEditable(page, [
        'textarea[placeholder*="填写正文"]', 'textarea[placeholder*="描述"]',
        '.ProseMirror[contenteditable="true"]', '.ql-editor[contenteditable="true"]',
        '[contenteditable="true"][data-placeholder*="正文"]',
      ], caption, '小红书正文');
      const buttonText = account.publishMode === 'draft' ? /^(存草稿|保存草稿)$/ : /^(发布|发布笔记|确认发布)$/;
      let button = page.getByRole('button', { name: buttonText }).last();
      if (!await button.isVisible({ timeout: 1_500 }).catch(() => false)) button = page.locator(account.publishMode === 'draft' ? 'button:has-text("草稿")' : 'button:has-text("发布")').last();
      if (!await button.isVisible({ timeout: 1_500 }).catch(() => false)) throw new Error('未找到小红书发布按钮，平台页面可能已更新');
      await button.click();
      const confirm = page.getByRole('button', { name: /^(确认发布|确认|继续发布)$/ }).last();
      if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click();
      await this.assertSubmissionAccepted(page, account.platform);
      return account.publishMode === 'draft'
        ? { ok: true, status: 'draft', message: `已自动保存到小红书“${account.name}”草稿箱` }
        : { ok: true, status: 'submitted', message: `已将全文转换为 ${files.length} 张图文卡片并提交到小红书“${account.name}”` };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  async close(accountId: string): Promise<void> {
    const open = this.contexts.get(accountId);
    if (!open) return;
    this.contexts.delete(accountId);
    await open.context.close().catch(() => undefined);
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.contexts.keys()].map(id => this.close(id)));
  }
}
