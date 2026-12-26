import { surface as createSurface } from './document.ts';

// Measurements are relative to the page width so the same landmarks can be
// found on a phone image, a low-resolution scan and a full-size PDF render.
export const W = 1040;
export type Bounds = { left: number; right: number; top: number; bottom: number };
type Component = Bounds & { count: number };
type Band = Component & { run: number };
export type Layout = NonNullable<ReturnType<typeof analyse>>;

export const surface = (w: number, h: number) => createSurface(w, h, { willReadFrequently: true });

function masks(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  const ink = new Uint8Array(width * height);
  const stamp = new Uint8Array(ink.length);
  for (let i = 0, j = 0; i < ink.length; i++, j += 4) {
    const r = data[j],
      g = data[j + 1],
      b = data[j + 2];
    const hi = Math.max(r, g, b),
      lo = Math.min(r, g, b);
    if (hi < 90 || (hi < 168 && hi - lo < 40)) ink[i] = 1;
    if (b - g > 10 && b - r > -7 && g < 154 && r < 172) stamp[i] = 1;
  }
  return { ink, stamp };
}

// Maximise the contrast between text baselines and the whitespace between them.
function tilt(ink: Uint8Array, h: number) {
  const points = [];
  for (let y = Math.floor(h * 0.23); y < h * 0.83; y++) {
    for (let x = 30; x < W - 30; x += 3) if (ink[y * W + x]) points.push(x - W / 2, y);
  }
  let best = 0,
    score = 0;
  const bins = new Uint16Array(h);
  for (let step = -28; step <= 28; step++) {
    const slope = step / 500;
    bins.fill(0);
    for (let i = 0; i < points.length; i += 2) bins[Math.round(points[i + 1] - slope * points[i])]++;
    let energy = 0;
    for (const n of bins) energy += n * n;
    if (energy > score) {
      score = energy;
      best = slope;
    }
  }
  return best;
}

function bands(
  mask: Uint8Array,
  x1: number,
  x2: number,
  y1: number,
  y2: number,
  min: number,
  gap: number,
) {
  const lines: Band[] = [];
  for (let y = y1; y < y2; y++) {
    let left = x2,
      right = x1,
      count = 0,
      longest = 0,
      run = 0;
    for (let x = x1; x < x2; x++) {
      if (mask[y * W + x]) {
        left = Math.min(left, x);
        right = x;
        count++;
        longest = Math.max(longest, ++run);
      } else run = 0;
    }
    if (count < min) continue;
    let line = lines.at(-1);
    if (!line || y - line.bottom > gap + 1) {
      line = { top: y, bottom: y, left: x2, right: x1, run: 0, count: 0 };
      lines.push(line);
    }
    line.left = Math.min(line.left, left);
    line.right = Math.max(line.right, right);
    line.bottom = y;
    line.run = Math.max(longest, line.run);
    line.count += count;
  }
  return lines;
}

export function analyse(canvas: HTMLCanvasElement) {
  const h = Math.round((W * canvas.height) / canvas.width);
  if (h < W * 1.1 || h > W * 1.85) return null;
  const ctx = surface(W, h);
  ctx.drawImage(canvas, 0, 0, W, h);
  let { ink, stamp } = masks(ctx);
  const slope = tilt(ink, h);
  if (slope) {
    ctx.fillRect(0, 0, W, h);
    ctx.setTransform(1, -slope, 0, 1, 0, (slope * W) / 2);
    ctx.drawImage(canvas, 0, 0, W, h);
    ({ ink, stamp } = masks(ctx));
  }
  const top = bands(ink, 35, 1005, Math.floor(0.07 * h), Math.round(0.31 * h), 10, 4);
  const blue = components(stamp, h);
  const bottom = bands(ink, 28, 1010, Math.floor(0.5 * h), Math.round(0.9 * h), 11, 4);
  return { h, slope, top, bottom, blue, ink };
}

// The stamp mask belongs to this pass. Consume it in place during flood fill.
function components(pixels: Uint8Array, h: number) {
  const boxes = [];
  for (let y = Math.floor(0.09 * h); y < 0.26 * h; y++) {
    for (let x = 660; x < 995; x++) {
      const start = y * W + x;
      if (!pixels[start]) continue;
      const stack = [start];
      let top = y,
        bottom = y,
        left = x,
        right = x,
        count = 0;
      pixels[start] = 0;
      while (stack.length) {
        const i = stack.pop()!,
          u = i % W,
          v = Math.floor(i / W);
        left = Math.min(left, u);
        right = Math.max(right, u);
        top = Math.min(top, v);
        bottom = Math.max(bottom, v);
        count++;
        for (const d of [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1]) {
          if (pixels[i + d]) {
            pixels[i + d] = 0;
            stack.push(i + d);
          }
        }
      }
      if (count >= 14 && bottom - top > 4) boxes.push({ top, bottom, left, right, count });
    }
  }
  return boxes;
}

export function locateNumber(boxes: Component[], minY: number, maxY: number) {
  const pieces = boxes.filter(
    (b) =>
      b.top >= minY &&
      b.top < maxY &&
      b.left > W * 0.68 &&
      b.right - b.left < 65 &&
      b.bottom - b.top < 44,
  );
  const digits = pieces.filter((b) => b.bottom - b.top >= 11);
  // Skip noisy page decorations before trying pairs of plausible digits.
  if (digits.length > 60 || pieces.length > 180) return null;
  // Stamped figures can be tilted and the ink can break a digit into fragments.
  const lines = [];
  for (const a of digits) {
    for (const b of digits) {
      if (b.left - a.left < 20) continue;
      const slope = (b.bottom - a.bottom) / (b.left - a.left);
      if (Math.abs(slope) > 0.55) continue;
      const baseline = (x: number) => a.bottom + (x - a.left) * slope;
      const row = pieces
        .filter((c) => {
          const d = baseline(c.left) - c.bottom;
          return d > -6 && d < (c.bottom - c.top < 12 ? 19 : 9);
        })
        .sort((a, b) => a.left - b.left);
      if (row.some((c, i) => i && c.left - row[i - 1].right > 24)) continue;
      if (row[row.length - 1].right - row[0].left > 162) continue;
      lines.push({ row, slope, y: Math.max(...row.map((c) => c.bottom)) });
    }
  }
  const best = lines.sort(
    (a, b) => b.y - a.y || b.row.length - a.row.length || Math.abs(a.slope) - Math.abs(b.slope),
  )[0];
  if (!best) return null;
  const { row, slope } = best;
  const first = row[0];
  const blot = first.count / ((first.right - first.left + 1) * (first.bottom - first.top + 1)) > 0.65;
  if (blot && row.length >= 4) row.shift();
  const light = row.every((c) => c.count < 100);
  return {
    left: row[0].left - 4,
    right: row[row.length - 1].right + 5,
    top: Math.min(...row.map((c) => c.top)) - 4,
    bottom: best.y + 4,
    slope: light ? 0 : slope,
    light,
    ambiguous: light || blot || digits.some((b) => !row.includes(b)),
  };
}

function pivotLine(bottom: Band[]) {
  // The centred, underlined "يقرر" separates the legal references from the articles.
  return bottom.find(
    (b) =>
      b.left > W * 0.27 &&
      b.right < W * 0.72 &&
      b.left < W * 0.5 &&
      b.right > W * 0.51 &&
      b.run > W * 0.085,
  );
}

export function locate({ top, bottom, blue, h, ink }: Layout) {
  const pivot = pivotLine(bottom);
  if (!pivot) return null;
  const heads = bottom.filter(
    (r) => r.top > pivot.bottom && r.bottom - r.top >= 8 && r.right > W * 0.8 && r.run > W * 0.06,
  );
  if (!heads[0] || heads[0].top - pivot.bottom > 0.095 * h) return null;
  const body = top.find(
    (b) => b.top > 0.16 * h && b.left < W * 0.17 && b.right > W * 0.82 && b.count > 1100,
  );
  if (!body) return null;
  const minister = top.findLast((b) => b.bottom < body.top && b.count > 200);
  if (!minister || minister.right < 0.78 * W) return null;
  const titles = bands(ink, 120, 807, Math.floor(h * 0.095), minister.top - 4, 10, 5).filter(
    (b) => b.left < W * 0.51 && b.right > W * 0.5 && b.count >= 300 && b.bottom - b.top > 7,
  );
  if (!titles.length) return null;
  const last = titles[titles.length - 1];
  let first = last;
  for (const line of titles.slice(0, -1).reverse()) {
    if (first.top - line.bottom > 17) break;
    first = line;
  }
  const number = locateNumber(blue, first.top - 25, minister.top + 4);
  const title = {
    left: 110,
    right: number ? Math.min(850, number.left - 3) : 810,
    top: first.top - 5,
    bottom: last.bottom + 4,
  };
  // Some administrative headings use a very condensed face above a long rule.
  const condensed = top.some((row) => row.run > W * 0.35 && Math.abs(row.top - last.bottom) < 14);
  if (condensed) {
    title.left = Math.max(35, first.left - 10);
    title.right = Math.min(title.right, last.right + 10);
    title.bottom = last.bottom + 2;
  }
  return {
    number,
    title,
    articleTop: heads[0].top - 6,
    condensed,
    uncertain: !heads[1] || !number || number.ambiguous,
  };
}

export function middleBounds({ top, bottom, ink, blue, h }: Layout) {
  const pivot = pivotLine(bottom);
  if (!pivot) return null;
  // Require an article heading on the right below the centred ruling.
  if (
    !bottom.some(
      (b) =>
        b.top > pivot.bottom &&
        b.top - pivot.bottom < h * 0.09 &&
        b.right > W * 0.8 &&
        b.run > W * 0.055,
    )
  )
    return null;
  const references = top.find(
    (b) => b.top > h * 0.16 && b.left < W * 0.19 && b.right > W * 0.82 && b.count > 950,
  );
  if (!references) return null;
  const minister = top.findLast((b) => b.bottom < references.top && b.count > 150);
  if (!minister || minister.right < W * 0.76 || minister.right - minister.left > W * 0.6) return null;
  const heading = bands(ink, 160, 795, Math.floor(0.09 * h), minister.top - 2, 12, 4)
    .filter((b) => b.left < W * 0.5 && b.right > W * 0.5 && b.count > 200)
    .at(-1);
  if (!heading || minister.top - heading.bottom > h * 0.12) return null;
  // Some registration stamps extend all the way down to the minister's line.
  // Keep that line if there isn't a clean gap above it.
  const overlaps = blue.some(
    (b) =>
      b.top < minister.bottom && b.bottom >= minister.top - 6 && b.right - b.left < 65 && b.count > 25,
  );
  const upper =
    overlaps || minister.top - heading.bottom < 10
      ? Math.floor((minister.bottom + references.top) / 2)
      : minister.top - heading.bottom < 45
        ? heading.bottom + 3
        : minister.top - 4;
  const lower = pivot.top - 2;
  if (lower - upper < 0.2 * h) return null;
  return { upper, lower, pivot };
}
