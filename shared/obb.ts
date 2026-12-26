export type Rectangle = { cx: number; cy: number; width: number; height: number; angle: number };
type Confidence = { confidence: number; uncertain?: boolean; manual?: boolean };
export type Region = Confidence & { box: number[]; quad: number[] };
export type Boxes = (Region | null)[];
export type OrientedPrediction = Confidence & { obb: number[] };
// Stored order: local top left, top right, bottom right, bottom left.
// Rotation and lengths must use source pixels, not the normalized page coordinates.
export function quad(box: number[]) {
  if (!Array.isArray(box) || box.length !== 4) return box;
  const [x, y, r, b] = box;
  return [x, y, r, y, r, b, x, b];
}

export function rect(points: number[], w: number, h: number) {
  const [x, y, r, t, u, v, l, b] = points;
  const dx = (r - x) * w,
    dy = (t - y) * h;
  return {
    cx: ((x + u) * w) / 2,
    cy: ((y + v) * h) / 2,
    width: Math.hypot(dx, dy),
    height: Math.hypot((l - x) * w, (b - y) * h),
    angle: Math.atan2(dy, dx),
  };
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const unit = (x: number) => clamp(x, 0, 1);
export function corners({ cx, cy, width, height, angle }: Rectangle, w: number, h: number) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const ax = (c * width) / 2,
    ay = (s * width) / 2,
    bx = (-s * height) / 2,
    by = (c * height) / 2;
  const pts = [
    (cx - ax - bx) / w,
    (cy - ay - by) / h,
    (cx + ax - bx) / w,
    (cy + ay - by) / h,
    (cx + ax + bx) / w,
    (cy + ay + by) / h,
    (cx - ax + bx) / w,
    (cy - ay + by) / h,
  ];
  // Never clip a corner independently. Only round floating-point noise.
  if (pts.some((n) => !Number.isFinite(n) || n < -1e-9 || n > 1 + 1e-9)) return null;
  return pts.map(unit);
}

export function validQuad(box: unknown, w?: number, h?: number): box is number[] {
  if (
    !Array.isArray(box) ||
    box.length !== 8 ||
    !box.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
  )
    return false;
  const [x, y, r, t, u, v, l, b] = box;
  if (Math.abs(x + u - r - l) > 1e-7 || Math.abs(y + v - t - b) > 1e-7) return false;
  if ((r - x) * (b - y) - (t - y) * (l - x) <= 0) return false;
  if (Math.hypot(r - x, t - y) < 0.002 - 1e-9 || Math.hypot(l - x, b - y) < 0.002 - 1e-9) return false;
  if (w && h) {
    const ax = (r - x) * w,
      ay = (t - y) * h,
      bx = (l - x) * w,
      by = (b - y) * h;
    if (Math.abs(ax * bx + ay * by) > 1e-5 * Math.hypot(ax, ay) * Math.hypot(bx, by)) return false;
  }
  return true;
}

export function moveBox(box: number[], dx: number, dy: number, w: number, h: number) {
  const xs = [box[0], box[2], box[4], box[6]],
    ys = [box[1], box[3], box[5], box[7]];
  dx = clamp(dx / w, -Math.min(...xs), 1 - Math.max(...xs));
  dy = clamp(dy / h, -Math.min(...ys), 1 - Math.max(...ys));
  return box.map((n, i) => unit(n + (i % 2 ? dy : dx)));
}

// Move one or two edges in the rectangle's own axes. The opposite edges stay fixed.
function stretch(r: Rectangle, edge: string, dx: number, dy: number, w: number, h: number) {
  const c = Math.cos(r.angle),
    s = Math.sin(r.angle);
  const a = /[lr]/.test(edge) ? dx : 0,
    b = /[tb]/.test(edge) ? dy : 0;
  const width = r.width + (edge.includes('l') ? -a : a),
    height = r.height + (edge.includes('t') ? -b : b);
  if (width <= 0 || height <= 0) return null;
  return corners(
    { ...r, width, height, cx: r.cx + (a * c - b * s) / 2, cy: r.cy + (a * s + b * c) / 2 },
    w,
    h,
  );
}

export function resizeCorner(r: Rectangle, edge: string, dx: number, dy: number, w: number, h: number) {
  const c = Math.cos(r.angle),
    s = Math.sin(r.angle);
  return stretch(r, edge, dx * c + dy * s, dy * c - dx * s, w, h);
}

// Keep an axis-aligned envelope for the date rules, and exact vertices for cropping.
export function region(points: number[], props: Confidence = { confidence: 1, uncertain: false }) {
  const [x, y, r, t, u, v, l, b] = points;
  return {
    ...props,
    quad: points,
    box: [Math.min(x, r, u, l), Math.min(y, t, v, b), Math.max(x, r, u, l), Math.max(y, t, v, b)],
  };
}
export function prediction(p: OrientedPrediction | null, w: number, h: number) {
  if (!p || !Array.isArray(p.obb) || p.obb.length !== 5 || !p.obb.every(Number.isFinite)) return null;
  const [x, y, a, b, angle] = p.obb;
  if (x < 0 || x > 1 || y < 0 || y > 1 || a <= 0 || b <= 0 || Math.abs(angle) > Math.PI / 4 + 1e-6)
    return null;
  const width = a * w,
    height = b * h;
  const c = Math.abs(Math.cos(angle)),
    s = Math.abs(Math.sin(angle));
  const dx = (width * c + height * s) / 2,
    dy = (width * s + height * c) / 2;
  const factor = Math.min(1, w / (dx * 2), h / (dy * 2));
  if (factor < 0.85) return null;
  const cx = clamp(x * w, dx * factor, w - dx * factor),
    cy = clamp(y * h, dy * factor, h - dy * factor);
  const pts = corners({ cx, cy, width: width * factor, height: height * factor, angle }, w, h);
  if (!validQuad(pts, w, h)) return null;
  return region(pts, {
    confidence: p.confidence,
    uncertain: p.uncertain || factor < 1 || Math.abs(cx - x * w) > 1 || Math.abs(cy - y * h) > 1,
  });
}
