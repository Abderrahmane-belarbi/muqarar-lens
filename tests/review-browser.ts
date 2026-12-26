import assert from 'node:assert/strict';
import { testServer, pageErrors, boundsOf } from './browserSupport.ts';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { PDFDocument } from 'pdf-lib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const folder = '.test-output/';
const { url, ready, close } = testServer(4382);
let browser;
try {
  await ready;
  await mkdir(folder, { recursive: true });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 825 } });
  page.setDefaultTimeout(30000);
  const g = (id: string) => page.locator('#' + id);
  const snap = async (name: string) => page.screenshot({ path: folder + name + '.png' });
  const errors = pageErrors(page);
  page.on('dialog', (d) => d.accept());
  let detections = 0,
    scans = 0,
    corrections = 0,
    blank = false;
  const { promise: gate, resolve: continueReading } = Promise.withResolvers<void>();
  const view = [
    [0.84, 0.185, 0.13, 0.044, -0.16],
    [0.18, 0.845, 0.19, 0.046, -0.12],
    [0.49, 0.19, 0.49, 0.06, 0.01],
    [0.5, 0.63, 0.8, 0.086, 0],
    [0.5, 0.73, 0.8, 0.07, 0],
  ];
  await page.route('**/api/detect', (route) => {
    detections++;
    if (blank) return route.fulfill({ status: 503, body: '' });
    return route.fulfill({
      json: { model: 'decisions-04', fields: view.map((obb) => ({ obb, confidence: 0.9 })) },
    });
  });
  const stamps: Buffer[] = [];
  let waitingCrop: Buffer | undefined;
  await page.route('**/api/ocr', async (route) => {
    const req = route.request(),
      field = req.headers()['x-nuqta-field'];
    assert.ok(field);
    const data = req.postDataBuffer();
    assert.ok(data);
    if (!waitingCrop) {
      assert.equal(field, 'number');
      waitingCrop = data;
      return route.fulfill({
        contentType: 'application/x-ndjson',
        body: JSON.stringify({ error: 'Nuqta is reading another page. Retry in a moment.' }) + '\n',
      });
    }
    if (!scans) assert.deepEqual(req.postDataBuffer(), waitingCrop);
    if (field === 'number') stamps.push(data);
    scans++;
    if (scans === 2) await gate;
    const text = {
      number: '0012',
      issue: '17 AVR 2024',
      title: 'مقرر تعيين',
      article: 'المادة الأولى: يعين السيد أحمد سعيد بصفة مدير.',
    }[field];
    await new Promise((resolve) => setTimeout(resolve, 65));
    await route.fulfill({
      contentType: 'application/x-ndjson',
      body: JSON.stringify({ text }) + '\n{"done":true}\n',
    });
  });
  await page.route('**/api/corrections', (route) => {
    const fields = JSON.parse(route.request().headers()['x-nuqta-rectangles']);
    assert.equal(fields.length, 5);
    assert.equal(fields[0].length, 8);
    corrections++;
    return route.fulfill({ status: 204 });
  });
  await page.goto(url + '/register');
  const [file, gray, other, rotated] = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1280;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 900, 1280);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#202938';
    ctx.font = 'bold 28px Arial';
    ctx.fillText('وثيقة تجريبية للمراجعة', 450, 114);
    ctx.font = '24px Arial';
    ctx.fillText('مقرر يتضمن التعيين في المنصب', 440, 245);
    ctx.fillText('المادة الأولى', 450, 822);
    ctx.fillText('المواد الأخرى', 450, 935);
    ctx.fillStyle = '#c9cdd5';
    for (let i = 0; i < 13; i++) ctx.fillRect(120 + (i % 3) * 34, 310 + 33 * i, 665 - (i % 3) * 34, 9);
    ctx.fillStyle = '#002f75';
    for (const [x, y, angle, text] of [
      [756, 237, -0.16, '0012'],
      [162, 1082, -0.12, '17 AVR 2024'],
    ] as const) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillText(text, 0, 6);
      ctx.restore();
    }
    const encode = () => canvas.toDataURL().split(',')[1];
    const original = encode();
    const img = ctx.getImageData(0, 0, 900, 1280);
    for (let i = 0; i < img.data.length; i += 4)
      img.data[i] =
        img.data[i + 1] =
        img.data[i + 2] =
          Math.round(0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]);
    ctx.putImageData(img, 0, 0);
    const gray = encode();
    const turn = document.createElement('canvas');
    turn.width = canvas.height;
    turn.height = canvas.width;
    const copy = turn.getContext('2d')!;
    copy.translate(turn.width, 0);
    copy.rotate(Math.PI / 2);
    copy.drawImage(canvas, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(110, 98, 650, 82);
    return [original, gray, encode(), turn.toDataURL().split(',')[1]];
  });
  const picture = (name: string, data: string) => ({
    name: name + '.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data, 'base64'),
  });
  const a = picture('A', file),
    b = picture('B', other);
  const finish = async () =>
    page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('#choose')!.disabled);
  const waitForPage = async (i: number) =>
    page.waitForFunction(
      (i) =>
        document.querySelector<HTMLSelectElement>('#go-page')!.selectedIndex === i &&
        !document.querySelector<HTMLSelectElement>('#go-page')!.disabled &&
        !!document.querySelector('#paper canvas'),
      i,
    );
  const upload = async (files: ReturnType<typeof picture> | ReturnType<typeof picture>[]) => {
    await g('docs').setInputFiles(files);
    await g('options').waitFor();
  };
  await upload([a, b]);
  await g('manual').check();
  await g('save-corrections').check();
  await snap('review-mode');
  await g('begin').click();
  await waitForPage(0);
  assert.equal(scans, 0);
  await snap('review-boxes');
  assert.equal(await page.locator('#layer .box').count(), 5);
  assert.ok(+(await g('angle').inputValue()) < -8);
  await g('larger').click();
  const box = page.locator('#layer .selected');
  const bounds = await boundsOf(box);
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 8, bounds.y + bounds.height / 2 + 3, { steps: 3 });
  await page.mouse.up();
  await g('ccw').click();
  const angle = await g('angle').inputValue();
  await g('delete-region').click();
  assert.equal(await page.locator('#layer .box').count(), 4);
  await g('undo').click();
  await g('go-next').click();
  await waitForPage(1);
  assert.equal(scans, 0);
  await g('go-prev').click();
  await waitForPage(0);
  assert.equal(await g('angle').inputValue(), angle);
  await page.evaluate(() => {
    const stage = document.getElementById('live-stage')!;
    new MutationObserver(() => {
      if (stage.textContent.includes('بانتظار')) stage.dataset.waited = 'yes';
    }).observe(stage, { childList: true });
  });
  await g('approve').click();
  await waitForPage(1);
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>('#reading-number')!.value === '0012',
  );
  assert.equal(await g('live-stage').getAttribute('data-waited'), 'yes');
  assert.equal(await g('reading-title').inputValue(), '');
  assert.equal(await g('reading-person').inputValue(), '');
  assert.equal(await page.locator('#live-crops canvas').count(), 5);
  assert.equal(await page.locator('#live-sheet canvas').count(), 1);
  const before = await g('page-clock').innerText();
  await page.waitForFunction((t) => document.getElementById('page-clock')!.textContent !== t, before);
  await snap('live-during-review');
  await g('live-sheet').click();
  await g('loupe').waitFor();
  await g('loupe-close').click();
  continueReading();
  await g('read-progress').filter({ hasText: 'تمت القراءة 1' }).waitFor();
  assert.equal(scans, 5);
  await g('go-prev').click();
  await waitForPage(0);
  await g('straight').click();
  await g('approve').click();
  await waitForPage(1);
  await g('approve').click();
  await g('done-review').click();
  await finish();
  assert.equal(scans, 15);
  assert.equal(detections, 2);
  assert.match(await g('reading-article').inputValue(), /^يعين السيد/);
  assert.equal(await g('reading-person').inputValue(), 'أحمد سعيد');
  assert.equal(await page.locator('.row-time').count(), 2);
  assert.notEqual(await g('batch-clock').innerText(), '00:00.0');
  await g('monitor').scrollIntoViewIfNeeded();
  await snap('live-result');
  assert.notDeepEqual(stamps[0], stamps[1]);
  assert.equal(corrections, 1);
  assert.equal(await page.locator('#rows tr').count(), 2);
  console.log('Edited, re-approved and exported only the corrected page. No OCR before approval.');
  const download = page.waitForEvent('download');
  await g('download').click();
  await (await download).saveAs(folder + 'fingerprints.xlsx');
  const jszip = createRequire(new URL('../server/workbook.ts', import.meta.url))('jszip');
  const zip = await jszip.loadAsync(await readFile(folder + 'fingerprints.xlsx'));
  const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
  const rel = await zip.file('xl/worksheets/_rels/sheet1.xml.rels').async('string');
  for (const c of ['A2', 'J2', 'A3', 'J3']) assert.ok(xml.includes('hyperlink ref="' + c + '"'));
  const hrefs = [...rel.matchAll(/Target="(file:[^"]+\.png)"/g)].map((m) => m[1]);
  // ExcelJS creates one relationship per hyperlink. A and J must open the same image.
  assert.equal(hrefs.length, 4);
  assert.equal(hrefs[0], hrefs[1]);
  assert.equal(hrefs[2], hrefs[3]);
  assert.notEqual(hrefs[0], hrefs[2]);
  for (const href of hrefs) assert.equal((await readFile(fileURLToPath(href))).readUInt32BE(16), 900);
  assert.match(xml, /min="8" max="8"[^>]*hidden="1"/);
  await page.reload();
  await g('book').setInputFiles(folder + 'fingerprints.xlsx');
  await g('status').filter({ hasText: 'إدراج' }).waitFor();
  assert.equal(await page.locator('.row-time').count(), 2);
  await page.locator('#rows tr button').first().click();
  await page.locator('#preview canvas').waitFor();
  assert.equal(await page.locator('#preview canvas').evaluate((c: HTMLCanvasElement) => c.width), 900);
  assert.match(await g('article').inputValue(), /^يعين السيد/);
  await g('cancel').click();
  console.log('Live inputs, timers, PNG files, Excel links and imported previews verified.');
  await upload([picture('renamed', file), b]);
  await g('begin').click();
  await finish();
  assert.match(await g('status').innerText(), /متخطّاة 2/);
  assert.equal(scans, 15);
  assert.equal(detections, 2);
  await upload([a, b]);
  await g('manual').check();
  await g('begin').click();
  await g('done-review').click();
  await finish();
  assert.match(await g('status').innerText(), /متخطّاة 2/);
  assert.equal(detections, 2);
  for (const [name, data] of [
    ['gray', gray],
    ['turn', rotated],
  ]) {
    await upload(picture(name, data));
    await g('automatic').check();
    await g('begin').click();
    await g('similar').waitFor();
    await g('same').click();
    await finish();
  }
  assert.equal(scans, 15);
  await upload(picture('gray', gray));
  await g('begin').click();
  await g('different').click();
  await finish();
  assert.equal(scans, 20);
  console.log('Exact skip after XLSX reload, visual warning and both decisions verified.');
  const pdf = await PDFDocument.create();
  for (const t of ['A', 'B', 'A']) pdf.addPage([500, 710]).drawText('Page ' + t);
  const input = {
    name: 'batch.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  };
  await upload(input);
  await g('matching').selectOption('exact');
  await g('begin').click();
  await finish();
  assert.match(await g('status').innerText(), /متخطّاة 1/);
  assert.equal(scans, 30);
  await upload(input);
  await g('begin').click();
  await finish();
  assert.match(await g('status').innerText(), /متخطّاة 3/);
  assert.equal(scans, 30);
  console.log('Page-level PDF duplicates skipped, including identical pages within one document.');
  blank = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await upload(a);
  await g('matching').selectOption('off');
  await g('manual').check();
  await g('begin').click();
  await waitForPage(0);
  const sheet = await boundsOf(g('layer'));
  assert.ok(sheet.width > 90 && sheet.height > 140 && sheet.x >= 0 && sheet.x + sheet.width <= 390);
  assert.ok(await page.locator('#regions').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  await page.mouse.move(sheet.x + 30, sheet.y + 40);
  await page.mouse.down();
  await page.mouse.move(sheet.x + 90, sheet.y + 63, { steps: 4 });
  await page.mouse.up();
  assert.equal(await page.locator('#layer .box').count(), 1);
  await snap('review-mobile');
  await g('approve').click();
  await g('done-review').click();
  await finish();
  assert.equal(scans, 31);
  assert.deepEqual(errors, []);
  console.log('Manual drawing on missing detection, disabled deduplication and mobile verified.');
} catch (e) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) {
    await page.screenshot({ path: folder + 'review-failure.png' });
    console.log(
      await page.locator('#status').textContent(),
      await page.locator('#region-alert').textContent(),
    );
  }
  throw e;
} finally {
  await browser?.close();
  close();
}
