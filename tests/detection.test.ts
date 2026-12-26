import { quad } from '../shared/obb.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFields, selectBoxes } from '../client/processing/detection.ts';
import { recordFromCrops } from '../shared/records.ts';

const box = (box: number[], confidence = 0.82) => ({ box, confidence });
const raw = [
  box([0.8, 0.11, 0.87, 0.15]),
  box([0.12, 0.8, 0.23, 0.85]),
  box([0.26, 0.12, 0.74, 0.18]),
  box([0.04, 0.6, 0.96, 0.69]),
  box([0.05, 0.67, 0.95, 0.76]),
];
const parts = [
  '٠٠٣ ٧',
  '17 AVR. 2024',
  'مستخرج من المقرر الجماعي رقم 777 المؤرخ في 03 ماي 2021 يتضمن إعادة ترتيب',
  'المادة الأولى: يرتب السيد أحمد محمد بصفة مدير.',
  'المادة الثانية: ينفذ هذا المقرر ابتداء من 22 فيفري 2024.',
];

test('YOLO keeps the two stamps separate from references in the title and dates inside the articles', () => {
  const result = recordFromCrops(parts, raw);
  assert.deepEqual(result.values, [
    '0037',
    '2024-04-17',
    '2024-02-22',
    parts[2],
    'إعادة ترتيب',
    'يرتب السيد أحمد محمد بصفة مدير.',
    'أحمد محمد',
  ]);
  assert.equal(result.linked, false);
  const missing = recordFromCrops(['', '', ...parts.slice(2)], [null, null, ...raw.slice(2)]);
  assert.deepEqual(missing.values.slice(0, 3), ['', '', '2024-02-22']);
  assert.ok(missing.notes.length >= 2);
});

test('YOLO rejects ambiguous dates and handles signing and a single article', () => {
  const signed = [...parts.slice(0, 4), 'المادة الثانية: ابتداء من تاريخ إمضائه'];
  assert.equal(recordFromCrops(signed, raw).values[2], '2024-04-17');
  signed[1] = '2024 جوان 24';
  assert.equal(recordFromCrops(signed, raw).values[1], '2024-06-24');
  signed[1] = '17 AVR. 2024 / 18 AVR. 2024';
  assert.equal(recordFromCrops(signed, raw).values[1], '');
  const solo = recordFromCrops(
    [...parts.slice(0, 3), 'مادة وحيدة: يرقى السيد أحمد محمد.', ''],
    [...raw.slice(0, 4), null],
  );
  assert(!solo.notes.some((s) => s.includes('المادة الثانية')));
  const weak = recordFromCrops(parts, [box(raw[0].box, 0.23), ...raw.slice(1)]);
  assert(weak.notes.some((s) => s.includes('رقم القرار')));
});

test('YOLO rejects malformed rectangles, removes duplicates and splits adjacent paragraphs', () => {
  assert.equal(selectBoxes(null), null);
  assert.equal(selectBoxes([...raw.slice(0, 3), null, null]), null);
  const boxes = selectBoxes([box([-1, 0.3, 0.4, 1]), ...raw.slice(1)]);
  assert.ok(boxes && boxes[3] && boxes[4]);
  assert.equal(boxes[0], null);
  assert(boxes[3].box[3] < raw[3].box[3]);
  assert(boxes[4].box[1] > raw[4].box[1]);
  assert.equal(selectBoxes([...raw.slice(0, 4), box(raw[3].box, 0.53)])?.[4], null);
  assert.equal(selectBoxes([box(raw[0].box, NaN), ...raw.slice(1)])?.[0], null);
});

type RequestOptions = { headers: Record<string, string>; signal: AbortSignal; body: Blob };
function fakeCrops(onEncode?: () => void) {
  return {
    boxes: raw.map((p) => ({ ...p, quad: quad(p.box) })),
    parts: parts.map(() => ({
      toBlob: (cb: BlobCallback) => {
        onEncode?.();
        cb(new Blob(['png']));
      },
    })),
  };
}

test('an interrupted stamp does not discard the remaining crops or export a partial number', async (t) => {
  const controller = new AbortController();
  const selection = fakeCrops();
  const requested: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, { headers, signal }: RequestOptions) => {
    assert.equal(url, '/api/ocr');
    assert.equal(signal, controller.signal);
    const i = requested.length;
    requested.push(headers['X-Nuqta-Field']);
    const events =
      i === 0 ? [{ text: '003' }, { error: 'interrupted' }] : [{ text: parts[i] }, { done: true }];
    return new Response(events.map((e) => JSON.stringify(e) + '\n').join(''));
  });
  const result = await readFields(selection, controller.signal, () => {});
  assert.deepEqual(requested, ['number', 'issue', 'title', 'article', 'article']);
  assert.deepEqual(result.values.slice(0, 3), ['', '2024-04-17', '2024-02-22']);
  assert.match(result.raw, /003/);
  assert.ok(result.notes.some((s) => s.includes('رقم القرار')));
  controller.abort();
  await assert.rejects(
    readFields(selection, controller.signal, () => {}),
    { name: 'AbortError' },
  );
  assert.equal(requested.length, 5);
});

const engineBusy = 'Nuqta is reading another page. Retry in a moment.';
const events = (...items: unknown[]) =>
  new Response(items.map((item) => JSON.stringify(item) + '\n').join(''));

test('busy OCR retries the same approved crop once available, without skipping fields', async (t) => {
  const requests: RequestOptions[] = [],
    statuses: string[] = [];
  let encoded = 0;
  const selection = fakeCrops(() => encoded++);
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestOptions) => {
    requests.push(options);
    if (requests.length === 1) return events({ error: engineBusy });
    return events({ state: 'reading' }, { text: parts[requests.length - 2] }, { done: true });
  });
  const result = await readFields(selection, new AbortController().signal, (s) => statuses.push(s));
  assert.deepEqual(
    requests.map((r) => r.headers['X-Nuqta-Field']),
    ['number', 'number', 'issue', 'title', 'article', 'article'],
  );
  assert.equal(encoded, parts.length);
  assert.equal(requests[0].body, requests[1].body);
  assert.ok(statuses.some((s) => s.includes('بانتظار')));
  assert.equal(result.incomplete, false);
  assert.deepEqual(result.values, recordFromCrops(parts, raw).values);
});

test('stopping a page while waiting for OCR cancels retries and all remaining fields', async (t) => {
  const controller = new AbortController();
  const selection = fakeCrops();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return events({ error: engineBusy });
  });
  await assert.rejects(
    readFields(selection, controller.signal, (status) => {
      if (status.includes('بانتظار')) queueMicrotask(() => controller.abort());
    }),
    { name: 'AbortError' },
  );
  assert.equal(calls, 1);
});

test('a sustained busy response ends the page once, not once per remaining field', async (t) => {
  const selection = fakeCrops();
  let calls = 0;
  t.mock.method(performance, 'now', () => calls * 310000);
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return events({ error: engineBusy });
  });
  await assert.rejects(
    readFields(selection, new AbortController().signal, () => {}),
    /مشغول/,
  );
  assert.equal(calls, 1);
});
