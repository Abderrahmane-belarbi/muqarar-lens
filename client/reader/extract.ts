import { scan } from '../processing/ocr.ts';
import { pageImage, type Source, separateEntries } from '../processing/document.ts';

export type Settings = { quality: 'fast' | 'balanced' | 'detail'; native: boolean };
export type { Source };
type Progress = {
  showPage: (number: number, canvas: HTMLCanvasElement) => void;
  status: (text: string, phase: string) => void;
  text: (value: string) => void;
};

export function count(value: number, unit: string) {
  return value.toLocaleString('en') + ' ' + unit + (value === 1 ? '' : 's');
}

export async function extract(source: Source, settings: Settings, signal: AbortSignal, view: Progress) {
  const start = performance.now();
  let page = 1,
    native = 0,
    phase = 'Preparing page',
    result = '';
  function elapsed() {
    const seconds = Math.floor((performance.now() - start) / 1000);
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }
  function status(next = phase) {
    phase = next;
    const prefix = source.pages > 1 ? 'Page ' + page + ' of ' + source.pages + ' · ' : '';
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
      status('Preparing page');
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
              status('Extracting text');
              if (result) result += '\n\n';
            }
            result += event.text;
            publish();
          } else {
            status(
              event.state === 'loading'
                ? 'Loading Nuqta 4B'
                : event.state === 'waiting'
                  ? 'Waiting for the current scan to finish'
                  : 'Reading image',
            );
          }
        },
        undefined,
      );
      result = result.slice(0, beginning) + separateEntries(result.slice(beginning));
    }
    signal.throwIfAborted();
    if (!result.trim()) throw Error('No text found. Try a clearer file or High detail mode.');
    return (
      'Complete · ' +
      (native === source.pages ? 'PDF text' : count(source.pages, 'page')) +
      ' · ' +
      elapsed()
    );
  } catch (error) {
    const reason = signal.aborted
      ? 'Extraction stopped.'
      : error instanceof Error
        ? error.message
        : 'Could not read this file.';
    throw Error(reason + (result ? ' Showing partial text.' : ''));
  } finally {
    clearInterval(timer);
    cancelAnimationFrame(frame);
    view.text(result);
  }
}
