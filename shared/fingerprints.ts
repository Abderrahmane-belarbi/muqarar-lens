// SHA-256 is over the rendered page, not the file name or PDF container.
// The 64-bit pHash is an advisory signal only. Similar templates may be different people.
type Page = Pick<HTMLCanvasElement, 'width' | 'height'> & {
  getContext(type: '2d'): {
    getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray<ArrayBuffer> };
  } | null;
};
type Pair = [number, number];
type Match<T> = { row: T; diff: number };
type Result<T> = { exact?: T; similar?: T; signature?: string };
export type MatchMode = 'off' | 'exact' | 'visual';
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const axis = Array.from({ length: 8 }, (_, k) =>
  Float64Array.from(
    { length: 32 },
    (_, j) => Math.cos((Math.PI * (j + 0.5) * k) / 32) * (k ? 1 : Math.SQRT1_2),
  ),
);

export function dctHash(gray: Float32Array) {
  const tmp = new Float64Array(32 * 8),
    dct = new Float64Array(64);
  for (let y = 0; y < 32; y++)
    for (let u = 0; u < 8; u++)
      for (let x = 0; x < 32; x++) tmp[y * 8 + u] += axis[u][x] * gray[y * 32 + x];
  for (let v = 0; v < 8; v++)
    for (let u = 0; u < 8; u++)
      for (let y = 0; y < 32; y++) dct[v * 8 + u] += axis[v][y] * tmp[y * 8 + u];
  const sorted = dct.slice().sort(),
    median = (sorted[31] + sorted[32]) / 2;
  const bytes = new Uint8Array(8);
  dct.forEach((n, i) => {
    if (n > median + 1e-7) bytes[i >> 3] |= 128 >> (i & 7);
  });
  return hex(bytes);
}

// Average all source pixels first. A direct drawImage to 32x32 may sample just
// the white gaps between letters, depending on the browser's graphics backend.
function thumbnail({ width, height }: Page, rgba: Uint8ClampedArray) {
  const gray = new Float32Array(128 * 128);
  const xs = Array.from({ length: 129 }, (_, i) => Math.round((i * width) / 128));
  for (let y = 0; y < 128; y++) {
    const t = Math.min(height - 1, Math.round((y * height) / 128)),
      b = Math.max(t + 1, Math.round(((y + 1) * height) / 128));
    for (let x = 0; x < 128; x++) {
      const l = Math.min(width - 1, xs[x]),
        r = Math.max(l + 1, xs[x + 1]);
      let sum = 0;
      for (let j = t; j < b; j++) {
        const end = (j * width + r) * 4;
        for (let i = (j * width + l) * 4; i < end; i += 4)
          sum += rgba[i] * 54 + rgba[i + 1] * 183 + rgba[i + 2] * 19;
      }
      gray[y * 128 + x] = sum / (256 * (r - l) * (b - t));
    }
  }
  return { gray, ratio: width / height };
}
function visual({ gray, ratio }: ReturnType<typeof thumbnail>, degrees = 0) {
  const low = new Float32Array(32 * 32);
  const c = Math.cos((degrees * Math.PI) / 180),
    s = Math.sin((degrees * Math.PI) / 180);
  if (degrees % 90 === 0) ratio = 1;
  // Suppress the scanner edge in the visual descriptor only. The original and SHA stay intact.
  low.fill(255);
  for (let y = 4; y < 124; y++)
    for (let x = 4; x < 124; x++) {
      const u = Math.round(63.5 + c * (x - 63.5) + (s * (y - 63.5)) / ratio);
      const v = Math.round(63.5 + c * (y - 63.5) - s * (x - 63.5) * ratio);
      low[(y >> 2) * 32 + (x >> 2)] +=
        ((u < 0 || v < 0 || u >= 128 || v >= 128 ? 255 : gray[v * 128 + u]) - 255) / 16;
    }
  return dctHash(low);
}

const bits = (n: number) => {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};
const halves = (h: string): Pair => [parseInt(h.slice(0, 8), 16), parseInt(h.slice(8), 16)];
export const distance = ([a, b]: Pair, [c, d]: Pair) => bits(a ^ c) + bits(b ^ d);

export const validSignature = (value: unknown): value is string =>
  typeof value === 'string' && /^v1:[a-f0-9]{64}:(?:[a-f0-9]{16})?$/.test(value);
const pixelsOf = (canvas: Page) =>
  canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;

// On a LAN over HTTP, browsers disable SubtleCrypto. Keep the same v1 fingerprint.
async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  if (globalThis.crypto?.subtle) return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hashes = await import('@noble/hashes/sha2.js');
  return hashes.sha256(bytes);
}

export async function pageKey(canvas: Page, pixels = pixelsOf(canvas)) {
  const { width, height } = canvas;
  const identity = new Uint8Array(40);
  identity.set(await sha256(new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength)));
  const dims = new DataView(identity.buffer);
  dims.setUint32(32, width);
  dims.setUint32(36, height);
  return hex(await sha256(identity));
}

export class Fingerprints<T extends { signature?: string }> {
  readonly mode: MatchMode;
  readonly items = new Map<string, { row: T; hash: Pair | null }>();
  constructor(rows: T[], mode: MatchMode) {
    this.mode = mode;

    for (const row of rows) this.add(row);
  }
  add(row: T) {
    if (!validSignature(row.signature)) return;
    const [, key, thumb] = row.signature.split(':');
    this.items.set(key, { row, hash: thumb ? halves(thumb) : null });
  }
  closest(hash: string, best: Match<T> | null = null) {
    const pair = halves(hash);
    for (const item of this.items.values()) {
      if (!item.hash) continue;
      const diff = distance(pair, item.hash);
      if (diff <= 6 && (!best || diff < best.diff)) best = { row: item.row, diff };
      if (best?.diff === 0) break;
    }
    return best;
  }
  async check(canvas: Page, known?: string, recent?: Fingerprints<T> | null): Promise<Result<T>> {
    if (this.mode === 'off') return {};
    const pixels = known ? undefined : pixelsOf(canvas);
    const key = known?.split(':')[1] || (await pageKey(canvas, pixels));
    const exact = this.items.get(key);
    if (exact) return { exact: exact.row };
    const preview = this.mode === 'visual' ? thumbnail(canvas, pixels || pixelsOf(canvas)) : null;
    const hash = preview ? known?.split(':')[2] || visual(preview) : '';
    let similar: Match<T> | null = null;
    if (preview && hash && (this.items.size || recent?.items.size)) {
      const nearest = (h: string): Match<T> | null =>
        recent ? recent.closest(h, this.closest(h, similar)) : this.closest(h, similar);
      similar = nearest(hash);
      for (const angle of [90, 180, 270, 3, -3, 6, -6]) {
        if (similar?.diff === 0) break;
        similar = nearest(visual(preview, angle));
      }
    }
    return { signature: 'v1:' + key + ':' + hash, similar: similar?.row };
  }
}
