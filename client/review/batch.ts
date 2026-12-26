import { live } from './live.ts';
import type { Entry, Status } from '../processing/types.ts';
import type { Boxes } from '../../shared/obb.ts';
import type { Options } from '../register/BatchOptions.tsx';
import { encodePage } from '../processing/ocr.ts';
import { pageImage } from '../processing/document.ts';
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
import { extractRecord } from '../processing/extraction.ts';
import { Fingerprints } from '../../shared/fingerprints.ts';
import { element as $, whenClosed } from './elements.ts';

async function decide(
  job: Job,
  canvas: HTMLCanvasElement,
  match: Entry | Job,
  controller: AbortController,
) {
  const dialog = $('similar');
  $('similar-file').textContent = label(job);
  $('match-info').textContent = describe(match);
  $('similar-page').classList.remove('zoom');
  $('similar-page').replaceChildren(canvas);
  $('similar-page').onclick = () => $('similar-page').classList.toggle('zoom');
  $('same').onclick = () => dialog.close('skip');
  $('different').onclick = () => dialog.close('new');
  $('similar-stop').onclick = () => dialog.close('stop');
  dialog.returnValue = 'stop';
  const closed = whenClosed(dialog);
  dialog.showModal();
  await closed;
  $('similar-page').replaceChildren();
  if (dialog.returnValue === 'stop') controller.abort();
  controller.signal.throwIfAborted();
  return dialog.returnValue === 'new';
}

async function saveCorrection(canvas: HTMLCanvasElement, boxes: Boxes, signal: AbortSignal) {
  const body = await encodePage(canvas);
  if (!body) throw Error('تعذّر تجهيز الصورة');
  const response = await fetch('/api/corrections', {
    method: 'POST',
    signal,
    body,
    headers: {
      'X-Nuqta': '1',
      'X-Nuqta-Rectangles': JSON.stringify(boxes.map((item) => item?.quad || null)),
    },
  });
  if (!response.ok) throw Error('تعذّر حفظ التصحيح');
}

export async function runBatch(
  files: File[],
  rows: Entry[],
  settings: Options,
  controller: AbortController,
  message: Message,
  append: (row: Entry) => void,
) {
  const { signal } = controller;
  const pages = reader(),
    index = new Fingerprints<Entry | Job>(rows, settings.mode);
  const jobs: Job[] = [],
    log: string[] = [];
  let saved = 0,
    archived = 0;
  live.begin();
  try {
    for (const [i, file] of files.entries()) {
      signal.throwIfAborted();
      message('فتح الملف ' + (i + 1) + ' من ' + files.length + ' · ' + file.name);
      let doc;
      try {
        doc = await pages.open(file);
      } catch (e) {
        log.push(file.name + ' · تعذّر الفتح · ' + errorText(e));
        continue;
      }
      for (let page = 1; page <= doc.pages; page++) {
        signal.throwIfAborted();
        const job: Job = {
          file,
          page,
          version: 0,
          preparation: 0,
          boxes: [],
          original: [],
          history: [],
        };
        jobs.push(job);
        if (settings.manual) continue;
        const status: Status = (stage) => message(label(job) + ' من ' + doc.pages + ' · ' + stage + '…');
        try {
          status('فحص الصفحة');
          const start = performance.now();
          const input = await doc.read(page, { native: true, quality: 'locate' }, signal);
          const canvas = pageImage(input);
          const match = await index.check(canvas);
          job.preparation = performance.now() - start;
          signal.throwIfAborted();
          if (match.exact) {
            job.skip = 'مطابقة تمامًا';
            continue;
          }
          if (match.similar && !(await decide(job, canvas, match.similar, controller))) {
            job.skip = 'تشابه أكّده المستخدم';
            continue;
          }
          job.signature = match.signature;
          await readJob(job, canvas, settings, signal, status, (update, display) =>
            extractRecord(doc, page, signal, update, input, display),
          );
          if (job.row) index.add(job.row);
        } catch (e) {
          signal.throwIfAborted();
          complete(job, failure(e));
        }
        if (job.row) append(job.row);
      }
    }
    if (settings.manual && jobs.length) {
      const { review } = await import('./manualReview.ts');
      signal.throwIfAborted();
      await review(jobs, index, pages, controller, message, settings);
      if (settings.save)
        for (const job of jobs) {
          signal.throwIfAborted();
          if (!job.approved || !job.corrected) continue;
          message('حفظ التصحيح · ' + label(job));
          try {
            await saveCorrection(await pages.canvas(job, signal), job.boxes, signal);
            saved++;
          } catch (e) {
            signal.throwIfAborted();
            log.push(label(job) + ' · تعذّر حفظ التصحيح');
          }
        }
    }
  } catch (e) {
    if (!signal.aborted) log.push('تعذّر إكمال الدفعة · ' + errorText(e));
  } finally {
    live.end(signal.aborted, jobs.filter((j) => j.row).length);
    await pages.close();
  }
  let count = 0,
    skipped = 0,
    failed = 0;
  for (const job of jobs) {
    if (job.row) {
      if (settings.manual) append(job.row);
      count++;
      if (job.row.imageId) archived++;
      if (job.row.archiveFailed) log.push(label(job) + ' · تعذّر حفظ صورة الصفحة');
      if (job.row.incomplete || !job.row.values.some(Boolean)) {
        failed++;
        log.push(label(job) + ' · قراءة غير مكتملة، راجع الصف');
      }
    } else if (job.skip) {
      skipped++;
      log.push(label(job) + ' · ' + job.skip);
    } else if (!signal.aborted) log.push(label(job) + ' · لم تُعتمد الصفحة');
  }
  const lines = log.map((text) => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  });
  $('log-lines').replaceChildren(...lines);
  $('batch-log').hidden = !log.length;
  $('batch-log').open = false;
  message(
    (signal.aborted ? 'توقفت العملية. ' : '') +
      'عدد الصفوف المضافة ' +
      count +
      ' · متخطّاة ' +
      skipped +
      (failed ? ' · قراءة غير مكتملة ' + failed : '') +
      (settings.archive ? ' · صفحات محفوظة ' + archived : '') +
      (settings.save ? ' · تصحيحات محفوظة ' + saved : '') +
      (log.length ? ' · راجع تفاصيل المعالجة.' : ' · راجع الأرقام والأختام قبل التنزيل.'),
    !!failed || log.length > skipped,
  );
}
