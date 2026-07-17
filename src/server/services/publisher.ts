import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { marked } from 'marked';
import sharp from 'sharp';
import type { Article, PublishAccount, PublishOutcome } from '../../shared/types.js';
import { BrowserPublisher, LoginRequiredError } from './browserPublisher.js';
import { resolveGeneratedImage } from './generatedImages.js';

export interface PublishResult {
  ok: boolean;
  status: PublishOutcome;
  message: string;
  externalId?: string;
  artifactUrl?: string;
}

export interface PublisherDependencies {
  fetchImpl?: typeof fetch;
  browserPublisher?: BrowserPublisher;
  generatedImageRoot?: string;
}

interface WechatResponse {
  errcode?: number;
  errmsg?: string;
  access_token?: string;
  media_id?: string;
  publish_id?: string;
  publish_status?: number;
  article_id?: string;
}

const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character] || character);
}

async function generatedWechatCover(article: Article): Promise<Buffer> {
  const compact = article.title.replace(/\s+/g, ' ').trim() || 'YUNORA昀光墨流内容创作';
  const lines = Array.from({ length: 3 }, (_, index) => compact.slice(index * 14, (index + 1) * 14)).filter(Boolean);
  const title = lines.map((line, index) => `<text x="72" y="${158 + index * 72}" font-size="54" font-weight="700" fill="#fffdf8">${escapeXml(line)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="383">
    <rect width="900" height="383" fill="#171915"/><rect x="0" y="0" width="18" height="383" fill="#c55238"/>
    <circle cx="808" cy="78" r="126" fill="#2b7368" opacity=".72"/><circle cx="842" cy="342" r="96" fill="#c55238" opacity=".45"/>
    <text x="72" y="72" font-family="Arial,sans-serif" font-size="23" letter-spacing="5" fill="#d46e55">YUNORA · EDITORIAL</text>
    <g font-family="Microsoft YaHei,PingFang SC,Noto Sans CJK SC,sans-serif">${title}</g>
  </svg>`;
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}

function assertWechat(data: WechatResponse, fallback: string): WechatResponse {
  if (data.errcode && data.errcode !== 0) throw new Error(`${fallback}：${data.errmsg || `错误码 ${data.errcode}`}`);
  return data;
}

async function getWechatToken(account: PublishAccount, fetchImpl: typeof fetch): Promise<string> {
  if (!account.appId || !account.appSecret) throw new Error('微信公众号 AppID/AppSecret 未配置');
  const response = await fetchImpl(`https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(account.appId)}&secret=${encodeURIComponent(account.appSecret)}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`获取微信 access_token 失败：HTTP ${response.status}`);
  const data = assertWechat(await response.json() as WechatResponse, '获取微信 access_token 失败');
  if (!data.access_token) throw new Error(data.errmsg || '获取微信 access_token 失败');
  return data.access_token;
}

export async function testWechatAccount(account: PublishAccount, fetchImpl: typeof fetch = fetch): Promise<{ status: 'connected' | 'error'; message: string }> {
  try {
    await getWechatToken(account, fetchImpl);
    return { status: 'connected', message: `微信公众号“${account.name}”接口连接正常` };
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '微信公众号连接失败' };
  }
}

async function publishWebhook(article: Article, account: PublishAccount, fetchImpl: typeof fetch): Promise<PublishResult> {
  if (!account.webhookUrl) throw new Error('该账号未配置 Webhook URL');
  const url = new URL(account.webhookUrl);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Webhook 只支持 HTTP/HTTPS');
  const response = await fetchImpl(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'article.publish', article }), signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Webhook 返回 ${response.status}`);
  return { ok: true, status: 'submitted', message: `已推送到 ${account.name}` };
}

function imageMime(file: string): string {
  const extension = path.extname(file).toLowerCase();
  return extension === '.png' ? 'image/png' : extension === '.webp' ? 'image/webp' : 'image/jpeg';
}

async function publishWechat(article: Article, account: PublishAccount, fetchImpl: typeof fetch, generatedImageDirectory?: string): Promise<PublishResult> {
  const token = await getWechatToken(account, fetchImpl);
  let coverBlob: Blob;
  let generatedCover = false;
  if (article.coverUrl) {
    const localFile = generatedImageDirectory ? resolveGeneratedImage(generatedImageDirectory, article.coverUrl) : null;
    if (localFile) {
      const buffer = await readFile(localFile).catch(() => { throw new Error('本地生成的文章封面不存在，请重新生成'); });
      coverBlob = new Blob([new Uint8Array(buffer)], { type: imageMime(localFile) });
    } else {
      const imageResponse = await fetchImpl(article.coverUrl, { signal: AbortSignal.timeout(20_000) });
      if (!imageResponse.ok) throw new Error('无法下载文章封面');
      coverBlob = await imageResponse.blob();
    }
  } else {
    const generated = await generatedWechatCover(article);
    const arrayBuffer = new ArrayBuffer(generated.byteLength);
    new Uint8Array(arrayBuffer).set(generated);
    coverBlob = new Blob([arrayBuffer], { type: 'image/png' });
    generatedCover = true;
  }
  const form = new FormData();
  form.append('media', coverBlob, generatedCover ? 'yunora-cover.png' : 'cover.jpg');
  const mediaResponse = await fetchImpl(`https://api.weixin.qq.com/cgi-bin/material/add_material?access_token=${token}&type=image`, { method: 'POST', body: form });
  const mediaData = assertWechat(await mediaResponse.json() as WechatResponse, '上传微信封面失败');
  if (!mediaData.media_id) throw new Error(mediaData.errmsg || '上传微信封面失败');

  const draftResponse = await fetchImpl(`https://api.weixin.qq.com/cgi-bin/draft/add?access_token=${token}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ articles: [{
      title: article.title.slice(0, 64), author: account.author || '', digest: article.summary.slice(0, 120),
      content: await marked(article.content), thumb_media_id: mediaData.media_id,
      need_open_comment: 0, only_fans_can_comment: 0,
    }] }),
  });
  const draftData = assertWechat(await draftResponse.json() as WechatResponse, '创建微信草稿失败');
  if (!draftData.media_id) throw new Error(draftData.errmsg || '创建微信草稿失败');
  if (account.publishMode !== 'publish') {
    return { ok: true, status: 'draft', message: `已保存到微信公众号“${account.name}”草稿箱${generatedCover ? '（已自动生成封面）' : ''}`, externalId: draftData.media_id };
  }

  const submitResponse = await fetchImpl(`https://api.weixin.qq.com/cgi-bin/freepublish/submit?access_token=${token}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ media_id: draftData.media_id }),
  });
  const submitData = assertWechat(await submitResponse.json() as WechatResponse, '提交微信公众号发布失败');
  if (!submitData.publish_id) throw new Error(submitData.errmsg || '微信公众号未返回发布任务 ID');

  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (attempt) await wait(2_000);
    const statusResponse = await fetchImpl(`https://api.weixin.qq.com/cgi-bin/freepublish/get?access_token=${token}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ publish_id: submitData.publish_id }),
    });
    const statusData = assertWechat(await statusResponse.json() as WechatResponse, '查询微信公众号发布状态失败');
    if (statusData.publish_status === 0) {
      return { ok: true, status: 'published', message: `已直接发布到微信公众号“${account.name}”${generatedCover ? '（已自动生成封面）' : ''}`, externalId: statusData.article_id || submitData.publish_id };
    }
    if (typeof statusData.publish_status === 'number' && statusData.publish_status > 1) {
      throw new Error(`微信公众号发布失败（状态 ${statusData.publish_status}）：${statusData.errmsg || '请到公众号后台查看原因'}`);
    }
  }
  return { ok: true, status: 'submitted', message: `已提交微信公众号“${account.name}”发布任务，平台仍在处理中`, externalId: submitData.publish_id };
}

export async function publishArticle(article: Article, account: PublishAccount, dependencies: PublisherDependencies = {}): Promise<PublishResult> {
  if (!account.enabled) throw new Error('发布账号已停用');
  const fetchImpl = dependencies.fetchImpl || fetch;
  if (account.platform === 'wechat') return publishWechat(article, account, fetchImpl, dependencies.generatedImageRoot);
  if (account.platform === 'toutiao' || account.platform === 'xiaohongshu') {
    if (!dependencies.browserPublisher) throw new Error('浏览器发布服务未启动');
    try { return await dependencies.browserPublisher.publish(article, account); }
    catch (error) {
      if (error instanceof LoginRequiredError) return { ok: false, status: 'login_required', message: error.message };
      throw error;
    }
  }
  return publishWebhook(article, account, fetchImpl);
}
