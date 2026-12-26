import { readerBusy, responseLines } from '../../shared/lines.ts';

export type Encodable = Pick<HTMLCanvasElement, 'toBlob'>;
type ScanEvent = { text?: string; state?: string; error?: string; done?: boolean };
export function encodePage(canvas: Encodable) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function prepareImage(canvas: Encodable, signal: AbortSignal, field?: string) {
  signal.throwIfAborted();
  const body = await encodePage(canvas);
  signal.throwIfAborted();
  if (!body) throw new Error('تعذّر تجهيز الصفحة. جرّب القراءة السريعة.');
  const headers: Record<string, string> = { 'X-Nuqta': '1' };
  if (field) headers['X-Nuqta-Field'] = field;
  return { method: 'POST', headers, body, signal };
}

export async function sendImage(path: string, canvas: Encodable, signal: AbortSignal) {
  return fetch(path, await prepareImage(canvas, signal));
}

function waitForReader(signal: AbortSignal, ms: number) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

export async function scan(
  canvas: Encodable,
  signal: AbortSignal,
  onEvent: (event: ScanEvent) => void,
  field?: string,
) {
  const request = await prepareImage(canvas, signal, field);
  const deadline = performance.now() + 5 * 60_000;
  let delay = 500;
  while (true) {
    signal.throwIfAborted();
    const response = await fetch('/api/ocr', request);
    if (!response.ok) throw new Error('تعذّرت قراءة الصورة محليًا. جرّب القراءة السريعة.');
    let started = false,
      busy = false;
    for await (const line of responseLines(response)) {
      if (!line.trim()) continue;
      const event: ScanEvent = JSON.parse(line);
      // Only a rejection before the first event is safe to replay.
      if (!started && event.error === readerBusy) {
        busy = true;
        break;
      }
      if (event.error) throw new Error(event.error);
      if (event.done) return;
      started = true;
      onEvent(event);
    }
    if (!busy) throw new Error('انقطع الاتصال. تحقّق من نافذة تشغيل البرنامج وأعد المحاولة.');
    if (performance.now() >= deadline) {
      throw Object.assign(new Error('محرك القراءة مشغول. أعد المحاولة بعد قليل.'), { code: 'OCR_BUSY' });
    }
    if (delay === 500) onEvent({ state: 'waiting' });
    await waitForReader(signal, delay);
    delay = Math.min(delay * 2, 3000);
  }
}
