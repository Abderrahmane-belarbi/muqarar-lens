import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { readRegister, writeRegister } from '../server/workbook.ts';
import { HEADERS } from '../shared/records.ts';
import { TYPE_OPTIONS } from '../shared/decisionTypes.ts';

const data = ['00075', '2026-03-14', '2026-02-01', '=2+2', 'تعيين', 'نص تجريبي', 'اسم تجريبي'];
const extended = [...data, '', '10.1', 'a'.repeat(64)];

test('the validation range offers all 33 choices and round-trips without dropping rows', async () => {
  const rows = TYPE_OPTIONS.map((type) => data.with(4, type));
  const bytes = await writeRegister(rows);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  const [register, choices] = book.worksheets;
  assert.equal(choices.state, 'veryHidden');
  assert.deepEqual(choices.getColumn(1).values.slice(1), TYPE_OPTIONS);
  const list = register.getCell('E2').dataValidation;
  assert.equal(list.type, 'list');
  assert.deepEqual(register.getCell('E34').dataValidation, list);
  assert.deepEqual(book.definedNames.getRanges(list.formulae![0]).ranges, ['MuqararTypes!$A$1:$A$33']);
  assert.deepEqual(await readRegister(bytes), rows);
  book.addWorksheet('Extra');
  await assert.rejects(readRegister(await book.xlsx.writeBuffer()), /بورقة واحدة/);
});

test('old one-sheet registers preserve previous spellings and custom types', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('المقررات');
  const rows = ['إنتداب', 'إستقالة', 'تصنيف سابق'].map((type) => data.with(4, type));
  sheet.addRows([HEADERS, ...rows]);
  assert.deepEqual(await readRegister(await book.xlsx.writeBuffer()), rows);
  assert.deepEqual(await readRegister(await writeRegister(rows)), rows);
});

test('register retains leading zeros, literal text, dates, timing and local page ID', async () => {
  for (const row of [data, extended])
    assert.deepEqual(await readRegister(await writeRegister([row])), [row]);
});

test('legacy prefixed spreadsheets and absolute table links import without changing the original', async () => {
  const zip = await JSZip.loadAsync(await writeRegister([extended]));
  for (const file of [
    'xl/workbook.xml',
    'xl/worksheets/sheet1.xml',
    'xl/styles.xml',
    'xl/tables/table1.xml',
    'xl/sharedStrings.xml',
  ]) {
    const xml = await zip.file(file)!.async('string');
    zip.file(
      file,
      xml
        .replace(
          'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
          'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
        )
        .replace(/<(\/?)([a-zA-Z])/g, '<$1x:$2'),
    );
  }
  const rels = 'xl/worksheets/_rels/sheet1.xml.rels';
  zip.file(
    rels,
    (await zip.file(rels)!.async('string')).replaceAll('Target="../tables/', 'Target="/xl/tables/'),
  );
  const input = await zip.generateAsync({ type: 'nodebuffer' });
  const original = Buffer.from(input);
  assert.deepEqual(await readRegister(input), [extended]);
  assert.ok(input.equals(original));
});

test('rejects formulas in uploaded registers', async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await writeRegister([data]));
  wb.worksheets[0].getCell('D2').value = { formula: '2+2', result: 4 };
  await assert.rejects(readRegister(await wb.xlsx.writeBuffer()), /صيغ/);
});

test('imports an eight-column fingerprint register from a view of a larger buffer', async () => {
  const row = [...data, 'v1:' + 'a'.repeat(64) + ':1234567890abcdef'];
  const book = Buffer.from(await writeRegister([row]));
  const padded = Buffer.concat([Buffer.from('prefix'), book, Buffer.from('suffix')]);
  const view = padded.subarray(6, -6);
  assert.deepEqual(await readRegister(view), [row]);
  assert.deepEqual(view, book);
});
