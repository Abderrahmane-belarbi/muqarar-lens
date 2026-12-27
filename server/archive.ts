import type { Request, Response } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, unlink, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const directory = resolve(
  process.env.NUQTA_PAGE_DIR || join(import.meta.dirname, '..', 'outputs', 'pages'),
);
export const pageId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function pagePath(id: string) {
  if (!pageId(id)) throw new Error('Invalid image ID');
  return join(directory, id + '.png');
}
// Only the launcher can supply a previous archive. Never write to it or follow a workbook path.
export function existingPagePath(id: string) {
  const path = pagePath(id);
  const previous = process.env.MUQARAR_PREVIOUS_PAGES;
  if (!previous || existsSync(path)) return path;
  const legacy = resolve(previous, id + '.png');
  return existsSync(legacy) ? legacy : path;
}
export async function archivePage(png: Buffer) {
  if (
    png.length < 45 ||
    png.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
    png.toString('ascii', 12, 16) !== 'IHDR' ||
    png.toString('ascii', png.length - 8, png.length - 4) !== 'IEND'
  )
    return;
  const width = png.readUInt32BE(16),
    height = png.readUInt32BE(20);
  if (!width || !height || width > 8192 || height > 8192 || width * height > 4250000) return;
  const id = createHash('sha256').update(png).digest('hex');
  const destination = pagePath(id);
  await mkdir(directory, { recursive: true });
  if ((await stat(destination).catch(() => null))?.size === png.length) return id;
  const tmp = join(directory, randomUUID() + '.tmp');
  try {
    await writeFile(tmp, png, { flag: 'wx' });
    await rename(tmp, destination);
  } finally {
    await unlink(tmp).catch(() => {});
  }
  return id;
}

export async function servePage(req: Request, res: Response, id: string) {
  // Excel opens links in the browser without the app's custom request header.
  if ((!res.locals.networkOrigin && req.headers['x-nuqta'] !== '1') || !pageId(id))
    return res.writeHead(404).end();
  const bytes = await readFile(existingPagePath(id));
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(bytes);
}
