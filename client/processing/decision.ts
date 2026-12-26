import { scaledCopy } from './document.ts';
import { analyse, locate, middleBounds, surface, W, type Bounds, type Layout } from './layout.ts';
import { blueDate, redDate } from './stamps.ts';
type Part = [canvas: HTMLCanvasElement, widthFraction: number, aspect: number];
function crop(
  page: CanvasRenderingContext2D,
  box: Bounds & { slope?: number },
  kind: 'number' | 'title',
) {
  const { left, right, top, bottom } = box;
  const scale = page.canvas.width / W;
  const width = (right - left) * scale,
    height = (bottom - top) * scale;
  const part = surface(width, height);
  part.drawImage(page.canvas, left * scale, top * scale, width, height, 0, 0, width, height);
  const image = part.getImageData(0, 0, part.canvas.width, part.canvas.height);
  const pixels = image.data;
  for (let j = 0; j < pixels.length; j += 4) {
    const r = pixels[j],
      g = pixels[j + 1],
      b = pixels[j + 2];
    const high = Math.max(r, g, b),
      low = Math.min(r, g, b);
    let value = high;
    if (kind === 'number') value = b - g > 6 && b - r > -10 ? (g - 90) * 1.9 : high < 105 ? high : 255;
    else if (high - low > 40 && high > 90) value = 255;
    pixels[j] = pixels[j + 1] = pixels[j + 2] = value;
  }
  part.putImageData(image, 0, 0);
  if (kind !== 'number' || !box.slope || Math.abs(box.slope) < 0.05) return part.canvas;
  const leveled = surface(width, height);
  leveled.translate(width / 2, height / 2);
  leveled.rotate(-Math.atan(box.slope));
  leveled.drawImage(part.canvas, -width / 2, -height / 2);
  return leveled.canvas;
}

function combine(parts: Part[], width: number) {
  const sizes = parts.map(([canvas, w, aspect]) => [
    w * width,
    (canvas.height / canvas.width) * w * width * aspect,
  ]);
  const gap = width * 0.014;
  const out = surface(width, gap + sizes.reduce((sum, [, h]) => sum + h + gap, 0));
  let y = gap;
  for (const [i, [source]] of parts.entries()) {
    const [w, h] = sizes[i];
    out.drawImage(source, (width - w) / 2, y, w, h);
    y += h + gap;
  }
  return out.canvas;
}

// A document screenshot can include a dark PDF viewer frame. Only trim
// continuous dark borders near the outside, never interior lines or stamps.
function paper(source: HTMLCanvasElement) {
  const { width, height } = source;
  const { data } = source.getContext('2d')!.getImageData(0, 0, width, height);
  const columns = new Uint32Array(width),
    rows = new Uint32Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (data[p] < 105 && data[p + 1] < 105 && data[p + 2] < 105) {
        columns[x]++;
        rows[y]++;
      }
    }
  }
  function edge(counts: Uint32Array, length: number, reverse: boolean) {
    let last = 0;
    for (let i = 0; i < counts.length * 0.12; i++) {
      const dark = counts[reverse ? counts.length - 1 - i : i] > length * 0.75;
      if (dark) last = i + 1;
      else if (last) break;
    }
    return last > 4 ? last + 1 : last;
  }
  const x = edge(columns, height, false),
    y = edge(rows, width, false);
  const w = width - x - edge(columns, height, true),
    h = height - y - edge(rows, width, true);
  if (width === w && height === h) return source;
  const sheet = surface(w, h);
  sheet.drawImage(source, x, y, w, h, 0, 0, w, h);
  return sheet.canvas;
}

// Backup for Excel when neither the detector nor the stamp-based layout is usable.
function registerSections(
  sheet: HTMLCanvasElement,
  layout: Layout,
  bounds: NonNullable<ReturnType<typeof middleBounds>>,
) {
  const { width, height } = sheet;
  const upper = Math.round((bounds.upper * height) / layout.h);
  const lower = Math.round((bounds.lower * height) / layout.h);
  const gap = Math.max(5, Math.round(width * 0.018));
  const out = surface(width, upper + gap + height - lower);
  // Draw the two retained strips with a white gutter. Clip before shearing
  // so a sloping line cannot bring the excluded text back into the result.
  function strip(start: number, end: number, dest: number) {
    out.save();
    out.beginPath();
    out.rect(0, dest, width, end - start);
    out.clip();
    out.setTransform(1, -layout.slope, 0, 1, 0, dest - start + (layout.slope * width) / 2);
    out.drawImage(sheet, 0, 0);
    out.restore();
  }
  strip(0, upper, 0);
  strip(lower, height, upper + gap);
  // On marked-up screenshots a blue line can straddle the cut. Exclude it
  // only in the otherwise blank margin beside the centred heading.
  const y = upper + gap,
    band = Math.ceil(((bounds.pivot.bottom - bounds.lower) * height) / layout.h);
  const margin = out.getImageData(0, y, width, band).data;
  for (const [start, end] of [
    [0, bounds.pivot.left - 8],
    [bounds.pivot.right + 8, W],
  ]) {
    const l = Math.floor((start * width) / W),
      r = Math.ceil((end * width) / W);
    let marker = 0,
      dark = 0;
    for (let row = 0; row < band; row++) {
      for (let col = l; col < r; col++) {
        const i = 4 * (row * width + col);
        if (margin[i] < 65 && margin[i + 1] < 65 && margin[i + 2] > 240) marker++;
        if (margin[i + 2] < 145) dark++;
      }
    }
    if (marker > width * 0.045 && dark < width * 0.015) out.fillRect(l, y, r - l, band);
  }
  return out.canvas;
}

export function registerCrop(sheet: HTMLCanvasElement) {
  let layout = analyse(sheet);
  let bounds = layout && middleBounds(layout);
  const info = layout && bounds && locate(layout);
  if (!layout || !bounds || !info) {
    // Only repeat the layout analysis when removing a viewer border changed the page.
    const page = paper(sheet);
    if (page !== sheet) {
      layout = analyse(page);
      bounds = layout && middleBounds(layout);
    }
    const part = bounds && layout ? registerSections(page, layout, bounds) : sheet;
    return { canvas: scaledCopy(part, 'balanced'), info: { uncertain: true } };
  }
  const page = surface(sheet.width, sheet.height);
  page.setTransform(1, -layout.slope, 0, 1, 0, (layout.slope * sheet.width) / 2);
  page.drawImage(sheet, 0, 0);
  const stamp = redDate(page, bounds.upper) || blueDate(page, layout, info.number);
  const parts: Part[] = [];
  if (info.number && stamp) {
    const num = crop(page, info.number, 'number');
    parts.push([num, Math.min(0.15, (0.046 * num.width) / num.height), 1]);
    parts.push([stamp, 0.235, 1]);
    parts.push([
      crop(page, info.title, 'title'),
      info.condensed ? 0.97 : 0.88,
      info.condensed ? 0.68 : 1,
    ]);
  } else {
    // Keep the original heading for typed/handwritten numbers and for
    // documents with overlapping, differently coloured or missing stamps.
    const top = surface(sheet.width, (bounds.upper * sheet.width) / W);
    top.drawImage(page.canvas, 0, 0);
    parts.push([top.canvas, 1, 1]);
  }
  // Keep BOTH articles and the whole signature area in colour. The effective
  // date can be on the next line of article two, below the first article.
  const y = Math.floor((info.articleTop * sheet.width) / W);
  const foot = surface(sheet.width, sheet.height - y);
  foot.drawImage(page.canvas, 0, -y);
  parts.push([foot.canvas, 1, 1]);
  const isolated = Boolean(info.number && stamp);
  return {
    canvas: combine(parts, 928),
    info: { isolated, uncertain: info.uncertain },
    dateStamp: isolated && stamp ? combine([[stamp, 0.88, 1]], 416) : null,
  };
}
