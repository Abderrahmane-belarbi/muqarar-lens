import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractRecord } from '../client/processing/extraction.ts';
import { recordFromCrops, parseRecord, HEADERS } from '../shared/records.ts';
import { scan } from '../client/processing/ocr.ts';

const first = 'المادّة الأولَى: يُعيّن السيد أحمد سعيد بصفة مدير.';
const second = 'المادة الثّانية: ابتداء من 22 فيفري 2024.';
const title = 'مقرر رقم 123 يتضمن تعيين';
const text = [title, first, second, 'حرّر في 17 أفريل 2024.'].join('\n');
const signal = new AbortController().signal;

test('PDF text and detected crops agree and preserve the original article body', async () => {
  const doc = { read: async () => ({ text }) };
  const record = await extractRecord(doc, 1, signal, () => assert.fail('Unexpected OCR'));
  const boxes = Array(5).fill({ confidence: 0.9, box: [0.2, 0.7, 0.6, 0.8] });
  const crops = recordFromCrops(['123', '17 AVR. 2024', title, first, second], boxes);
  assert.deepEqual(record.values, [
    '123',
    '2024-04-17',
    '2024-02-22',
    title,
    'تعيين',
    first.slice(first.indexOf(':') + 2),
    'أحمد سعيد',
  ]);
  assert.deepEqual(crops.values, record.values);
  assert.equal(record.raw, text);
  assert.equal(
    parseRecord('مُقَرّر\n' + first + '\n' + second).values[5],
    first.slice(first.indexOf(':') + 2),
  );
});

test('blank pages have independent empty rows and do not start the model', async () => {
  const blank = () => extractRecord({ read: async () => ({ blank: true }) }, 1, signal, assert.fail);
  const row = await blank();
  row.values[0] = '007';
  assert.deepEqual(
    (await blank()).values,
    HEADERS.map(() => ''),
  );
});

test('OCR preserves Arabic across fragmented network chunks and reports incomplete streams', async (t) => {
  const image = { toBlob: (done: BlobCallback) => done(new Blob(['example'], { type: 'image/png' })) };
  let body = '\n{"text":"نص عربي"}\n{"done":true}\n';
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (const byte of new TextEncoder().encode(body)) controller.enqueue(Uint8Array.of(byte));
            controller.close();
          },
        }),
      ),
  );
  let value = '';
  await scan(image, signal, (event) => {
    value += event.text;
  });
  assert.equal(value, 'نص عربي');
  body = '{"text":"غير مكتمل"}\n';
  await assert.rejects(
    scan(image, signal, () => {}),
    /Connection interrupted/,
  );
});

test('a page cancelled during PNG encoding never reaches the server', async (t) => {
  const controller = new AbortController();
  const image = {
    toBlob: (done: BlobCallback) => {
      controller.abort();
      done(new Blob(['test']));
    },
  };
  const request = t.mock.method(globalThis, 'fetch', async () => assert.fail('Unexpected request'));
  await assert.rejects(
    scan(image, controller.signal, () => {}),
    { name: 'AbortError' },
  );
  assert.equal(request.mock.callCount(), 0);
});

test('a busy error after OCR started cannot replay partial text', async (t) => {
  const image = { toBlob: (done: BlobCallback) => done(new Blob(['test'])) };
  const body = [{ text: 'جزء' }, { error: 'Nuqta is reading another page. Retry in a moment.' }];
  const request = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(body.map((e) => JSON.stringify(e) + '\n').join('')),
  );
  let text = '';
  await assert.rejects(
    scan(image, signal, (event) => {
      text += event.text ?? '';
    }),
    /another page/,
  );
  assert.equal(text, 'جزء');
  assert.equal(request.mock.callCount(), 1);
});
