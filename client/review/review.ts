import { setupZoom } from './zoom.ts';
import type { Job } from './pageJobs.ts';
import {
  type Boxes,
  type Rectangle,
  rect,
  quad,
  corners,
  moveBox,
  resizeCorner,
  validQuad,
  region,
} from '../../shared/obb.ts';
import { crop } from '../processing/detection.ts';
import { CROP_LABELS } from '../../shared/records.ts';
import { element as $ } from './elements.ts';

const colors = ['#2461df', '#078161', '#7641d8', '#b45805', '#c13350'];
const degree = Math.PI / 180;
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));
const layer = $('layer'),
  paper = $('paper');
type Editor = { source: HTMLCanvasElement; job: Job; changed: (job: Job) => void };
type Drag = {
  id: number;
  x: number;
  y: number;
  box?: number[];
  r: Rectangle | null;
  edge?: string;
  turn: boolean;
  move: boolean;
  next?: Boxes;
};
let editor: Editor | null = null;
let selected = 0;
let drag: Drag | null = null;
const { focus, fit } = setupZoom(
  () => editor?.source,
  () => {
    const points = editor?.job.boxes[selected]?.quad;
    if (editor && points) return rect(points, editor.source.width, editor.source.height);
  },
  () => !!drag,
);

const buttons = CROP_LABELS.map((label, i) => {
  const button = document.createElement('button');
  const n = document.createElement('b');
  n.textContent = String(i + 1);
  button.style.setProperty('--color', colors[i]);
  button.append(n, label, document.createElement('small'));
  button.onclick = () => select(i, true);
  $('region-list').append(button);
  return button;
});

function draw(preview?: Boxes) {
  if (!editor) return;
  const { job, source } = editor;
  const boxes = preview ?? job.boxes;
  const measure = (points: number[]) => rect(points, source.width, source.height);
  layer.replaceChildren();
  for (const [i, item] of boxes.entries()) {
    if (!item) continue;
    const { cx, cy, width, height, angle } = measure(item.quad);
    const el = document.createElement('div');
    el.dataset.id = String(i);
    el.className = 'box' + (selected === i ? ' selected' : '');
    el.title = CROP_LABELS[i];
    el.style.setProperty('--color', colors[i]);
    Object.assign(el.style, {
      left: (100 * cx) / source.width + '%',
      top: (100 * cy) / source.height + '%',
      width: (100 * width) / source.width + '%',
      height: (100 * height) / source.height + '%',
      transform: 'translate(-50%,-50%) rotate(' + angle + 'rad)',
    });
    const label = document.createElement('b');
    label.textContent = String(i + 1);
    el.append(label);
    if (i === selected) {
      for (const edge of ['tl', 'tr', 'bl', 'br']) {
        const handle = document.createElement('i');
        handle.dataset.edge = edge;
        el.append(handle);
      }
      const turn = document.createElement('span');
      turn.className = 'turn';
      turn.textContent = '↻';
      turn.title = 'اسحب لتدوير التحديد';
      el.append(turn);
    }
    layer.append(el);
  }
  const item = boxes[selected];
  $('angle').value = item ? angleText(measure(item.quad)) : '';
  if (drag) return;
  for (const [i, button] of buttons.entries()) {
    const p = boxes[i];
    button.disabled = false;
    button.setAttribute('aria-pressed', String(selected === i));
    button.lastChild!.textContent = !p
      ? 'رسم +'
      : p.manual
        ? 'معدّل'
        : p.uncertain
          ? 'تحقّق'
          : Math.round(100 * p.confidence) + '%';
  }
  for (const id of ['ccw', 'angle', 'cw', 'straight', 'delete-region'] as const) $(id).disabled = !item;
  $('undo').disabled = !job.history.length;
  $('restore').disabled = !job.corrected;
  $('draw-hint').textContent = item
    ? 'اسحب الإطار لتحريكه، أو أحد أركانه لتغيير حجمه، أو ↻ لتدويره.'
    : 'اسحب على الورقة لرسم مستطيل الحقل المحدّد.';
  $('crop-view').replaceChildren(item ? crop(source, item, selected) : 'لم يُحدّد هذا الحقل');
}

function select(i: number, center = false) {
  if (!editor || drag) return;
  selected = i;
  draw();
  if (center) focus();
}

function update(next: Boxes | undefined, undo = false) {
  if (!editor || !next) return;
  const { job, changed } = editor;
  if (!undo) {
    if (job.history.length >= 40) job.history.shift();
    job.history.push(job.boxes);
  }
  job.boxes = next;
  job.corrected = next.some((item, i) => item !== job.original[i]);
  changed(job);
  draw();
}

function replace(job: Job, points: number[] | null) {
  const next = job.boxes.slice();
  next[selected] = points ? region(points, { manual: true, confidence: 1, uncertain: false }) : null;
  return next;
}
const angleText = (box: Rectangle) => String(+(box.angle / degree).toFixed(1));
function rotate(degrees: number) {
  if (!editor) return;
  const { job, source } = editor;
  const item = job.boxes[selected];
  if (!item || !Number.isFinite(degrees)) return;
  const r = rect(item.quad, source.width, source.height);
  const points = corners({ ...r, angle: degrees * degree }, source.width, source.height);
  if (points) update(replace(job, points));
  else {
    $('angle').value = angleText(r);
    $('draw-hint').textContent = 'تجاوز التحديد حدود الورقة. حرّكه قليلًا إلى الداخل.';
  }
}
$('ccw').onclick = () => rotate(Number($('angle').value) - 0.5);
$('cw').onclick = () => rotate(Number($('angle').value) + 0.5);
$('straight').onclick = () => rotate(0);
$('angle').onchange = () => rotate(+$('angle').value);
$('delete-region').onclick = () => {
  if (editor) update(replace(editor.job, null));
};
$('undo').onclick = () => update(editor?.job.history.pop(), true);
$('restore').onclick = () => update(editor?.job.original);

function point(e: PointerEvent, source: HTMLCanvasElement) {
  const r = layer.getBoundingClientRect();
  return [
    clamp(((e.clientX - r.left) * source.width) / r.width, source.width),
    clamp(((e.clientY - r.top) * source.height) / r.height, source.height),
  ];
}
layer.onpointerdown = (e) => {
  if (!editor || drag || e.button !== 0 || !(e.target instanceof HTMLElement)) return;
  const { source, job } = editor;
  const target = e.target.closest<HTMLElement>('.box');
  if (target) select(Number(target.dataset.id));
  const [x, y] = point(e, source),
    box = job.boxes[selected]?.quad;
  drag = {
    id: e.pointerId,
    x,
    y,
    box,
    r: box ? rect(box, source.width, source.height) : null,
    edge: e.target.dataset.edge,
    turn: e.target.classList.contains('turn'),
    move: !!target,
  };
  layer.setPointerCapture(e.pointerId);
  e.preventDefault();
};
layer.onpointermove = (e) => {
  if (!editor || !drag || drag.id !== e.pointerId) return;
  const { source, job } = editor;
  const [x, y] = point(e, source),
    w = source.width,
    h = source.height;
  const { edge, turn, move, box, r } = drag,
    dx = x - drag.x,
    dy = y - drag.y;
  if (!drag.next && Math.hypot(dx, dy) < 2) return;
  let points;
  if (turn && r) {
    const delta = Math.atan2(y - r.cy, x - r.cx) - Math.atan2(drag.y - r.cy, drag.x - r.cx);
    points = corners({ ...r, angle: r.angle + delta }, w, h);
  } else if (edge && r) points = resizeCorner(r, edge, dx, dy, w, h);
  else if (move && box) points = moveBox(box, dx, dy, w, h);
  else
    points = quad([
      Math.min(drag.x, x) / w,
      Math.min(drag.y, y) / h,
      Math.max(drag.x, x) / w,
      Math.max(drag.y, y) / h,
    ]);
  if (!validQuad(points, w, h)) return;
  drag.next = replace(job, points);
  draw(drag.next);
};
function endDrag(e: PointerEvent, cancel = false) {
  if (!drag || e.pointerId !== drag.id) return;
  const { next } = drag;
  drag = null;
  if (layer.hasPointerCapture(e.pointerId)) layer.releasePointerCapture(e.pointerId);
  if (!cancel && next) update(next);
  else draw();
}
layer.onpointerup = (e) => endDrag(e);
layer.onpointercancel = layer.onlostpointercapture = (e) => endDrag(e, true);
$('regions').addEventListener('keydown', (e) => {
  if (
    !editor ||
    drag ||
    !(e.target instanceof HTMLElement) ||
    ['INPUT', 'SELECT'].includes(e.target.tagName)
  )
    return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
    e.preventDefault();
    $('undo').click();
  } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    if (/^[1-5]$/.test(e.key)) select(Number(e.key) - 1, true);
    if (e.key === 'Delete') $('delete-region').click();
    if (e.code === 'BracketLeft') $('ccw').click();
    if (e.code === 'BracketRight') $('cw').click();
  }
});

export function showEditor(canvas: HTMLCanvasElement, page: Job, onChange: (job: Job) => void) {
  editor = { source: canvas, job: page, changed: onChange };
  selected = 0;
  paper.prepend(canvas);
  paper.hidden = false;
  $('region-controls').inert = false;
  draw();
  fit();
}

export function clearEditor() {
  drag = null;
  editor?.source.remove();
  editor = null;
  layer.replaceChildren();
  $('crop-view').replaceChildren();
  $('region-controls').inert = true;
  paper.hidden = true;
  for (const button of buttons) {
    button.lastChild!.textContent = '—';
    button.setAttribute('aria-pressed', 'false');
  }
  $('angle').value = '';
  $('draw-hint').textContent = '';
}
