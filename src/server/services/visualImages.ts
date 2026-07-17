import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Codex } from '@openai/codex-sdk';
import sharp from 'sharp';
import type { AppSettings, GeneratedVisualImage, VisualProject, VisualProjectItem, VisualReference } from '../../shared/types.js';
import { generatedImageUrl, resolveGeneratedImage } from './generatedImages.js';

const DEFAULT_TIMEOUT_MS = 420_000;
const supportedImage = /\.(?:png|jpe?g|webp)$/i;
sharp.cache(false);

const presetDirections = {
  photography: '真实摄影、自然光、可信材质、克制景深和明确视觉主体，避免过度摆拍',
  illustration: '统一笔触与有限色板的系列插画，具有叙事细节、清晰轮廓和稳定角色设定',
  brand: '高级而克制的品牌视觉，利落构图、统一品牌色、清晰层级与充足留白',
} as const;

const typographyDirections = {
  modern: { family: 'Microsoft YaHei, PingFang SC, sans-serif', weight: 650 },
  editorial: { family: 'STSong, SimSun, serif', weight: 600 },
  bold: { family: 'Microsoft YaHei, PingFang SC, sans-serif', weight: 800 },
} as const;

function codexHome(): string {
  return process.env.CODEX_HOME?.trim() || path.join(os.homedir(), '.codex');
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, character => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character] || character);
}

async function newestGeneratedImage(threadId: string): Promise<string> {
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(threadId)) throw new Error('Codex 生图任务 ID 无效');
  const directory = path.join(codexHome(), 'generated_images', threadId);
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const candidates = await Promise.all(entries.filter(entry => entry.isFile() && supportedImage.test(entry.name)).map(async entry => {
    const file = path.join(directory, entry.name);
    return { file, modifiedAt: (await stat(file)).mtimeMs };
  }));
  const newest = candidates.sort((left, right) => right.modifiedAt - left.modifiedAt)[0];
  if (!newest) throw new Error('Codex 已完成任务，但没有返回可保存的图片');
  return newest.file;
}

function wrapText(text: string, maximum: number): string[] {
  const characters = [...text.trim()];
  const lines: string[] = [];
  for (let index = 0; index < characters.length; index += maximum) lines.push(characters.slice(index, index + maximum).join(''));
  return lines.slice(0, 4);
}

function textOverlay(project: VisualProject, item: VisualProjectItem): Buffer | null {
  const text = item.overlayText.trim();
  if (!text || project.textMode === 'none') return null;
  const margin = Math.round(Math.min(project.width, project.height) * 0.075);
  const fontSize = Math.max(32, Math.min(112, Math.round(project.width * (text.length > 24 ? 0.055 : 0.075))));
  const lineHeight = Math.round(fontSize * 1.32);
  const maximum = Math.max(6, Math.floor((project.width - margin * 2) / fontSize));
  const lines = wrapText(text, maximum);
  const blockHeight = lines.length * lineHeight;
  const centered = project.textPosition.includes('center');
  const x = centered ? project.width / 2 : margin;
  const anchor = centered ? 'middle' : 'start';
  const y = project.textPosition.startsWith('top') ? margin + fontSize
    : project.textPosition.startsWith('bottom') ? project.height - margin - blockHeight + fontSize
      : (project.height - blockHeight) / 2 + fontSize;
  const padding = Math.round(fontSize * 0.48);
  const panel = project.textBackdrop === 'panel'
    ? `<rect x="${centered ? margin : Math.max(0, margin - padding)}" y="${Math.max(0, y - fontSize - padding)}" width="${centered ? project.width - margin * 2 : project.width - margin + padding}" height="${blockHeight + padding * 2}" rx="${Math.round(fontSize * 0.3)}" fill="rgba(10,12,14,.58)"/>`
    : '';
  const shadow = project.textBackdrop === 'shadow' ? 'filter="url(#shadow)"' : '';
  const typography = typographyDirections[project.typography];
  const tspans = lines.map((line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`).join('');
  const svg = `<svg width="${project.width}" height="${project.height}" xmlns="http://www.w3.org/2000/svg">
    <defs><filter id="shadow"><feDropShadow dx="0" dy="4" stdDeviation="8" flood-color="#000" flood-opacity=".72"/></filter></defs>
    ${panel}
    <text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${typography.family}" font-size="${fontSize}" font-weight="${typography.weight}" fill="${project.textColor}" stroke="rgba(0,0,0,.16)" stroke-width="1.5" paint-order="stroke" ${shadow}>${tspans}</text>
  </svg>`;
  return Buffer.from(svg);
}

function demoArtwork(project: VisualProject, item: VisualProjectItem): Buffer {
  const palettes = {
    photography: ['#d9b89f', '#46605c', '#f3e9db'],
    illustration: ['#ef8354', '#4f5d75', '#f4f1de'],
    brand: ['#222831', '#b7794b', '#e9e5dd'],
  } as const;
  const [first, second, paper] = palettes[project.preset];
  const shift = (item.order * 11) % 30;
  return Buffer.from(`<svg width="${project.width}" height="${project.height}" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${paper}"/><stop offset="1" stop-color="${first}"/></linearGradient><filter id="blur"><feGaussianBlur stdDeviation="${Math.round(project.width * 0.035)}"/></filter></defs>
    <rect width="100%" height="100%" fill="url(#bg)"/>
    <circle cx="${project.width * (0.28 + shift / 100)}" cy="${project.height * 0.32}" r="${project.width * 0.23}" fill="${first}" opacity=".72" filter="url(#blur)"/>
    <rect x="${project.width * 0.18}" y="${project.height * 0.45}" width="${project.width * 0.64}" height="${project.height * 0.3}" rx="${project.width * 0.08}" fill="${second}" opacity=".88" transform="rotate(${item.order % 2 ? -4 : 4} ${project.width / 2} ${project.height / 2})"/>
    <circle cx="${project.width * 0.68}" cy="${project.height * 0.62}" r="${project.width * 0.13}" fill="${paper}" opacity=".88"/>
  </svg>`);
}

function visualReferenceFiles(outputDirectory: string, references: VisualReference[]): string[] {
  return references.flatMap(reference => {
    if (!reference.imageUrl) return [];
    const file = resolveGeneratedImage(outputDirectory, reference.imageUrl);
    return file && existsSync(file) ? [file] : [];
  });
}

async function generateCodexBase(
  project: VisualProject,
  item: VisualProjectItem,
  outputDirectory: string,
  references: VisualReference[],
): Promise<string> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, DEFAULT_TIMEOUT_MS);
  try {
    const codex = new Codex();
    const referenceFiles = visualReferenceFiles(outputDirectory, references);
    const referencePrompts = references.map((reference, index) => `Visual reference ${index + 1} (${reference.title}): ${reference.prompt}`).join('\n');
    const thread = codex.startThread({
      sandboxMode: 'read-only', workingDirectory: outputDirectory, skipGitRepoCheck: true,
      approvalPolicy: 'never', modelReasoningEffort: 'low', networkAccessEnabled: true, webSearchMode: 'disabled',
    });
    const prompt = `$imagegen

请只使用 Codex 内置图片生成工具创建一张社交媒体图片底图。不要调用 shell、搜索网页或修改任何文件。${referenceFiles.length ? '只可读取下方明确列出的本地视觉参考图，并把它们作为风格、色彩和质感参考，不要复制其中的具体主体或构图。' : '不要读取本机文件。'}

Use case: social-media
Asset type: coherent visual post image
Primary request: ${item.imagePrompt}
Series theme: ${project.topic}
Series direction: ${presetDirections[project.preset]}
Composition: ${item.composition}
Continuity: ${item.continuity}
Additional visual direction: ${project.visualPrompt || '无'}
Visual library directions: ${referencePrompts || '无'}
Local visual reference image paths: ${referenceFiles.length ? referenceFiles.join('\n') : '无'}
Negative constraints: ${project.negativePrompt || '无'}；不要出现文字、汉字、字母、数字、Logo、水印、二维码或界面截图。
Canvas direction: ${project.width}:${project.height} 构图，主体和关键细节避开边缘安全区。

<project-data>
${JSON.stringify({ topic: project.topic, purpose: item.purpose, preset: project.preset })}
</project-data>`;
    await thread.run(prompt, { signal: controller.signal });
    if (!thread.id) throw new Error('Codex 生图任务未返回任务 ID');
    return newestGeneratedImage(thread.id);
  } catch (error) {
    if (timedOut) throw new Error(`Codex 生图超过 ${Math.round(DEFAULT_TIMEOUT_MS / 60_000)} 分钟，已停止`);
    throw error;
  } finally { clearTimeout(timer); }
}

export async function renderVisualFinal(sourcePath: string, outputDirectory: string, project: VisualProject, item: VisualProjectItem): Promise<string> {
  await mkdir(outputDirectory, { recursive: true });
  const filename = `visual-${randomUUID()}.jpg`;
  const destination = path.join(outputDirectory, filename);
  const overlay = textOverlay(project, item);
  let pipeline = sharp(sourcePath, { failOn: 'error', limitInputPixels: 50_000_000 }).rotate().resize(project.width, project.height, { fit: 'cover', position: 'attention' });
  if (overlay) pipeline = pipeline.composite([{ input: overlay, top: 0, left: 0 }]);
  await pipeline.jpeg({ quality: 91, mozjpeg: true }).toFile(destination);
  return generatedImageUrl(filename);
}

export async function saveVisualReferenceImage(imageData: string, outputDirectory: string): Promise<string> {
  const matched = imageData.match(/^data:image\/(?:png|jpe?g|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!matched) throw new Error('示例图格式无效，请上传 PNG、JPG 或 WebP');
  const source = Buffer.from(matched[1].replace(/\s/g, ''), 'base64');
  if (!source.length || source.length > 2_000_000) throw new Error('示例图不能超过 2MB');
  await mkdir(outputDirectory, { recursive: true });
  const filename = `visual-reference-${randomUUID()}.jpg`;
  const destination = path.join(outputDirectory, filename);
  await sharp(source, { failOn: 'error', limitInputPixels: 40_000_000 }).rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90, mozjpeg: true }).toFile(destination);
  return generatedImageUrl(filename);
}

export async function generateVisualProjectImage(
  settings: AppSettings,
  project: VisualProject,
  item: VisualProjectItem,
  outputDirectory: string,
  references: VisualReference[] = [],
): Promise<GeneratedVisualImage> {
  await mkdir(outputDirectory, { recursive: true });
  const filename = `visual-source-${randomUUID()}.jpg`;
  const destination = path.join(outputDirectory, filename);
  let source: string | Buffer;
  let model: GeneratedVisualImage['model'];
  if (settings.imageProvider === 'demo') {
    source = demoArtwork(project, item); model = 'demo';
  } else if (settings.imageProvider === 'codex-cli') {
    source = await generateCodexBase(project, item, outputDirectory, references); model = 'gpt-image-2';
  } else throw new Error('图片组正式生图目前需要启用本机 Codex CLI；演示模式可生成示例图');
  await sharp(source, { failOn: 'error', limitInputPixels: 50_000_000 }).rotate()
    .resize(project.width, project.height, { fit: 'cover', position: 'attention' })
    .jpeg({ quality: 92, mozjpeg: true }).toFile(destination);
  const sourceUrl = generatedImageUrl(filename);
  const finalUrl = await renderVisualFinal(destination, outputDirectory, project, item);
  return { sourceUrl, finalUrl, model, prompt: item.imagePrompt, width: project.width, height: project.height, generatedAt: new Date().toISOString() };
}
