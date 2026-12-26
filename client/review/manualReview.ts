import { live } from './live.ts';
import type { Entry } from '../processing/types.ts';
import type { Options } from '../register/BatchOptions.tsx';
import {
  type Message,
  type Job,
  errorText,
  reader,
  describe,
  label,
  readJob,
  complete,
  failure,
} from './pageJobs.ts';
import { detectFields, fieldCrops, readFields } from '../processing/detection.ts';
import { Fingerprints } from '../../shared/fingerprints.ts';
import { clearEditor, showEditor } from './review.ts';
import { element as $, whenClosed } from './elements.ts';
import { CROP_LABELS } from '../../shared/records.ts';

function pageState(job: Job) {
  if (job.skip) return 'متخطّاة';
  if (job.row) return job.row.incomplete ? 'قراءة غير مكتملة' : 'مقروءة';
  if (job.approved) return 'معتمدة';
  return job.boxes.length ? 'بانتظار الاعتماد' : 'جديدة';
}

function counts(jobs: Job[]) {
  let approved = 0,
    pending = 0,
    failed = 0,
    read = 0;
  for (const job of jobs) {
    if (job.approved) approved++;
    else if (!job.skip) pending++;
    if (job.row?.incomplete) failed++;
    else if (job.row) read++;
  }
  return { approved, pending, failed, read };
}

function recentPages(jobs: Job[], current: Job, mode: Options['mode']) {
  if (mode !== 'visual') return null;
  const earlier = jobs.filter((j) => j !== current && j.approved && (!j.row || j.row.signature));
  return new Fingerprints(
    earlier.map((j) => j.row || j),
    mode,
  );
}

export async function review(
  jobs: Job[],
  index: Fingerprints<Entry | Job>,
  pages: ReturnType<typeof reader>,
  controller: AbortController,
  message: Message,
  settings: Options,
) {
  const { signal } = controller,
    dialog = $('regions'),
    select = $('go-page'),
    worker = reader();
  let position = 0,
    current = jobs[0],
    canvas: HTMLCanvasElement | null = null,
    loading = false,
    matchWarning = '',
    queue = Promise.resolve(),
    inFlight = 0;
  const events = new AbortController();
  function listen(id: string, type: string, fn: EventListener) {
    $(id).addEventListener(type, fn, { signal: events.signal });
  }
  function caption(i: number) {
    const job = jobs[i];
    select.options[i].textContent = i + 1 + ' من ' + jobs.length + ' · ' + pageState(job);
    select.options[i].title = label(job);
  }
  function controls() {
    const { approved, pending, failed, read } = counts(jobs);
    $('approved-count').textContent = 'المعتمد ' + approved + ' من ' + jobs.length;
    $('read-progress').textContent =
      'تمت القراءة ' +
      read +
      (failed ? ' · غير مكتملة ' + failed : '') +
      (inFlight ? ' · قيد القراءة ' + inFlight : '');

    select.disabled = loading;
    $('go-prev').disabled = loading || position === 0;
    $('go-next').disabled = loading || position === jobs.length - 1;
    $('approve').disabled = loading || !canvas || !current.boxes.some(Boolean) || !!current.approved;
    $('skip-page').disabled = loading;
    $('done-review').disabled = loading || (!approved && !!pending);
    $('approve').textContent = current.approved
      ? 'معتمدة'
      : pending <= 1
        ? 'اعتماد الصفحة'
        : 'اعتماد والتالي';
    $('skip-page').hidden = !!current.skip && !canvas;
    $('done-review').classList.toggle('primary', !pending && !loading);
    $('page-state').textContent = loading
      ? 'جارٍ فحص الصفحة…'
      : !pending
        ? 'اكتملت المراجعة. اضغط «إنهاء المراجعة».'
        : current.skip || pageState(current);
    caption(position);
  }
  function alert(text = '') {
    $('region-alert').textContent = text;
    $('region-alert').hidden = !text;
  }
  function invalidate(job: Job) {
    job.reading?.abort();
    live.discard(job);
    job.version++;
    job.approved = false;
    job.row = null;
    job.skip = '';
    alert(matchWarning);
    controls();
  }
  function exact(job: Job) {
    const signature = job.signature?.split(':')[1];
    return (
      signature &&
      jobs.find((j) => j !== job && j.row?.signature && j.row.signature.split(':')[1] === signature)
    );
  }
  async function go(i: number, autoSkip = false): Promise<void> {
    if (loading || i < 0 || i >= jobs.length) return;
    position = i;
    current = jobs[i];
    let advanceDuplicate = false;
    select.selectedIndex = i;
    $('page-source').textContent = label(current);
    loading = true;
    canvas = null;
    matchWarning = '';
    clearEditor();
    alert();
    controls();
    try {
      const start = performance.now();
      const image = await pages.canvas(current, signal);
      const recent = recentPages(jobs, current, index.mode);
      const match = await index.check(image, current.signature, recent);
      signal.throwIfAborted();
      current.signature = match.signature;
      if (match.exact || exact(current)) {
        current.skip = 'مطابقة تمامًا';
        advanceDuplicate = autoSkip && jobs.some((j) => !j.approved && !j.skip);
        alert('هذه الصفحة موجودة في السجل. لن تُقرأ مرة أخرى.');
        return;
      }
      if (current.skip === 'مطابقة تمامًا' || current.skip === 'تعذّر العرض') current.skip = '';
      if (match.similar)
        matchWarning = describe(match.similar) + ' · إن كان المقرر نفسه اضغط «تخطّي الصفحة».';
      if (!current.boxes.length) {
        $('page-state').textContent = 'تحديد الحقول باستخدام YOLO…';
        const result = await detectFields(image, signal, true);
        signal.throwIfAborted();
        current.preparation = performance.now() - start;
        current.original = result || CROP_LABELS.map(() => null);
        current.boxes = current.original;
      }
      const warnings = [];
      if (matchWarning) warnings.push(matchWarning);
      if (!current.boxes.some(Boolean))
        warnings.push('لم يحدّد الكاشف حقولًا. اختر الحقل وارسم حدوده على الصفحة.');
      alert(warnings.join(' '));
      canvas = image;
      showEditor(canvas, current, invalidate);
    } catch (e) {
      if (!signal.aborted) {
        current.skip = 'تعذّر العرض';
        alert('تعذّر عرض الصفحة. ' + errorText(e));
      }
    } finally {
      loading = false;
      controls();
      if (advanceDuplicate && !signal.aborted) await advance();
    }
  }
  function advance() {
    const next = jobs.findIndex((job, i) => i > position && !job.approved && !job.skip);
    const left = next < 0 ? jobs.findIndex((job) => !job.skip && !job.approved) : next;
    if (left !== -1) return go(left, true);
    controls();
    $('done-review').focus();
  }
  function approve() {
    if (loading || !canvas || current.approved || !current.boxes.some(Boolean)) return;
    const job = current,
      i = position;
    if (exact(job)) {
      job.skip = 'مطابقة تمامًا';
      return advance();
    }
    job.approved = true;
    job.skip = '';
    const boxes = job.boxes,
      version = job.version;
    // Reuse the current scan only if the engine is free. Queued jobs keep page references.
    const ready = inFlight === 0 ? canvas : null;
    inFlight++;
    queue = queue
      .then(async () => {
        if (signal.aborted || job.version !== version) return;
        if (exact(job)) {
          job.approved = false;
          job.skip = 'مطابقة تمامًا';
          return;
        }
        const start = performance.now();
        // A superseded crop set must not block a newly approved revision.
        const reading = (job.reading = new AbortController());
        const readSignal = AbortSignal.any([signal, reading.signal]);
        const image = ready || (await worker.canvas(job, readSignal));
        if (job.version !== version) return;
        job.preparation += performance.now() - start;
        await readJob(
          job,
          image,
          settings,
          readSignal,
          (stage) => message(label(job) + ' · ' + stage),
          (update, display) => readFields(fieldCrops(image, boxes), readSignal, update, display),
        );
      })
      .catch((e) => {
        if (!signal.aborted && job.version === version) complete(job, { ...failure(e), boxes });
      })
      .finally(() => {
        job.reading = null;
        inFlight--;
        if (dialog.open) {
          caption(i);
          controls();
        }
      });
    controls();
    advance();
  }
  function skip() {
    if (loading) return;
    if (current.approved && !confirm('إلغاء اعتماد الصفحة وإسقاط قراءتها؟')) return;
    const reason = current.skip || 'تخطّاها المستخدم';
    invalidate(current);
    current.skip = reason;
    controls();
    advance();
  }
  function stop() {
    if (!confirm('إيقاف المراجعة والقراءة؟ ستبقى الصفوف التي اكتملت قراءتها فقط.')) return;
    controller.abort();
    dialog.close();
  }
  const closed = whenClosed(dialog);
  listen('regions', 'cancel', (e) => {
    e.preventDefault();
    stop();
  });
  listen('abort-review', 'click', stop);
  listen('go-prev', 'click', () => go(position - 1));
  listen('go-next', 'click', () => go(position + 1));
  listen('go-page', 'change', () => go(select.selectedIndex));
  listen('approve', 'click', approve);
  listen('skip-page', 'click', skip);
  listen('done-review', 'click', () => {
    const { pending } = counts(jobs);
    if (pending && !confirm('هناك ' + pending + ' صفحة غير معتمدة. إنهاء المراجعة دون قراءتها؟')) return;
    dialog.close();
  });
  select.replaceChildren(...jobs.map(() => document.createElement('option')));
  jobs.forEach((_, i) => caption(i));
  signal.addEventListener('abort', () => dialog.close(), { once: true, signal: events.signal });
  dialog.showModal();
  try {
    if (signal.aborted) dialog.close();
    else await go(0, true);
    await closed;
    if (!signal.aborted) message('إتمام قراءة الصفحات المعتمدة…');
  } finally {
    events.abort();
    live.detach();
    clearEditor();
    await queue;
    await worker.close();
  }
}
