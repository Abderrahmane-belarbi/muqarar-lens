import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { readRegister, writeRegister } from '../server/workbook.ts';

const data = ['00075', '2026-03-14', '2026-02-01', '=2+2', 'تعيين', 'نص تجريبي', 'اسم تجريبي'];
const extended = [...data, '', '10.1', 'a'.repeat(64)];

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
