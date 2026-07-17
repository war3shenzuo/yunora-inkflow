import path from 'node:path';

export const GENERATED_IMAGE_ROUTE = '/api/generated-images/';

const generatedImageName = /^(?:cover|visual|visual-source|visual-reference)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpe?g|png|webp)$/i;

export function generatedImageRoot(dataFilePath: string): string {
  return path.join(path.dirname(dataFilePath), 'generated-images');
}

export function generatedImageUrl(filename: string): string {
  if (!generatedImageName.test(filename)) throw new Error('生成图片文件名无效');
  return `${GENERATED_IMAGE_ROUTE}${filename}`;
}

export function resolveGeneratedImage(root: string, urlOrFilename: string): string | null {
  let filename: string;
  try {
    filename = urlOrFilename.startsWith(GENERATED_IMAGE_ROUTE)
      ? decodeURIComponent(urlOrFilename.slice(GENERATED_IMAGE_ROUTE.length))
      : urlOrFilename;
  } catch { return null; }
  if (!generatedImageName.test(filename)) return null;
  return path.join(root, filename);
}
