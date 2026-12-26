import assert from 'node:assert/strict';
import { testServer, pageErrors } from './browserSupport.ts';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { PDFDocument } from 'pdf-lib';

const output = '.test-output/';
const { url, ready, close } = testServer(4350);
const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let browser;
try {
  await ready;
  await mkdir(output, { recursive: true });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1366, height: 820 } });
  const tab = await context.newPage();
  tab.setDefaultTimeout(65000);
  const errors = pageErrors(tab);
  const get = (id: string) => tab.locator('#' + id);
  const snap = async (name: string) => {
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: output + name + '.png', fullPage: true });
  };
  const requested = new Set<string>();
  tab.on('request', (req) => requested.add(new URL(req.url()).pathname));
  await tab.goto(url + '/register');
  assert.equal((await tab.request.post(url + '/api/excel/read')).status(), 415);
  await get('headers').getByText('رقم القرار').waitFor();
  await snap('register');
  assert.ok(![...requested].some((path) => path.startsWith('/assets/Reader-')));
  assert.equal(await get('mode-register').getAttribute('aria-pressed'), 'true');
  const download = async (name: string) => {
    const promise = tab.waitForEvent('download');
    await get('download').click();
    const file = await promise;
    await file.saveAs(output + name + '.xlsx');
    return readFile(output + name + '.xlsx');
  };
  const previous = async (bytes: Buffer) => {
    await get('book').setInputFiles({ name: 'سجل سابق.xlsx', mimeType: xlsx, buffer: bytes });
    await get('status').filter({ hasText: 'إدراج' }).waitFor();
  };
  await get('add').click();
  await get('number').fill('00037');
  await get('issue').fill('2025-02-03');
  assert.equal(await get('effective').inputValue(), '2025-02-03');
  await get('article').fill('=2+2');
  await get('person').fill('أحمد سعيد');
  const kind = get('kind');
  const options = get('kind-list').getByRole('option');
  await kind.click();
  assert.equal(await options.count(), 33);
  await kind.fill('الإنتِـداب');
  assert.deepEqual(await options.allTextContents(), ['انتداب']);
  await kind.press('Enter');
  assert.equal(await kind.inputValue(), 'انتداب');
  await kind.click();
  await kind.fill('بحث بلا نتيجة');
  assert.equal(await options.count(), 0);
  await kind.press('Escape');
  assert.equal(await kind.inputValue(), 'انتداب');
  await kind.click();
  await kind.fill('نق');
  await get('kind-list').getByText('نقل', { exact: true }).click();
  assert.equal(await kind.inputValue(), 'نقل');
  await get('title').fill('مقرر نقل');
  await tab.locator('[type=submit]').click();
  const bytes = await download('first');
  console.log('Exported first workbook', bytes.length);
  await tab.reload();
  await previous(bytes);
  assert.equal(await get('rows').locator('tr').count(), 1);
  assert.match(await get('rows').innerText(), /00037/);
  assert.match(await get('rows').innerText(), /نقل/);
  assert.match(await get('rows').innerText(), /=2\+2/);
  console.log('Opened first workbook');

  // A single drop goes to the visible mode. Neither workspace should remount on a switch.
  const previousName = await get('base').innerText();
  const textPdf = await PDFDocument.create();
  textPdf.addPage([420, 210]).drawText('Selectable PDF');
  const fileBytes = Array.from(await textPdf.save());
  async function dropPdf() {
    await tab.evaluate((bytes) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(
        new File([Uint8Array.from(bytes)], 'sample.pdf', { type: 'application/pdf' }),
      );
      document.body.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
      );
    }, fileBytes);
  }
  await get('mode-text').click();
  await get('browse').waitFor();
  assert.equal(await get('attach').count(), 0);
  await dropPdf();
  await get('retry').waitFor();
  assert.equal(await get('editor').inputValue(), 'Selectable PDF');
  await get('editor').fill('نص تجريبي محرّر');
  await get('direction').selectOption('rtl');
  await get('mode-register').click();
  await get('attach').waitFor();
  assert.equal(await get('base').innerText(), previousName);
  assert.match(await get('rows').innerText(), /00037/);
  await dropPdf();
  await get('options').waitFor();
  await tab.keyboard.press('Escape');
  await get('mode-text').click();
  assert.equal(await get('editor').inputValue(), 'نص تجريبي محرّر');
  assert.equal(await get('direction').inputValue(), 'rtl');
  assert.equal(await get('viewer').locator('canvas').count(), 1);
  const keys = await tab.evaluate(() =>
    Array.from(document.querySelectorAll('[id]'), (node) => node.id),
  );
  assert.equal(keys.length, new Set(keys).size);
  await get('mode-register').click();
  assert.equal(await get('rows').locator('tr').count(), 1);
  console.log('Switch, single drop target, workbook, edits, and preview retained.');

  assert.ok(![...requested].some((path) => /\/decision-[\w-]+\.js$/.test(path)));
  await tab.route('**/api/detect', (route) => route.fulfill({ status: 503, body: '' }));
  const doc = await PDFDocument.create();
  for (let i = 0; i < 2; i++) doc.addPage([500, 710]).drawText('Scan ' + i);
  let scanned = 0;
  await tab.route('**/api/ocr', (route) => {
    const text = [
      'مقرر رقم 123 يتضمن ترقية وإعادة ترتيب المادة الأولى: ترقى السيدة ليلى بن عمر في رتبة مفتش ابتداء من 01 جانفي 2024. المادة الثانية: ينشر هذا المقرر. حرر بالجزائر في 23 مارس 2024',
      'مقرر رقم 124 يتضمن تعيين المادة الأولى: يعين السيد سمير حسن بصفة مدير. المادة الثانية: يسري مفعوله من تاريخ إمضائه. حرر في 24 مارس 2024',
    ][scanned++];
    return route.fulfill({
      contentType: 'application/x-ndjson',
      body: JSON.stringify({ text }) + '\n{"done":true}\n',
    });
  });
  await get('docs').setInputFiles({
    name: 'مقررات.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await doc.save()),
  });
  await get('matching').selectOption('exact');
  await get('begin').click();
  await get('status').filter({ hasText: 'المضافة' }).waitFor();
  assert.equal(scanned, 2);
  assert.ok([...requested].some((path) => /\/decision-[\w-]+\.js$/.test(path)));
  assert.equal(await get('rows').locator('tr').count(), 3);
  await snap('register-rows');
  await get('rows').locator('tr').nth(1).click();
  await get('preview').locator('canvas').waitFor();
  await snap('register-edit');
  assert.equal(await get('person').inputValue(), 'ليلى بن عمر');
  assert.match(await get('notes').innerText(), /ترقية، إعادة ترتيب/);
  assert.equal(await kind.inputValue(), 'ترقية');
  await kind.click();
  await kind.fill('ترتيب');
  await kind.press('ArrowDown');
  await kind.press('Enter');
  assert.equal(await kind.inputValue(), 'إعادة ترتيب');
  assert.equal(await get('effective').inputValue(), '2024-01-01');
  await get('number').fill('00123');
  await tab.locator('[type=submit]').click();
  const next = await download('next');
  console.log('Appended two pages', next.length);
  await tab.reload();
  await previous(next);
  assert.equal(await get('rows').locator('tr').count(), 3);
  assert.match(await get('rows').innerText(), /00037[\s\S]*00123[\s\S]*124/);
  assert.equal(await get('rows').locator('tr').nth(1).locator('td').nth(5).innerText(), 'إعادة ترتيب');
  await get('rows').locator('tr').last().click();
  assert.equal(await get('issue').inputValue(), '2024-03-24');
  assert.equal(await get('effective').inputValue(), '2024-03-24');
  await get('cancel').click();
  await tab.setViewportSize({ width: 390, height: 844 });
  await snap('register-mobile');
  await get('add').click();
  await kind.click();
  await snap('register-types-mobile');
  await get('kind-list').getByText('غير مصنف').click();
  assert.equal(await kind.inputValue(), 'غير مصنف');
  await get('cancel').click();
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log('Reopened all rows, no page errors.');
} finally {
  await browser?.close();
  close();
}
