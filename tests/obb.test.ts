import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, copyFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prediction, rect, validQuad, resizeCorner, moveBox } from '../shared/obb.ts';
import { dctHash, distance, validSignature, pageKey, Fingerprints } from '../shared/fingerprints.ts';

test('OBB uses source pixels for rotation, stretching and boundary checks', () => {
  const w = 1300,
    h = 1900;
  const item = prediction({ obb: [0.4, 0.4, 0.25, 0.08, -0.257], confidence: 0.8 }, w, h);
  assert.ok(item);
  const r = rect(item.quad, w, h);
  assert.ok(Math.abs(r.angle + 0.257) < 1e-8 && Math.abs(r.width - 325) < 1e-6);
  assert.equal(prediction({ obb: [1, 0, 0.1, 0.1, NaN], confidence: 0.8 }, w, h), null);
  assert.equal(prediction({ obb: [0, 0.1, 0.15, 0.1, 0], confidence: 0.8 }, w, h)?.uncertain, true);
  const resized = resizeCorner(r, 'br', 24, 6, w, h);
  assert.ok(validQuad(resized, w, h));
  assert.ok(Math.abs(resized[0] - item.quad[0]) < 1e-8);
  assert.ok(validQuad(moveBox(resized, 1e5, 1e5, w, h), w, h));
});

test('exact identity depends on pixels and dimensions. Visual signals never count as exact', async () => {
  const gray = Float32Array.from({ length: 1024 }, (_, i) => (i * 71 + (i % 5)) % 180);
  assert.equal(dctHash(gray), dctHash(gray.map((v) => v * 0.5 + 15)));
  assert.equal(distance([0, 0], [0xffffffff, 0xffffffff]), 64);
  const image = {
    width: 16,
    height: 16,
    getContext: () => ({ getImageData: () => ({ data: Uint8ClampedArray.from(gray) }) }),
  };
  const key = await pageKey(image);
  assert.notEqual(await pageKey({ ...image, width: 8, height: 32 }), key);
  const hash = '1234567890abcdef';
  const row = { signature: 'v1:' + key + ':' + hash };
  assert.ok(validSignature(row.signature));
  assert.equal(validSignature('v1:123:' + hash), false);
  const idx = new Fingerprints([row], 'visual');
  assert.equal((await idx.check(image)).exact, row);
  assert.equal(idx.closest('1234567890abcdee')?.diff, 1);
  assert.equal(idx.closest('ffffffffffffffff'), null);
  assert.deepEqual(await new Fingerprints([row], 'off').check(image), {});
});

test('HTTP clients keep exactly the same page fingerprint as Web Crypto', async () => {
  const pixels = Uint8ClampedArray.from({ length: 528 }, (_, i) => (i * 71) % 256).subarray(8, 520);
  const image = {
    width: 16,
    height: 8,
    getContext: () => ({ getImageData: () => ({ data: pixels }) }),
  };
  const key = await pageKey(image);
  const native = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
  try {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
    assert.equal(await pageKey(image), key);
    const row = { signature: 'v1:' + key + ':' };
    assert.equal((await new Fingerprints([row], 'exact').check(image)).exact, row);
  } finally {
    Object.defineProperty(globalThis, 'crypto', native);
  }
});

test('corrections export locally as normalized YOLO OBB pairs without touching production samples', async () => {
  const root = resolve('.test-output');
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(join(root, 'check-corrections-'));
  await mkdir(join(dir, 'shared'));
  await mkdir(join(dir, 'server'));
  for (const path of ['server/corrections.ts', 'shared/obb.ts']) await copyFile(path, join(dir, path));
  await writeFile(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  const { storeCorrection } = await import(pathToFileURL(join(dir, 'server/corrections.ts')).href);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2eaIAAAAASUVORK5CYII=',
    'base64',
  );
  const corners = prediction({ obb: [0.5, 0.5, 0.4, 0.2, 0.15], confidence: 0.8 }, 1, 1)?.quad;
  assert.ok(corners);
  const meta = JSON.stringify([null, corners, null, null, null]);
  assert.equal(await storeCorrection(png, '[]'), false);
  assert.equal(await storeCorrection(png, meta), true);
  assert.equal(await storeCorrection(png, meta), true);
  const base = join(dir, 'outputs', 'obb-corrections');
  const labels = await readdir(join(base, 'labels'));
  assert.equal(labels.length, 1);
  const row = (await readFile(join(base, 'labels', labels[0]), 'utf8')).trim().split(' ').map(Number);
  assert.equal(row.length, 9);
  assert.equal(row[0], 1);
  assert.ok(validQuad(row.slice(1), 1, 1));
  assert.deepEqual(await readFile(join(base, 'images', labels[0].replace('.txt', '.png'))), png);
});
