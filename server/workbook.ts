import { dateValue } from '../shared/dates.ts';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { validSignature } from '../shared/fingerprints.ts';
import { pageId, existingPagePath } from './archive.ts';
import { pathToFileURL } from 'node:url';
import { HEADERS } from '../shared/records.ts';
import { TYPE_OPTIONS } from '../shared/decisionTypes.ts';

const metadata = 'Nuqta Page ID';
const extra = ['مدة الاستخراج (ثانية)', 'صورة المقرر'];
const typeSheet = 'MuqararTypes';
const typeRange = 'MuqararDecisionTypes';

// Excel truncates inline validation lists over 255 characters.
function addTypeList(book: ExcelJS.Workbook) {
  const sheet = book.addWorksheet(typeSheet, { state: 'veryHidden' });
  for (const type of TYPE_OPTIONS) sheet.addRow([type]);
  book.definedNames.add(typeSheet + '!$A$1:$A$' + TYPE_OPTIONS.length, typeRange);
}

function isTypeList(sheet: ExcelJS.Worksheet) {
  return (
    sheet.name === typeSheet &&
    sheet.state !== 'visible' &&
    sheet.columnCount === 1 &&
    sheet.rowCount === TYPE_OPTIONS.length &&
    TYPE_OPTIONS.every((type, i) => sheet.getCell(i + 1, 1).value === type)
  );
}

class InvalidRegister extends Error {}
const day = 86400000;
const epoch = Date.UTC(1899, 11, 30);

function readDate(value: unknown, row: number) {
  if (value == null || value === '') return '';
  if (typeof value === 'number' && Number.isInteger(value) && value > 365 && value < 110000) {
    value = new Date(epoch + value * day).toISOString().slice(0, 10);
  }
  const iso = dateValue(String(value));
  if (!iso)
    throw new InvalidRegister('تاريخ غير صالح في الصف ' + row + ' من ملف Excel. صحّحه ثم أعد الإرفاق.');
  return iso;
}

function checkRows(rows: unknown): asserts rows is string[][] {
  if (
    !Array.isArray(rows) ||
    rows.some(
      (r) =>
        !Array.isArray(r) ||
        ![7, 8, 10].includes(r.length) ||
        (r.length >= 8 && r[7] !== '' && !validSignature(r[7])) ||
        (r[8] && !/^\d{1,8}(?:\.\d{1,3})?$/.test(r[8])) ||
        (r[9] && !pageId(r[9])) ||
        r.some(
          (v) => typeof v !== 'string' || v.length > 32767 || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(v),
        ),
    )
  ) {
    throw new InvalidRegister('بيانات الجدول غير صالحة أو تتجاوز إحدى الخلايا 32767 حرفًا.');
  }
  if (rows.length > 20000) throw new InvalidRegister('الحد الأقصى للسجل الواحد هو 20000 صف.');
}

function plainValue(cell: ExcelJS.Cell) {
  if (cell.type === ExcelJS.ValueType.Formula)
    throw new InvalidRegister('يحتوي السجل على صيغ. احفظ نسخة بالقيم فقط قبل إرفاقها.');
  if (cell.type === ExcelJS.ValueType.Hyperlink || cell.type === ExcelJS.ValueType.RichText)
    return cell.text;
  if (cell.value instanceof Date) return cell.value.toISOString().slice(0, 10);
  if (cell.value != null && typeof cell.value === 'object')
    throw new InvalidRegister('قيمة غير صالحة في الخلية ' + cell.address);
  return cell.value ?? '';
}

// Previous exports used x: prefixes and absolute table relationship targets.
// Normalize only the spreadsheet namespace and internal table paths in memory.
async function compatibleWorkbook(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const book = await zip.file('xl/workbook.xml')?.async('string');
  const ns = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  if (!book?.includes(ns)) return bytes;
  for (const path of Object.keys(zip.files)) {
    if (/^xl\/(workbook|styles|sharedStrings|tables\/table\d+|worksheets\/sheet\d+)\.xml$/.test(path)) {
      const xml = await zip.files[path].async('string');
      if (xml.includes(ns))
        zip.file(path, xml.replace(ns, ns.replace('xmlns:x', 'xmlns')).replace(/<(\/?)x:/g, '<$1'));
    } else if (/^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/.test(path)) {
      const rels = await zip.files[path].async('string');
      zip.file(path, rels.replaceAll('Target="/xl/tables/', 'Target="../tables/'));
    }
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

export async function readRegister(input: ArrayBuffer | Uint8Array) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes[0] !== 80 || bytes[1] !== 75)
    throw new InvalidRegister('اختر ملف Excel بصيغة ‎.xlsx من سجل المقررات.');
  const wb = new ExcelJS.Workbook();
  const data = await compatibleWorkbook(bytes);
  // A pooled Node buffer may contain other bytes outside this view.
  const contents =
    data.buffer instanceof ArrayBuffer &&
    data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength
      ? data.buffer
      : Uint8Array.from(data).buffer;
  await wb.xlsx.load(contents);
  const sheets = wb.worksheets.filter((sheet) => !isTypeList(sheet));
  if (sheets.length !== 1)
    throw new InvalidRegister('أرفق سجلًا بورقة واحدة حتى لا تفقد أوراقًا عند التنزيل.');
  const sheet = sheets[0];
  const width = sheet.columnCount;
  const headers =
    width === 10 ? [...HEADERS, metadata, ...extra] : width === 8 ? [...HEADERS, metadata] : HEADERS;
  if (
    width !== headers.length ||
    sheet.rowCount > 20001 ||
    !headers.every((h, i) => plainValue(sheet.getRow(1).getCell(i + 1)) === h)
  )
    throw new InvalidRegister(
      'استخدم سجل المقررات الذي نزّلته من البرنامج بعناوين الأعمدة السبعة نفسها وبالترتيب نفسه، وبحد أقصى 20000 صف.',
    );
  const rows: string[][] = [];
  sheet.eachRow((line, n) => {
    if (n === 1) return;
    const row = headers.map((_, i) => plainValue(line.getCell(i + 1)));
    if (!row[9] && row.slice(0, 7).every((v) => v === '')) return;
    if (width === 10) {
      // Only use the displayed image ID. Never open an imported link or filesystem path.
      const id = String(row[9])
        .replaceAll('\\', '/')
        .split('/')
        .pop()!
        .replace(/\.png$/i, '');
      if (row[9] && !pageId(id)) throw new InvalidRegister('مسار صورة غير صالح في الصف ' + n + '.');
      row[9] = id;
      if (typeof row[8] === 'number') row[8] = String(Math.round(row[8] * 1000) / 1000);
    }
    rows.push(row.map((v, i) => (i === 1 || i === 2 ? readDate(v, n) : String(v))));
  });
  checkRows(rows);
  return rows;
}

export async function writeRegister(rows: unknown, base?: string) {
  checkRows(rows);
  if (!rows.length) throw new InvalidRegister('أضف مقررًا أولًا.');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('المقررات', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });
  addTypeList(book);
  const extended = rows.some((row) => row[8] || row[9]);
  const annotated = extended || rows.some((row) => row[7]);
  const headers = extended
    ? [...HEADERS, metadata, ...extra]
    : annotated
      ? [...HEADERS, metadata]
      : HEADERS;
  const widths = [17, 18, 18, 45, 28, 70, 28, 18, 24, 49];
  const data = rows.map((r, i) =>
    headers.map((_, j) => {
      const value = r[j] || '';
      if (j === 1 || j === 2) return value ? new Date(readDate(value, i + 2) + 'T00:00:00Z') : null;
      if (j === 8) return value ? Number(value) : null;
      if ((j === 0 || j === 9) && r[9] && value) {
        const path = base ? base + '/api/pages/' + r[9] : existingPagePath(r[9]);
        return {
          text: j === 0 ? value : path,
          hyperlink: base ? path : pathToFileURL(path).href,
          tooltip: 'فتح صورة المقرر',
        };
      }
      // ExcelJS only treats formula objects as formulas. OCR text is always a string.
      return value;
    }),
  );
  sheet.addTable({
    name: 'DecisionRecords',
    ref: 'A1',
    headerRow: true,
    totalsRow: false,
    style: { theme: 'TableStyleLight9', showRowStripes: true },
    columns: headers.map((name) => ({ name, filterButton: true })),
    rows: data,
  });
  headers.forEach((_, i) => {
    sheet.getColumn(i + 1).width = widths[i];
  });
  if (annotated) sheet.getColumn(8).hidden = true;
  const lines = (s: string, n: number) =>
    s.split(/\r?\n/).reduce((a, t) => a + Math.max(1, Math.ceil(t.length / n)), 0);
  sheet.eachRow((row, n) => {
    if (n === 1) row.height = 32;
    else {
      const r = rows[n - 2];
      row.height = Math.min(
        405,
        Math.max(74, 20 * Math.max(lines(r[3], 38), lines(r[5], 58), lines(r[6], 22)) + 12),
      );
      row.getCell(5).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [typeRange],
      };
      row.getCell(1).numFmt = '@';
      row.getCell(2).numFmt = row.getCell(3).numFmt = 'dd/mm/yyyy';
      if (extended) row.getCell(9).numFmt = '0.000';
    }
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      const link = cell.type === ExcelJS.ValueType.Hyperlink;
      cell.font = {
        name: 'Arial',
        size: 11,
        bold: n === 1,
        underline: link,
        color: { argb: link ? 'FF1454C8' : n === 1 ? 'FF12385D' : 'FF20354B' },
      };
      cell.alignment = {
        wrapText: true,
        vertical: 'middle',
        horizontal: n === 1 || col <= 3 || col === 9 ? 'center' : col === 10 ? 'left' : 'right',
      };
      if (n === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDAEAF7' } };
    });
  });
  return book.xlsx.writeBuffer();
}

// A separate, short-lived local process keeps the OCR server responsive and
// releases the spreadsheet engine's memory once the operation is complete.
if (process.send) {
  process.once(
    'message',
    async ({ action, bytes, base }: { action: 'read' | 'write'; bytes: Buffer; base?: string }) => {
      let result;
      try {
        const data =
          action === 'read'
            ? Buffer.from(JSON.stringify(await readRegister(bytes)))
            : Buffer.from(await writeRegister(JSON.parse(bytes.toString('utf8')), base));
        result = { data };
      } catch (error) {
        result = {
          error:
            error instanceof InvalidRegister
              ? error.message
              : action === 'read'
                ? 'تعذّر فتح السجل. تأكّد من سلامة ملف ‎.xlsx وأنّه غير محمي بكلمة مرور.'
                : 'تعذّر إنشاء ملف Excel. لم تتغيّر البيانات.',
        };
      }
      process.send?.(result, () => process.disconnect());
    },
  );
}
