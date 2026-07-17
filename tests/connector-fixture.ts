import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { BrowserPublisher, BrowserPublishError } from '../src/server/services/browserPublisher.ts';
import type { Article, PublishAccount } from '../src/shared/types.ts';

const submissions: Record<string, { title: string; content: string; fileCount?: number }> = {};

async function body(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

const fixture = createServer(async (request, response) => {
  if (request.method === 'POST' && request.url?.startsWith('/collect/')) {
    submissions[request.url.slice('/collect/'.length)] = JSON.parse(await body(request));
    response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    return;
  }
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (request.url === '/toutiao') {
    response.end(`<!doctype html><meta charset="utf-8"><title>仿真头条发布</title>
      <textarea placeholder="请输入文章标题"></textarea>
      <div class="ProseMirror" contenteditable="true" data-placeholder="请输入正文"></div>
      <label><input type="radio" name="cover" value="none">无封面</label>
      <button id="publish">发布</button><p id="status"></p>
      <script>publish.onclick=async()=>{await fetch('/collect/toutiao',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:document.querySelector('textarea').value,content:document.querySelector('.ProseMirror').innerText})});status.textContent='发布成功'}</script>`);
    return;
  }
  if (request.url === '/xiaohongshu') {
    response.end(`<!doctype html><meta charset="utf-8"><title>仿真小红书发布</title>
      <button type="button">上传图文</button><input type="file" multiple accept="image/png">
      <input placeholder="填写标题"><textarea placeholder="填写正文"></textarea>
      <button id="publish">发布</button><p id="status"></p>
      <script>publish.onclick=async()=>{const file=document.querySelector('input[type=file]');await fetch('/collect/xiaohongshu',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:document.querySelector('input[placeholder]').value,content:document.querySelector('textarea').value,fileCount:file.files.length})});status.textContent='发布成功'}</script>`);
    return;
  }
  response.end('<!doctype html><meta charset="utf-8"><title>损坏的发布页</title><p>此页面故意没有标题和发布控件</p>');
});

await new Promise<void>(resolve => fixture.listen(0, '127.0.0.1', resolve));
const address = fixture.address();
assert.ok(address && typeof address !== 'string');
const origin = `http://127.0.0.1:${address.port}`;
const directory = await mkdtemp(path.join(os.tmpdir(), 'yunora-connectors-'));
delete process.env.YUNORA_PUBLISH_DRY_RUN;

const article: Article = {
  id: 'fixture-article', title: '真实连接器链路验证', topic: '自动发布测试', summary: '这是一篇不会离开本地仿真环境的验收文章。',
  content: '## 第一部分\n\n连接器应当填写标题和正文。\n\n## 第二部分\n\n小红书连接器还应生成并上传完整图文卡片。',
  status: 'ready', channel: 'toutiao', coverUrl: '', tags: ['连接器', '验收'], wordCount: 58, sourceIds: [],
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
};
const toutiao: PublishAccount = { id: 'fixture-toutiao', name: '仿真头条号', platform: 'toutiao', enabled: true, publishMode: 'publish' };
const xiaohongshu: PublishAccount = { id: 'fixture-xhs', name: '仿真小红书', platform: 'xiaohongshu', enabled: true, publishMode: 'publish' };

try {
  const publisher = new BrowserPublisher(path.join(directory, 'profiles'), {
    artifactRoot: path.join(directory, 'artifacts'),
    publishUrls: { toutiao: `${origin}/toutiao`, xiaohongshu: `${origin}/xiaohongshu` },
  });
  const toutiaoResult = await publisher.publish(article, toutiao);
  const xhsResult = await publisher.publish({ ...article, channel: 'xiaohongshu' }, xiaohongshu);
  assert.equal(toutiaoResult.status, 'submitted');
  assert.equal(xhsResult.status, 'submitted');
  assert.equal(submissions.toutiao.title, article.title);
  assert.match(submissions.toutiao.content, /连接器应当填写标题和正文/);
  assert.equal(submissions.xiaohongshu.title, article.title.slice(0, 20));
  assert.match(submissions.xiaohongshu.content, /验收文章/);
  assert.ok((submissions.xiaohongshu.fileCount || 0) >= 2, '小红书应上传封面和正文卡片');
  await publisher.closeAll();

  const broken = new BrowserPublisher(path.join(directory, 'broken-profiles'), {
    artifactRoot: path.join(directory, 'broken-artifacts'), publishUrls: { toutiao: `${origin}/broken` },
  });
  let failure: BrowserPublishError | undefined;
  try { await broken.publish(article, { ...toutiao, id: 'fixture-broken' }); }
  catch (error) { if (error instanceof BrowserPublishError) failure = error; else throw error; }
  assert.ok(failure, '损坏页面应返回带诊断信息的发布错误');
  assert.ok(failure.artifactUrl, '发布错误应包含诊断截图 URL');
  const filename = decodeURIComponent(failure.artifactUrl!.split('/').pop()!);
  assert.ok(existsSync(broken.artifactFilePath(filename)), '诊断截图应真实写入磁盘');
  await broken.closeAll();
  console.log(`CONNECTOR FIXTURE PASS: title/body fill, ${submissions.xiaohongshu.fileCount} Xiaohongshu cards uploaded, submit clicks, failure screenshot`);
} finally {
  await new Promise<void>(resolve => fixture.close(() => resolve()));
  await rm(directory, { recursive: true, force: true });
}
