import type { Progress, Status } from './types.ts';
import {
  rect,
  quad,
  prediction,
  type Boxes,
  type Region,
  type OrientedPrediction,
} from '../../shared/obb.ts';
import { scan, sendImage, type Encodable } from './ocr.ts';
import { surface } from './document.ts';
import { CROP_LABELS, recordFromCrops } from '../../shared/records.ts';

type Candidate = Omit<Region, 'quad'> & { quad?: number[] };
const kinds = ['number', 'issue', 'title', 'article', 'article'];

// Normalized coordinates apply to the original canvas at every resolution.
export function selectBoxes(fields: (Candidate | null)[] | null, partial = false) {
  if (!Array.isArray(fields) || fields.length !== CROP_LABELS.length) return null;
  const boxes = fields.map((p) => {
    if (
      !p ||
      !Number.isFinite(p.confidence) ||
      p.confidence < 0.16 ||
      p.confidence > 1 ||
      !Array.isArray(p.box) ||
      p.box.length !== 4 ||
      !p.box.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
    )
      return null;
    const [l, t, r, b] = p.box;
    return r - l > 0.005 && b - t > 0.005 ? { ...p, box: p.box.slice() } : null;
  });
  for (const [i, j] of [
    [0, 1],
    [0, 2],
    [1, 2],
    [3, 4],
  ]) {
    const first = boxes[i],
      second = boxes[j];
    if (!first || !second) continue;
    const [l, t, r, b] = first.box,
      [x, y, u, v] = second.box;
    const overlap =
      Math.max(0, Math.min(r, u) - Math.max(l, x)) * Math.max(0, Math.min(b, v) - Math.max(t, y));
    const mostlyOverlapping = overlap > 0.62 * Math.min((r - l) * (b - t), (u - x) * (v - y));
    if (first.quad || second.quad) {
      // Rectangular envelopes of adjacent slanted lines can overlap substantially.
      if (mostlyOverlapping) {
        first.uncertain = second.uncertain = true;
      }
      continue;
    }
    if (mostlyOverlapping || (i === 3 && y <= t)) {
      boxes[first.confidence < second.confidence ? i : j] = null;
    } else if (i === 3 && b > y && b < v) {
      // Adjacent paragraphs often overlap by half a line in the predictions.
      first.box[3] = (b + y) / 2 + 0.001;
      second.box[1] = (b + y) / 2 - 0.001;
    }
  }
  if (!partial && ((!boxes[3] && !boxes[4]) || boxes.filter(Boolean).length < 2)) return null;
  // Normalize axis-aligned inputs once, after trimming overlapping paragraphs.
  return boxes.map((p) => p && { ...p, quad: p.quad ?? quad(p.box) });
}

export async function detectFields(source: HTMLCanvasElement, signal: AbortSignal, partial = false) {
  signal.throwIfAborted();
  const { width, height } = source;
  if (height < width || height > width * 2.2) return null;
  const scale = Math.min(1, 1408 / Math.max(width, height));
  const ctx = surface(width * scale, height * scale);
  ctx.drawImage(source, 0, 0, ctx.canvas.width, ctx.canvas.height);
  try {
    const response = await sendImage('/api/detect', ctx.canvas, signal);
    if (!response.ok) return null;
    const data: { model: string; fields: (OrientedPrediction | null)[] } = await response.json();
    return data.model === 'decisions-04'
      ? selectBoxes(
          data.fields.map((p) => prediction(p, width, height)),
          partial,
        )
      : null;
  } catch {
    signal.throwIfAborted();
    return null;
  }
}

// Stretch faded ink without removing pale grey handwriting or coloured stamps.
function enhance(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const img = ctx.getImageData(0, 0, width, height);
  const a = img.data,
    hist = new Uint32Array(256);
  for (let i = 0; i < a.length; i += 4) hist[Math.min(a[i], a[i + 1], a[i + 2])]++;
  let floor = 0,
    n = 0;
  while (floor < 200 && (n += hist[floor]) < width * height * 0.014) floor++;
  if (floor < 30) return;
  for (let i = 0; i < a.length; i += 4) {
    const v = ((Math.min(a[i], a[i + 1], a[i + 2]) - floor) * 255) / (251 - floor);
    a[i] = a[i + 1] = a[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
}

export function crop(source: HTMLCanvasElement, p: Region, i: number) {
  const { cx, cy, width, height, angle } = rect(p.quad, source.width, source.height);
  // A small safety margin follows the local axes. Manually adjusted edges are exact.
  const dx = p.manual ? 0 : Math.min(width * 0.11, source.width * (i < 2 ? 0.008 : 0.009));
  const dy = p.manual
    ? 0
    : Math.min(height * 0.17, source.height * (i < 2 ? 0.004 : i === 2 ? 0.003 : 0.0015));
  const w = width + dx * 2,
    h = height + dy * 2;
  const scale = Math.min(
    (i === 0 ? 240 : i === 1 ? 408 : 1024) / w,
    (i < 2 ? 112 : 1152) / h,
    i < 2 ? 3 : 1.25,
  );
  const pad = i < 2 ? 12 : 8;
  const ctx = surface(w * scale + 2 * pad, h * scale + 2 * pad);
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, w * scale, h * scale);
  ctx.clip();
  ctx.translate(pad + (w * scale) / 2, pad + (h * scale) / 2);
  ctx.scale(scale, scale);
  ctx.rotate(-angle);
  ctx.drawImage(source, -cx, -cy);
  ctx.restore();
  enhance(ctx);
  return ctx.canvas;
}

export function fieldCrops(source: HTMLCanvasElement, boxes: Boxes) {
  return { boxes, parts: boxes.map((p, i) => (p ? crop(source, p, i) : null)) };
}

// Only build a combined image when the user opens the Excel review panel.
export function previewCrops(source: HTMLCanvasElement, boxes: Boxes) {
  const used = fieldCrops(source, boxes).parts.filter((c) => c !== null);
  const width = Math.max(...used.map((c) => c.width));
  const ctx = surface(
    width,
    used.reduce((n, c) => n + c.height + 10, 0),
  );
  let y = 0;
  for (const part of used) {
    ctx.drawImage(part, Math.round((width - part.width) / 2), y);
    y += part.height + 10;
  }
  return ctx.canvas;
}

export async function readFields<T extends Encodable>(
  { boxes, parts }: { boxes: Boxes; parts: (T | null)[] },
  signal: AbortSignal,
  status: Status,
  live?: Progress<T>,
) {
  live?.crops(parts);
  const text = CROP_LABELS.map(() => ''),
    notes = [];
  const incomplete = new Set<number>();
  // Keep interrupted stamp text visible, but never interpret it as a complete number or date.
  const parsed = () =>
    recordFromCrops(
      text.map((s, j) => (j < 2 && incomplete.has(j) ? '' : s)),
      boxes,
    );
  let failure;
  for (const [i, part] of parts.entries()) {
    if (!part) continue;
    signal.throwIfAborted();
    const label = 'قراءة ' + CROP_LABELS[i];
    live?.field(i);
    status(label);
    try {
      await scan(
        part,
        signal,
        (e) => {
          if (e.text) {
            text[i] += e.text;
            live?.stream(i, text[i]);
          } else if (e.state === 'waiting')
            status('بانتظار انتهاء القراءة الجارية · ستُستأنف ' + label + ' تلقائيًا');
          else if (e.state) status(e.state === 'loading' ? 'تحميل نموذج القراءة' : label);
        },
        kinds[i],
      );
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof Error && 'code' in error && error.code === 'OCR_BUSY') {
        failure = new Error(
          'ظلّ محرك القراءة مشغولًا لخمس دقائق. أعد المحاولة عند انتهاء القراءة الجارية.',
        );
        notes.push(failure.message);
        incomplete.add(i);
        break;
      }
      failure = error;
      incomplete.add(i);
      notes.push('لم تكتمل قراءة ' + CROP_LABELS[i] + '.');
    }
    text[i] = text[i].trim();
    if (live) {
      const { values, linked } = parsed();
      if (i < 2) values[4] = '';
      // Wait for the articles before applying the default effective date.
      if (linked && i < 4) values[2] = '';
      live.values(values);
    }
  }
  if (failure && !text.some(Boolean)) throw failure;
  const result = parsed();
  result.notes.push(...notes);
  const raw = text.map((s, i) => CROP_LABELS[i] + '\n' + (s || '—')).join('\n\n');
  return { ...result, raw, boxes, incomplete: incomplete.size > 0 };
}
