import { surface, W, type Layout, type locateNumber } from './layout.ts';
// Many scanned extracts have a small red date to the left, detached from the
// heading. Enhance that ink independently so it isn't lost during resizing.
export function redDate(page: CanvasRenderingContext2D, limit: number) {
  const scale = page.canvas.width / W;
  const ctx = surface(370, limit);
  ctx.drawImage(page.canvas, 0, 0, 370 * scale, limit * scale, 0, 0, 370, limit);
  const { data } = ctx.getImageData(0, 0, 370, limit);
  let l = 370,
    r = 0,
    t = limit,
    b = 0,
    n = 0,
    sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0;
  for (let y = 65; y < limit; y++) {
    for (let x = 28; x < 370; x++) {
      const i = (y * 370 + x) * 4;
      if (data[i] - Math.max(data[i + 1], data[i + 2]) < 45) continue;
      n++;
      sx += x;
      sy += y;
      sxx += x * x;
      sxy += x * y;
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      b = Math.max(b, y);
    }
  }
  if (n < 80 || r - l < 58 || r - l > 255 || b - t > 78 || b - t < 10) return null;
  const w = Math.round((r - l + 12) * scale),
    h = Math.round((b - t + 12) * scale);
  const part = surface(w, h);
  part.drawImage(page.canvas, (l - 6) * scale, (t - 6) * scale, w, h, 0, 0, w, h);
  const image = part.getImageData(0, 0, w, h);
  for (let i = 0; i < image.data.length; i += 4) {
    const delta = image.data[i] - Math.max(image.data[i + 1], image.data[i + 2]);
    image.data[i] = image.data[i + 1] = image.data[i + 2] = 255 - 2.5 * delta;
  }
  part.putImageData(image, 0, 0);
  const flat = surface(w + 12, h);
  flat.translate(w / 2 + 6, h / 2);
  flat.rotate(-Math.atan((n * sxy - sx * sy) / (n * sxx - sx * sx)));
  flat.drawImage(part.canvas, -w / 2, -h / 2);
  return flat.canvas;
}

// A slanted blue date can sit just above a handwritten number. Fit its
// baseline to the small components, excluding the number and larger seals.
export function blueDate(
  page: CanvasRenderingContext2D,
  layout: Layout,
  number: ReturnType<typeof locateNumber>,
) {
  if (!number?.light) return null;
  const pieces = layout.blue.filter(
    (b) =>
      b.left >= number.left - 135 &&
      b.right <= number.right + 12 &&
      b.bottom > number.top - 67 &&
      b.top < number.bottom &&
      b.bottom - b.top >= 6 &&
      b.bottom - b.top < 28 &&
      b.right - b.left < 20 &&
      (b.right < number.left || b.bottom < number.top),
  );
  if (pieces.length < 6 || pieces.length > 24) return null;
  const mean = (key: 'left' | 'bottom') =>
    pieces.reduce((total, b) => total + b[key], 0) / pieces.length;
  const x = mean('left'),
    y = mean('bottom');
  const dx = pieces.reduce((sum, b) => sum + (b.left - x) ** 2, 0);
  if (dx < 1200) return null;
  const slope = pieces.reduce((sum, b) => sum + (b.left - x) * (b.bottom - y), 0) / dx;
  if (Math.abs(slope) > 0.65) return null;
  const line = pieces.filter((b) => Math.abs(b.bottom - y - slope * (b.left - x)) < 8);
  if (line.length < 6) return null;
  const l = Math.min(...line.map((b) => b.left)),
    r = Math.max(...line.map((b) => b.right));
  if (r - l < 70) return null;
  const scale = page.canvas.width / W;
  const w = Math.round(((r - l) * Math.hypot(slope, 1) + 18) * scale),
    h = Math.round(29 * scale);
  const part = surface(w, h);
  const center = (l + r) / 2;
  part.translate(w / 2, h / 2);
  part.rotate(-Math.atan(slope));
  part.drawImage(page.canvas, -center * scale, -(y + slope * (center - x) - 8) * scale);
  const image = part.getImageData(0, 0, w, h);
  const pixels = image.data;
  for (let j = 0; j < pixels.length; j += 4) {
    const delta = pixels[j + 2] - pixels[j + 1];
    pixels[j] = pixels[j + 1] = pixels[j + 2] = delta > 6 ? (pixels[j + 1] - 105) * 1.75 : 255;
  }
  part.putImageData(image, 0, 0);
  return part.canvas;
}
