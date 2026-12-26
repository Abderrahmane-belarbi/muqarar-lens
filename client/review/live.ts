import type { Display } from '../processing/types.ts';
import type { Job } from './pageJobs.ts';
import { elapsed } from '../common/elapsed.ts';
import { HEADERS, CROP_LABELS, emptyValues, articleBody } from '../../shared/records.ts';
import { element as $ } from './elements.ts';

const monitor = $('monitor'),
  panel = monitor.querySelector<HTMLElement>('.live-body')!;
const dock = $('live-dock'),
  home = $('live-home');
const fieldNames = ['number', 'issue', 'effective', 'title', 'kind', 'article', 'person'];
const inputs = HEADERS.map((name, i) => {
  const label = document.createElement('label');
  const multi = i === 3 || i === 5;
  const field = document.createElement(multi ? 'textarea' : 'input');
  if (field instanceof HTMLTextAreaElement) field.rows = i === 5 ? 4 : 2;
  field.readOnly = true;
  field.id = 'reading-' + fieldNames[i];
  field.dir = i < 3 ? 'ltr' : 'auto';
  label.append(name, field);
  return { label, field };
});
for (const i of [0, 4, 1, 2, 6, 3, 5]) $('live-fields').append(inputs[i].label);
let batchStart = 0,
  pageStart = 0,
  active: Job | null = null,
  displayed: Job | null = null,
  ticker: number | undefined,
  collapsed = false,
  opened = false,
  scrolled = false;
function reveal() {
  if (scrolled || $('regions').open) return;
  scrolled = true;
  requestAnimationFrame(() => $('feedback').scrollIntoView({ block: 'start' }));
}

function tick() {
  const now = performance.now();
  $('review-elapsed').textContent = $('batch-clock').textContent = elapsed(now - batchStart);
  if (active) $('page-clock').textContent = elapsed(now - pageStart);
}

function display(open: boolean) {
  dock.hidden = !open;
  $('region-work').classList.toggle('reading', open);
  $('watch-live').textContent = open ? 'إخفاء القراءة' : 'متابعة القراءة';
  $('watch-live').setAttribute('aria-expanded', String(open));
  $('toggle-live').textContent = dock.contains(monitor)
    ? 'إغلاق'
    : collapsed
      ? 'عرض التفاصيل'
      : 'طيّ العرض';
  panel.hidden = collapsed || !$('live-sheet').childElementCount;
  $('toggle-live').setAttribute('aria-expanded', String(!panel.hidden));
}
$('watch-live').onclick = () => display(dock.hidden);
$('toggle-live').onclick = () => {
  if (dock.contains(monitor)) return display(false);
  collapsed = !collapsed;
  display(false);
};
function mount() {
  if (!$('regions').open || opened) return;
  opened = true;
  $('watch-live').hidden = false;
  dock.append(monitor);
  display(window.matchMedia('(min-width: 1200px)').matches);
}

function detach() {
  if (dock.contains(monitor)) home.append(monitor);
  $('watch-live').hidden = true;
  display(false);
}

function imageButton(
  button: HTMLButtonElement,
  canvas: HTMLCanvasElement | null,
  name = '',
  limit = 660,
) {
  button.replaceChildren();
  button.disabled = !canvas;
  button.onclick = null;
  if (!canvas) return;
  const thumb = document.createElement('canvas');
  const scale = Math.min(1, limit / Math.max(canvas.width, canvas.height));
  thumb.width = Math.max(1, Math.round(canvas.width * scale));
  thumb.height = Math.max(1, Math.round(canvas.height * scale));
  thumb.getContext('2d')!.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  button.append(thumb);
  button.onclick = () => {
    const viewer = $('loupe-content'),
      copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext('2d')!.drawImage(canvas, 0, 0);
    viewer.classList.remove('zoom');
    viewer.replaceChildren(copy);
    $('loupe-title').textContent = name;
    $('loupe').showModal();
  };
}
$('loupe-content').onclick = () => $('loupe-content').classList.toggle('zoom');
$('loupe-close').onclick = () => $('loupe').close();
$('loupe').onclose = () => $('loupe-content').replaceChildren();

function values(next: string[]) {
  inputs.forEach(({ label, field }, i) => {
    const val = next[i] || '';
    if (field.value !== val) field.value = val;
    label.classList.toggle('filled', !!val);
  });
  $('field-count').textContent = next.filter(Boolean).length + ' من ' + HEADERS.length;
}

function highlight(index: number) {
  [...$('live-crops').children].forEach((el, i) => el.classList.toggle('reading-now', i === index));
  inputs.forEach(({ label }, i) => label.classList.toggle('reading-now', i === [0, 1, 3, 5, 2][index]));
}

function showCrops(parts: (HTMLCanvasElement | null)[], names = CROP_LABELS) {
  const group = $('live-crops');
  group.replaceChildren();
  parts.forEach((canvas, i) => {
    const button = document.createElement('button'),
      name = document.createElement('span');
    name.textContent = names[i];
    imageButton(button, canvas, names[i]);
    button.prepend(name);
    if (!canvas) button.append(names === CROP_LABELS ? 'غير محدّد' : 'لا حاجة إلى قصّ الصورة');
    group.append(button);
  });
}

function reset() {
  active = displayed = null;
  values(emptyValues());
  highlight(-1);
  $('live-crops').replaceChildren();
  imageButton($('live-sheet'), null);
  $('live-source').textContent = '';
  $('page-clock').textContent = '00:00.0';
  panel.hidden = true;
}

function stage(text: string) {
  $('live-stage').textContent = text;
}
export const live = {
  begin() {
    reset();
    $('batch-log').hidden = true;
    batchStart = performance.now();
    collapsed = opened = scrolled = false;
    detach();
    monitor.hidden = false;
    stage('تجهيز الملفات');
    tick();
    clearInterval(ticker);
    ticker = window.setInterval(tick, 100);
  },
  start(job: Job, canvas: HTMLCanvasElement): Display {
    reset();
    mount();
    active = displayed = job;
    pageStart = performance.now() - (job.preparation || 0);
    $('live-source').textContent = job.file.name + ' · الصفحة ' + job.page;
    imageButton($('live-sheet'), canvas, 'الصفحة ' + job.page, 940);
    panel.hidden = collapsed;
    reveal();
    stage('تجهيز القراءة');
    tick();
    const current = () => active === job;
    return {
      stage: (text) => {
        if (current()) stage(text);
      },
      crops: (parts, names) => {
        if (current()) showCrops(parts, names);
      },
      field: (i) => {
        if (current()) highlight(i);
      },
      stream(i, text) {
        if (!current() || !(i === 2 || i === 3)) return;
        const field = inputs[i === 2 ? 3 : 5].field;
        field.value = i === 3 ? articleBody(text) : text;
        field.scrollTop = field.scrollHeight;
      },
      values: (next) => {
        if (current()) values(next);
      },
      finish(row) {
        row.seconds = (Math.max(1, performance.now() - pageStart) / 1000).toFixed(3);
        if (!current()) return;
        active = null;
        values(row.values);
        highlight(-1);
        $('page-clock').textContent = elapsed(+row.seconds * 1000);
        stage(row.incomplete ? 'قراءة غير مكتملة' : 'اكتملت قراءة الصفحة');
      },
    };
  },
  discard(job: Job) {
    if (displayed === job) {
      reset();
      stage('بانتظار اعتماد التحديدات');
    }
  },
  detach() {
    detach();
    if (displayed) reveal();
  },
  end(stopped: boolean, count: number) {
    clearInterval(ticker);
    tick();
    active = null;
    detach();
    if (!count || !displayed?.row) reset();
    if (stopped) stage('توقّفت المعالجة');
    else if (!count) stage('انتهت المعالجة دون إضافة صفحات');
    else if (displayed?.row?.incomplete) stage('قراءة غير مكتملة · افتح الصف للمراجعة');
    else stage('اكتملت المعالجة · آخر صفحة مقروءة');
  },
  clear() {
    reset();
    monitor.hidden = true;
    $('batch-log').hidden = true;
    $('log-lines').replaceChildren();
  },
};
