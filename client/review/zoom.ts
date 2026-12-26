import { element as $ } from './elements.ts';
import type { Rectangle } from '../../shared/obb.ts';

// Scale from the desk border box, independent of changing scrollbar widths.
export function setupZoom(
  getSource: () => HTMLCanvasElement | undefined,
  getSelection: () => Rectangle | undefined,
  dragging: () => boolean,
) {
  const desk = $('desk'),
    paper = $('paper');
  let zoom = 1;
  function focus() {
    const source = getSource(),
      selection = getSelection();
    if (!source || !selection) return;
    paper.style.margin = '';
    const { cx, cy } = selection;
    desk.scrollTop = (cy * paper.clientHeight) / source.height + 22 - desk.clientHeight / 2;
    desk.scrollLeft = (cx * paper.clientWidth) / source.width - desk.clientWidth / 2;
  }
  function keepUnderPointer(pointer: WheelEvent, frame: DOMRect, before: DOMRect) {
    const after = paper.getBoundingClientRect();
    // Preserve the same point on the paper, even when it is narrower than the desk.
    const x =
      pointer.clientX - frame.left - ((pointer.clientX - before.left) * after.width) / before.width;
    const y =
      pointer.clientY - frame.top - ((pointer.clientY - before.top) * after.height) / before.height;
    // Browsers can round scroll offsets. Put the fraction in the margins so
    // repeated wheel events don't gradually move the point away from the cursor.
    const scrollX = Math.max(0, Math.ceil(-x)),
      scrollY = Math.max(0, Math.ceil(22 - y));
    const left = x + scrollX,
      top = y + scrollY;
    const right = Math.max(0, desk.clientWidth - x - after.width);
    const bottom = Math.max(22, desk.clientHeight - y - after.height);
    paper.style.margin = `${top}px ${right}px ${bottom}px ${left}px`;
    desk.scrollTo(scrollX, scrollY);
  }
  function resize(next = zoom, pointer: WheelEvent | null = null) {
    const source = getSource();
    if (!source) return;
    next = Math.max(1, Math.min(next, 6));
    if (pointer && next === zoom) return;
    zoom = next;
    // The fit baseline must not shrink when zoom introduces a scrollbar.
    const frame = desk.getBoundingClientRect();
    const { width: frameWidth, height: frameHeight } = frame;
    if (!frameWidth || !frameHeight) return;
    const width = Math.min(frameWidth - 26, ((frameHeight - 44) * source.width) / source.height);
    const before = pointer && paper.getBoundingClientRect();
    paper.style.margin = '';
    paper.style.width = Math.max(32, width * zoom) + 'px';
    $('fit').textContent = zoom === 1 ? 'احتواء' : Math.round(zoom * 100) + '%';
    $('larger').disabled = zoom >= 6;
    $('smaller').disabled = zoom <= 1;
    if (zoom === 1) desk.scrollTop = desk.scrollLeft = 0;
    else if (pointer && before) keepUnderPointer(pointer, frame, before);
    else focus();
  }
  new ResizeObserver(() => resize()).observe(desk, { box: 'border-box' });
  $('fit').onclick = () => resize(1);
  $('smaller').onclick = () => resize(zoom / 1.35);
  $('larger').onclick = () => resize(zoom * 1.35);
  paper.addEventListener(
    'wheel',
    (e) => {
      if (!getSource() || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      if (dragging()) return;
      // Normalize line, page and pixel deltas for mice and precision trackpads.
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 100 : 1;
      const steps = Math.max(-2, Math.min(2, (-e.deltaY * unit) / 100));
      resize(zoom * 1.2 ** steps, e);
    },
    { passive: false },
  );

  return { focus, fit: () => resize(1) };
}
