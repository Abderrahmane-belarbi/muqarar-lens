import { encodePage } from '../processing/ocr.ts';
import { live } from './live.ts';
import type { Entry, Display, Status } from '../processing/types.ts';
import type { Options } from '../register/BatchOptions.tsx';
import type { Boxes } from '../../shared/obb.ts';
import { pageImage, openDocument, type Source } from '../processing/document.ts';
import { emptyValues } from '../../shared/records.ts';

export type Job = {
  file: File;
  page: number;
  version: number;
  preparation: number;
  boxes: Boxes;
  original: Boxes;
  history: Boxes[];
  approved?: boolean;
  corrected?: boolean;
  signature?: string;
  row?: Entry | null;
  skip?: string;
  reading?: AbortController | null;
};
export type Message = (text: string, alert?: boolean) => void;
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const label = (job: Job) => job.file.name + ' · ص ' + job.page;
export function describe(row: Entry | Job) {
  if (!('values' in row)) return 'تشابه مع صفحة معتمدة في الدفعة · ' + label(row);
  const [number, date, , , kind, , name] = row.values;
  return ['صف مشابه', number && 'قرار ' + number, date, kind, name, row.values[3].slice(0, 110)]
    .filter(Boolean)
    .join(' · ');
}
// Each reader owns at most one open PDF. The OCR queue holds page references, not bitmaps.
export function reader() {
  let current: File | undefined,
    doc: Source | null = null;
  async function open(file: File) {
    if (doc && current === file) return doc;
    await doc?.close();
    doc = null;
    current = file;
    doc = await openDocument(file);
    return doc;
  }
  return {
    open,
    close: () => doc?.close(),
    async canvas(job: Job, signal: AbortSignal) {
      const file = await open(job.file);
      const input = await file.read(job.page, { quality: 'locate', native: false }, signal);
      signal.throwIfAborted();
      return pageImage(input);
    },
  };
}

export function failure(error: unknown): Entry {
  return {
    values: emptyValues(),
    notes: ['تعذّرت القراءة الآلية. يمكنك إدخال البيانات من الصورة.', errorText(error)],
    linked: true,
    incomplete: true,
  };
}

export function complete(job: Job, row: Entry) {
  row.file = job.file;
  row.page = job.page;
  // Empty or interrupted results must not block a retry.
  if (!row.incomplete && row.values.some((v) => v.trim())) row.signature = job.signature;
  job.row = row;
}

export async function readJob(
  job: Job,
  canvas: HTMLCanvasElement,
  settings: Options,
  signal: AbortSignal,
  status: Status,
  read: (status: Status, display: Display) => Promise<Entry>,
) {
  const version = job.version;
  const display = live.start(job, canvas);
  // Encode one immutable page while the model reads. Only persist a still-approved result.
  const encoded = settings.archive ? encodePage(canvas).catch(() => null) : null;
  const report: Status = (stage) => {
    display.stage(stage);
    status(stage);
  };
  let row: Entry;
  try {
    row = await read(report, display);
  } catch (error) {
    signal.throwIfAborted();
    row = { ...failure(error), boxes: job.boxes.length ? job.boxes : undefined };
  }
  signal.throwIfAborted();
  if (job.version !== version) return;
  if (!row.values.some(Boolean)) row.incomplete = true;
  display.finish(row);
  if (encoded) {
    try {
      const body = await encoded;
      signal.throwIfAborted();
      if (job.version !== version) return;
      if (!body) throw Error('PNG');
      const res = await fetch('/api/pages', {
        method: 'POST',
        signal,
        body,
        headers: { 'X-Nuqta': '1' },
      });
      if (!res.ok) throw Error('Archive');
      const { id } = await res.json();
      if (!/^[0-9a-f]{64}$/.test(id)) throw Error('Image ID');
      row.imageId = id;
    } catch {
      signal.throwIfAborted();
      row.archiveFailed = true;
      row.notes.push('تعذّر حفظ صورة الصفحة. لن يتوفر رابط الصورة لهذا الصف.');
    }
  }
  if (job.version === version) complete(job, row);
}
