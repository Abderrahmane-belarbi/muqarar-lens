import type { PDFOperatorList } from 'pdfjs-dist/types/src/display/api';
import type { PageViewport } from 'pdfjs-dist/types/src/display/display_utils';

type Quality = keyof typeof budgets;
type Word = {
  str: string;
  transform: number[];
  dir: string;
  height: number;
  width: number;
  hasEOL?: boolean;
};
export type PageInput = { canvas?: HTMLCanvasElement; text?: string; blank?: boolean };
export type Source = {
  pages: number;
  dimensions?: string;
  close: () => void | Promise<void>;
  read: (
    page: number,
    settings: { native: boolean; quality: Quality },
    signal: AbortSignal,
    skipTextPreview?: boolean,
  ) => PageInput | Promise<PageInput>;
};
export function pageImage(input: PageInput) {
  if (!input.canvas) throw new Error('Unable to render this page.');
  return input.canvas;
}

// "locate" is used only in the browser before extracting the selected regions.
const budgets = { fast: 430_000, balanced: 1_120_000, detail: 2_400_000, locate: 4_200_000 };

// Size pages before sending them to the CPU. Don't enlarge word/line crops.
export function fit(width: number, height: number, quality: Quality) {
  const area = budgets[quality];
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  const enlarge = quality === 'detail' && short >= 450 && long <= 2 * short;
  const scale = Math.min(8192 / long, Math.sqrt(area / (width * height)), enlarge ? Infinity : 1);
  return [width, height].map((n) => Math.max(1, Math.round(n * scale)));
}

export function readableText(items: (Word | { type: string })[]) {
  let lines = [],
    line = '',
    previous: Word | undefined;
  for (const item of items) {
    if (!('str' in item) || typeof item.str !== 'string') continue;
    if (
      previous &&
      Math.abs(previous.transform[5] - item.transform[5]) > Math.max(3, item.height * 0.6)
    ) {
      lines.push(line.trim());
      line = '';
    }
    if (previous && line && !/\s$/.test(line) && !/^\s/.test(item.str)) {
      const gap =
        item.dir === 'rtl'
          ? previous.transform[4] - item.transform[4] - item.width
          : item.transform[4] - previous.transform[4] - previous.width;
      if (gap > item.height * 0.18) line += ' ';
    }
    line += item.str;
    previous = item;
    if (item.hasEOL) {
      lines.push(line.trim());
      line = '';
      previous = undefined;
    }
  }
  const text = [...lines, line.trim()].filter(Boolean).join('\n');
  if (!/[\p{L}\p{N}]/u.test(text) || /[\ufffd\u0000-\u0008\ue000-\uf8ff]/u.test(text)) return '';
  return text;
}

// The model can flatten an entire table of contents into a single line.
export function separateEntries(text: string) {
  const leader = /(\.{5,}[ \t]*\p{Nd}{1,5})[ \t]+(?=\p{L})/gu;
  return (text.match(leader)?.length ?? 0) >= 2 ? text.replace(leader, '$1\n') : text;
}

export function surface(
  width: number,
  height: number,
  options: CanvasRenderingContext2DSettings = { alpha: false },
) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', options);
  if (!ctx) throw new Error('Unable to allocate the page canvas.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

export function scaledCopy(source: ImageBitmap | HTMLCanvasElement, quality: Quality) {
  const [width, height] = fit(source.width, source.height, quality);
  const ctx = surface(width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return ctx.canvas;
}

// Use the original pixel count for a single page-sized scan, without
// mistaking a logo on an otherwise vector page for the whole document.
function scanPixels(
  { fnArray, argsArray }: PDFOperatorList,
  ops: typeof import('pdfjs-dist').OPS,
  viewport: PageViewport,
) {
  let matrix = new DOMMatrix(viewport.transform);
  const stack = [];
  let pixels = Infinity;
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i],
      args = argsArray[i];
    if (op === ops.save) stack.push(matrix);
    else if (op === ops.restore) matrix = stack.pop() || matrix;
    else if (op === ops.transform) matrix = matrix.multiply(new DOMMatrix(args));
    else if (op === ops.paintImageXObject || op === ops.paintInlineImageXObject) {
      const area = Math.abs(matrix.a * matrix.d - matrix.b * matrix.c);
      if (pixels !== Infinity || area < viewport.width * viewport.height * 0.9) return Infinity;
      pixels = op === ops.paintImageXObject ? args[1] * args[2] : args[0].width * args[0].height;
    } else if (op !== ops.dependency) return Infinity;
  }
  return pixels > 0 ? pixels : Infinity;
}

async function openPdf(file: File): Promise<Source> {
  const path = '/pdf/build/pdf.min.mjs';
  const pdfjs: typeof import('pdfjs-dist') = await import(/* @vite-ignore */ path);
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf/build/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    enableXfa: false,
    cMapUrl: '/pdf/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdf/standard_fonts/',
    wasmUrl: '/pdf/wasm/',
    iccUrl: '/pdf/iccs/',
    maxImageSize: 80_000_000,
  });
  let pdf;
  try {
    pdf = await task.promise;
  } catch (error) {
    await task.destroy();
    throw new Error(
      error instanceof Error && error.name === 'PasswordException'
        ? 'This PDF is locked. Choose an unlocked copy.'
        : 'Unable to open this PDF. Check the file and try again.',
    );
  }
  return {
    pages: pdf.numPages,
    close: () => task.destroy(),
    async read(number, settings, signal, skipTextPreview = false) {
      const page = await pdf.getPage(number);
      try {
        const base = page.getViewport({ scale: 1 });
        let text = '',
          blank = false,
          nativePixels = Infinity;
        if (settings.native) {
          try {
            text = readableText((await page.getTextContent()).items);
          } catch {
            /* Render for OCR. */
          }
        }
        if (text.length < 80) {
          const list = await page.getOperatorList();
          const ops = list.fnArray;
          blank = !ops.length;
          const imageOps = [
            pdfjs.OPS.paintImageXObject,
            pdfjs.OPS.paintInlineImageXObject,
            pdfjs.OPS.paintImageMaskXObject,
          ];
          if (ops.some((op) => imageOps.includes(op))) {
            text = '';
            if (settings.quality !== 'detail') nativePixels = scanPixels(list, pdfjs.OPS, base);
          }
        }
        if (text && skipTextPreview) return { text };
        const budget =
          text && settings.quality !== 'locate'
            ? 850_000
            : Math.min(nativePixels, budgets[settings.quality]);
        const scale = Math.min(
          8192 / Math.max(base.width, base.height),
          Math.sqrt(budget / (base.width * base.height)),
        );
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        signal.throwIfAborted();
        const render = page.render({ canvas, viewport });
        const stop = () => render.cancel();
        signal.addEventListener('abort', stop, { once: true });
        try {
          await render.promise;
        } finally {
          signal.removeEventListener('abort', stop);
        }
        return { canvas, text, blank };
      } finally {
        page.cleanup();
      }
    },
  };
}

export async function openDocument(file: File): Promise<Source> {
  if (file.size > 50 * 1024 ** 2) throw new Error('Choose a file up to 50 MB.');
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return openPdf(file);
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
    throw new Error('Choose a JPG, PNG, WebP or PDF file.');
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Unable to open the image. Check the file and try again.');
  }
  return {
    pages: 1,
    dimensions: bitmap.width + ' × ' + bitmap.height,
    close: () => bitmap.close(),
    read: (_, settings) => ({ canvas: scaledCopy(bitmap, settings.quality) }),
  };
}
