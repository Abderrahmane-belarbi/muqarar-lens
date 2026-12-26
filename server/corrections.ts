import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validQuad } from '../shared/obb.ts';

const base = join(import.meta.dirname, '..', 'outputs', 'obb-corrections');
async function put(subdir: string, name: string, bytes: Buffer | string) {
  const dir = join(base, subdir);
  await mkdir(dir, { recursive: true });
  try {
    await writeFile(join(dir, name), bytes, { flag: 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
}

// Store opt-in examples locally. They are never added to the training dataset here.
export async function storeCorrection(image: Buffer, metadata?: string) {
  if (
    image.length < 33 ||
    image.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
    image.toString('ascii', 12, 16) !== 'IHDR' ||
    !metadata ||
    metadata.length > 4096
  )
    return false;
  const w = image.readUInt32BE(16),
    h = image.readUInt32BE(20);
  if (!w || !h || w > 8192 || h > 8192 || w * h > 4250000) return false;
  let boxes;
  try {
    boxes = JSON.parse(metadata);
  } catch {
    return false;
  }
  if (
    !Array.isArray(boxes) ||
    boxes.length !== 5 ||
    !boxes.some(Boolean) ||
    boxes.some((b) => b !== null && !validQuad(b, w, h))
  )
    return false;
  const labels = boxes
    .map((b, i) => (b ? i + ' ' + b.map((n: number) => n.toFixed(9)).join(' ') + '\n' : ''))
    .join('');
  const id = createHash('sha256').update(image).update(labels).digest('hex');
  await put('images', id + '.png', image);
  await put('labels', id + '.txt', labels);
  return true;
}
