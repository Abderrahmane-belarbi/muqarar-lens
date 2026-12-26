import { dateValue } from '../shared/dates.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRecord, TYPES } from '../shared/records.ts';

test('recognise real Gregorian dates in Algerian Arabic and French, including Arabic numerals', () => {
  for (const [text, date] of [
    ['١٤ جويلية ٢٠٢٤', '2024-07-14'],
    ['06 SEP. 2023', '2023-09-06'],
    ['2 févr. 2025', '2025-02-02'],
    ['02/03/2025', '2025-03-02'],
    ['2024-02-29', '2024-02-29'],
    ['31 أفريل 2024', ''],
    ['29-02-2023', ''],
    ['3 JUIL. 2023', '2023-07-03'],
  ])
    assert.equal(dateValue(text), date, text);
});

test('keep stamp, quoted reference and dates separate, preserve the text after the first-article heading', () => {
  const title =
    'مستخرج من المقرر الجماعي رقم 777 المؤرخ في 09 أوت 2021 يتضمن إعادة ترتيب في الوظيفة العليا';
  const article = 'المادّة الأولى: يُرَتّب السيد عمر بن مثال في الوظيفة العليا\nبصفة مدير، الصنف 01.';
  const row = parseRecord(
    '00888 - 6 SEP. 2021 ' +
      title +
      '\n' +
      article +
      '\nالمادة الثانية: يسري مفعوله، إبتداءا من 01 جانفي 2021.',
    { isolated: true },
  );
  assert.deepEqual(row.values, [
    '00888',
    '2021-09-06',
    '2021-01-01',
    title,
    'إعادة ترتيب',
    article.slice(article.indexOf(':') + 2),
    'عمر بن مثال',
  ]);
  assert.ok(row.notes.some((n) => n.includes('أعلى')));
  const noStamp = parseRecord(title + ' ' + article);
  assert.deepEqual(noStamp.values.slice(0, 3), ['', '', '']);
});

test('prefer issue date in the footer and link an effective date based on signature', () => {
  const row = parseRecord(
    '3 SEP 2024 مقرر رقم 00042 يتضمن نقل\nالمادة 01: تنقل السيدة ندى عمر من الإدارة.\nالمادة 02: يسري مفعوله ابتداء من تاريخ إمضائه. حرر بالجزائر في 14/08/2024',
  );
  assert.deepEqual(row.values.slice(0, 3), ['00042', '2024-08-14', '2024-08-14']);
  assert.equal(row.values[6], 'ندى عمر');
  assert.equal(row.linked, true);
  assert.ok(row.notes.some((n) => n.includes('يختلف')));
});

test('preserve an explicit first article effective date and ignore preamble dates', () => {
  const row = parseRecord(
    'مقرر ترقية في الوظيفة العليا 1123 3 SEP. 2024 إن وزير المالية بمقتضى القانون رقم 65 المؤرخ في 10 جويلية 2020 يقرر المادة الأولى: يرقى المعني حسن كريم في الرتبة ابتداءً من 14 جويلية 2024. المادة الثانية: ينفذ المقرر.',
  );
  assert.deepEqual(row.values.slice(0, 5), [
    '1123',
    '2024-09-03',
    '2024-07-14',
    'مقرر ترقية في الوظيفة العليا',
    'ترقية',
  ]);
  assert.equal(row.values[6], 'حسن كريم');
  assert.equal(row.linked, false);
});

test('missing effective date inherits issue, unreadable or conflicting dates prompt review', () => {
  const raw = 'مقرر رقم 40 تعيين المادة الأولى: يعين السيد عمر علي بصفة مدير. المادة الثانية: ';
  const footer = ' حرر في 02 جانفي 2025';
  assert.equal(parseRecord(raw + footer).values[2], '2025-01-02');
  const illegible = parseRecord(raw + 'ابتداء من ؟؟؟' + footer + ' إمضاء الوزير');
  assert.equal(illegible.values[2], '');
  assert.equal(illegible.linked, false);
  const conflict = parseRecord('01 FEB. 2023 02 MARS 2024 03 AVR 2025 ' + raw);
  assert.equal(conflict.values[1], '');
  assert.ok(conflict.notes.length);
});

test('match every menu label in the title and preserve article verb support', () => {
  assert.equal(new Set(TYPES).size, 32);
  for (const type of TYPES)
    assert.equal(parseRecord('مقرر ' + type + ' المادة الأولى: النص').values[4], type);
  for (const [type, verb] of Object.entries({
    ترقية: 'يرقى',
    ترتيب: 'يرتب',
    إدماج: 'يدمج',
    نقل: 'ينقل',
    استقالة: 'تقبل استقالة',
    تقاعد: 'يحال على التقاعد',
    انتداب: 'ينتدب',
    تعيين: 'يعين',
    'إنهاء مهام': 'تنهى مهام',
  })) {
    assert.equal(parseRecord('المادة الأولى: ' + verb + ' السيد عمر سالم في الرتبة.').values[4], type);
  }
});

test('read a slanted stamp with spaces inside its day and a separate handwritten number', () => {
  const row = parseRecord(
    '234 2 7 JUIL. 2023 مقرر رقم مؤرخ في يتضمن تجديد فترة تعيين مدير ولائي بالنيابة المادة الأولى: تجدد فترة تعيين السيد عمر سالم بصفة مدير إبتداءا من 14 جويلية 2023. المادة الثانية: ينشر المقرر.',
    { isolated: true, uncertain: true },
  );
  assert.deepEqual(row.values.slice(0, 5), [
    '234',
    '2023-07-27',
    '2023-07-14',
    'مقرر يتضمن تجديد فترة تعيين مدير ولائي بالنيابة',
    'تعيين',
  ]);
  assert.ok(row.notes.some((n) => n.includes('رقم القرار')));
});

test('strip only first-article headings and leave other references intact', async () => {
  const { articleBody } = await import('../shared/records.ts');
  const body = 'يُعيّن السيد عمر في الوظيفة.\nوفق المادة الأولى من النص.';
  for (const head of [
    'المادة الأولى',
    'المادة الاولى',
    'المادة الأولي',
    'المادة الاولي',
    'المادّةُ الأُولَى',
    'المــادة الأولى',
  ]) {
    assert.equal(articleBody(head + ' : ' + body), body);
    assert.equal(articleBody(head + '\n' + body), body);
  }
  for (const text of [body, 'المادة الثانية: ينفذ المقرر', 'المادة الأولية', 'مادة وحيدة: نص'])
    assert.equal(articleBody(text), text);
});
