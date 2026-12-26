import { dateValue } from '../../shared/dates.ts';
import type { Progress, Status, Entry } from './types.ts';
import { scan } from './ocr.ts';
import { pageImage, type Source, type PageInput } from './document.ts';
import { detectFields, fieldCrops, readFields } from './detection.ts';
import { emptyValues, parseRecord } from '../../shared/records.ts';

// A PDF text layer may contain only a watermark. Prefer it only when it gives us article 1.
export async function extractRecord(
  doc: Pick<Source, 'read'>,
  page: number,
  signal: AbortSignal,
  status: Status,
  prepared?: PageInput,
  live?: Progress,
): Promise<Entry> {
  const input = prepared ?? (await doc.read(page, { native: true, quality: 'locate' }, signal, true));
  signal.throwIfAborted();
  if (input.blank) return { values: emptyValues(), notes: ['صفحة فارغة.'], linked: true };
  if (input.text) {
    const record = parseRecord(input.text);
    if (record.values[5]) {
      live?.crops([null], ['نص PDF مباشر']);
      live?.values(record.values);
      return { ...record, raw: input.text };
    }
    input.canvas ??= (await doc.read(page, { native: false, quality: 'locate' }, signal)).canvas;
  }
  status('تحديد الحقول باستخدام YOLO');
  const canvas = pageImage(input);
  const boxes = await detectFields(canvas, signal);
  signal.throwIfAborted();
  if (boxes) return readFields(fieldCrops(canvas, boxes), signal, status, live);
  // The legacy layout rules are only needed when YOLO cannot locate the fields.
  const { registerCrop } = await import('./decision.ts');
  signal.throwIfAborted();
  return readFallback(registerCrop(canvas), signal, status, live);
}

async function readFallback(
  { canvas, info, dateStamp }: ReturnType<typeof import('./decision.ts').registerCrop>,
  signal: AbortSignal,
  status: Status,
  live?: Progress,
) {
  live?.crops(dateStamp ? [canvas, dateStamp] : [canvas], ['القصّ الاحتياطي', 'ختم التاريخ']);
  let raw = '',
    partial = false;
  try {
    await scan(canvas, signal, (event) => {
      if (event.text) raw += event.text;
      if (event.state === 'waiting') status('بانتظار انتهاء القراءة الجارية · ستستأنف القراءة تلقائيًا');
      else if (event.state) status(event.state === 'loading' ? 'تحميل النموذج المحلي' : 'قراءة المقرر');
    });
  } catch (error) {
    if (!raw || signal.aborted) throw error;
    partial = true;
  }
  const record = parseRecord(raw, { ...info, ocr: true });
  live?.values(record.values);
  record.notes.push('تعذّر تحديد الحقول باستخدام YOLO. استُخدمت القراءة الاحتياطية، راجع الصفحة.');
  if (partial) record.notes.push('توقفت قراءة الصفحة قبل اكتمالها.');
  else if (dateStamp && record.retryStamp) {
    status('إعادة قراءة ختم التاريخ');
    raw += await retryDateStamp(record, dateStamp, signal);
  }
  return { ...record, raw, incomplete: partial };
}

// An adjacent handwritten number can obscure the stamp in the first pass.
async function retryDateStamp(
  record: ReturnType<typeof parseRecord>,
  image: HTMLCanvasElement,
  signal: AbortSignal,
) {
  let stamp = '';
  try {
    await scan(image, signal, (event) => {
      if (event.text) stamp += event.text;
    });
    const date = dateValue(
      stamp
        .trim()
        .replace(/^[.:\s-]+|[.\s]+$/g, '')
        .replace(/^(\d)\s+(\d)/, '$1$2'),
    );
    if (date) {
      record.values[1] = date;
      if (record.linked) record.values[2] = date;
      record.notes.push('قُرئ تاريخ التحرير من ختم أعلى الصفحة في محاولة ثانية. تحقّق منه في الأصل.');
    }
    return '\n\nختم أعلى الصفحة\n' + stamp;
  } catch {
    signal.throwIfAborted();
    record.notes.push('تعذّرت إعادة قراءة الختم.');
    return '';
  }
}
