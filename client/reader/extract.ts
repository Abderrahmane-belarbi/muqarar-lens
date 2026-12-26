import { count, preparing, pageLabel } from './format';
import { scan } from '../processing/ocr.ts';
import { pageImage, type Source, separateEntries } from '../processing/document.ts';

export type Settings = { quality: 'fast' | 'balanced' | 'detail'; native: boolean };
export type { Source };
type Progress = {
  showPage: (number: number, canvas: HTMLCanvasElement) => void;
  status: (text: string, phase: string) => void;
  text: (value: string) => void;
};

export async function extract(source: Source, settings: Settings, signal: AbortSignal, view: Progress) {
  const start = performance.now();
  let page = 1,
    native = 0,
    phase = preparing,
    result = '';
  function elapsed() {
    const seconds = Math.floor((performance.now() - start) / 1000);
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }
  function status(next = phase) {
    phase = next;
    const prefix = source.pages > 1 ? pageLabel(page, source.pages) + ' · ' : '';
    if (!signal.aborted) view.status(prefix + phase + ' · ' + elapsed(), phase);
  }
  const timer = setInterval(() => status(), 1000);
  // Coalesce tokens into one React update per frame and always flush on stop.
  let frame = 0;
  function publish() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        view.text(result);
      });
  }
  try {
    for (page = 1; page <= source.pages; page++) {
      status(preparing);
      const skipPreview = page > 1 && page < source.pages;
      const input = await source.read(page, settings, signal, skipPreview);
      signal.throwIfAborted();
      if (input.canvas) view.showPage(page, input.canvas);
      if (input.blank) continue;
      if (input.text) {
        native++;
        result += (result ? '\n\n' : '') + input.text;
        publish();
        continue;
      }
      const beginning = result.length;
      await scan(
        pageImage(input),
        signal,
        (event) => {
          signal.throwIfAborted();
          if (event.text) {
            if (result.length === beginning) {
              status('استخراج النص');
              if (result) result += '\n\n';
            }
            result += event.text;
            publish();
          } else {
            status(
              event.state === 'loading'
                ? 'تحميل نموذج القراءة'
                : event.state === 'waiting'
                  ? 'انتظار انتهاء القراءة الحالية'
                  : 'قراءة الصورة',
            );
          }
        },
        undefined,
      );
      result = result.slice(0, beginning) + separateEntries(result.slice(beginning));
    }
    signal.throwIfAborted();
    if (!result.trim()) throw Error('لم يُعثر على نص. جرّب صورة أوضح أو اختر الجودة العالية.');
    return (
      'اكتملت القراءة · ' +
      (native === source.pages ? 'نص PDF مضمّن' : count(source.pages, 'page')) +
      ' · ' +
      elapsed()
    );
  } catch (error) {
    const reason = signal.aborted
      ? 'توقّفت القراءة.'
      : error instanceof Error
        ? error.message
        : 'تعذّرت قراءة هذا الملف.';
    throw Error(reason + (result ? ' يظهر الجزء الذي اكتملت قراءته فقط.' : ''));
  } finally {
    clearInterval(timer);
    cancelAnimationFrame(frame);
    view.text(result);
  }
}
