import test from 'node:test';
import assert from 'node:assert/strict';
import { fit, readableText, separateEntries } from '../client/processing/document.ts';
import { looping } from '../server/engine.ts';

test('input sizing preserves crops and caps high resolution photos', () => {
  assert.deepEqual(fit(857, 757, 'balanced'), [857, 757]);
  assert.deepEqual(fit(810, 155, 'detail'), [810, 155]);
  const [x, y] = fit(600, 850, 'detail');
  assert.ok(x * y >= 2_390_000 && x * y < 2_410_000);
  for (const q of ['fast', 'balanced', 'detail'] as const) {
    const [w, h] = fit(4608, 3456, q);
    assert.ok(w * h <= 2_450_000);
    assert.ok(Math.abs(w / h - 4 / 3) < 0.003);
  }
});

function item(str: string, x: number, y: number, dir = 'ltr') {
  return { str, transform: [1, 0, 0, 1, x, y], width: 30, height: 10, dir };
}

test('PDF text preserves rows and gaps in both directions', () => {
  assert.equal(
    readableText([
      item('hello', 0, 30),
      item('world', 35, 30),
      item('بداية', 50, 10, 'rtl'),
      item('السطر', 15, 10, 'rtl'),
    ]),
    'hello world\nبداية السطر',
  );
  assert.equal(readableText([item('fo', 0, 0), item('od', 30, 0)]), 'food');
});

test('unreadable PDF layers fall back to OCR', () => {
  assert.equal(readableText([]), '');
  assert.equal(readableText([{ type: 'beginMarkedContent' }, item('abc\ufffd', 0, 0)]), '');
  assert.equal(readableText([item('\ue005\ue074', 0, 0)]), '');
});

test('restore row breaks in a flattened index without changing normal sentences', () => {
  assert.equal(
    separateEntries('تمهيد..... ٢ مقدمة........ 3 فهرس'),
    'تمهيد..... ٢\nمقدمة........ 3\nفهرس',
  );
  assert.equal(separateEntries('That was..... 3 years ago'), 'That was..... 3 years ago');
});

test('loop detection distinguishes leaders from degenerate output', () => {
  assert.equal(looping('مرسوم' + '.'.repeat(48) + ' 14'), false);
  assert.equal(looping('نص عربي'.repeat(40)), true);
  assert.equal(looping('a'.repeat(300)), true);
});
