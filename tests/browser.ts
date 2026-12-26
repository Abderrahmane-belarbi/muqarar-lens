import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { testServer, pageErrors } from './browserSupport.ts';
import { chromium } from 'playwright-core';
import { PDFDocument } from 'pdf-lib';

declare global {
  interface Window {
    copied?: string;
  }
}
const real = process.argv.includes('--real');
const output = '.test-output/';
await mkdir(output, { recursive: true });
const { url, ready, close } = testServer(4349);
let browser;
try {
  await ready;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const tab = await context.newPage();
  const errors = pageErrors(tab);
  tab.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type())) console.log(msg.text());
  });
  const get = (selector: string) => tab.locator('#' + selector);
  const upload = (name: string, buffer: Uint8Array, mimeType = 'application/pdf') =>
    get('file').setInputFiles({ name, buffer: Buffer.from(buffer), mimeType });
  const screenshot = async (name: string) => {
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: output + name + '.png', fullPage: true });
  };
  const complete = async () => {
    await get('retry').waitFor({ timeout: real ? 180_000 : 12_000 });
    const status = await get('message').innerText();
    assert.match(status, /اكتملت القراءة/);
  };
  const requests = new Set<string>();
  tab.on('request', (req) => requests.add(new URL(req.url()).pathname));
  await tab.goto(url + '/reader');
  await get('sample').waitFor();
  await tab.evaluate(() => localStorage.setItem('mode', 'decisions'));
  await tab.goto(url + '/?mode=trim');
  await get('sample').waitFor();
  assert.equal(
    await tab.locator('.modes, #trim, #decisions, #save-crop, #original, #mode-info').count(),
    0,
  );
  assert.equal(await get('sample').isVisible(), true);
  assert.equal(await get('mode-text').getAttribute('aria-pressed'), 'true');
  assert.equal(await get('mode-register').isVisible(), true);
  await get('help').click();
  assert.match(await get('instructions').innerText(), /النص الكامل/);
  await tab.keyboard.press('Escape');
  for (const path of [
    '/engine.js',
    '/server/engine.ts',
    '/python/detect_fields.py',
    '/ocr-runtime/decisions-04.pt',
    '/.runtime/uv.exe',
    '/package.json',
  ])
    assert.equal((await tab.request.get(url + path)).status(), 404);
  assert.equal((await tab.request.post(url + '/api/ocr')).status(), 415);
  await screenshot('desktop');
  await tab.setViewportSize({ width: 390, height: 844 });
  await screenshot('mobile');
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await tab.setViewportSize({ width: 320, height: 760 });
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await tab.setViewportSize({ width: 1280, height: 768 });
  await get('settings').click();
  assert.ok(await tab.locator('[name=native]').isVisible());
  await tab.locator('[value=fast]').check();
  await tab.locator('[value=save]').click();
  await get('theme').click();
  await screenshot('dark');
  await get('theme').click();
  await upload('bad.pdf', Buffer.from('bad'));
  await get('toast').filter({ hasText: 'تعذّر فتح' }).waitFor({ timeout: 10_000 });
  const pdf = await PDFDocument.create();
  for (const text of ['First page, 2026.', 'A second page.']) {
    pdf.addPage([504, 220]).drawText(text, { x: 36, y: 110, size: 28 });
  }
  await upload('pages.pdf', await pdf.save());
  await complete();
  assert.equal(await get('editor').inputValue(), 'First page, 2026.\n\nA second page.');
  await get('prev').click();
  await get('pages').filter({ hasText: 'صفحة 1 من 2' }).waitFor();
  await get('viewer').click();
  await tab.keyboard.press('Escape');
  await get('editor').fill('اختبار\nSecond line');
  await get('direction').selectOption('rtl');
  assert.equal(await get('editor').getAttribute('dir'), 'rtl');
  const waitDownload = tab.waitForEvent('download');
  await get('text-download').click();
  const download = await waitDownload;
  assert.equal(download.suggestedFilename(), 'pages.txt');
  assert.equal(await readFile(await download.path(), 'utf8'), 'اختبار\nSecond line');
  // Intercept writes in this test to preserve the user's system clipboard.
  await tab.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (v: string) => (window.copied = v) },
    }),
  );
  await get('copy').click();
  assert.equal(await tab.evaluate(() => window.copied), 'اختبار\nSecond line');
  tab.once('dialog', (d) => d.accept());
  await get('clear').click();
  await get('direction').selectOption('auto');

  const png = Buffer.from(
    await tab.evaluate(async () => {
      await document.fonts.load('500 34px Noto', 'نص');
      const canvas = document.createElement('canvas');
      canvas.width = 470;
      canvas.height = 105;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 470, 105);
      ctx.font = '500 34px Noto';
      ctx.fillStyle = 'black';
      ctx.textAlign = 'center';
      ctx.fillText('مرحبا بكم في عالم القراءة', 235, 63);
      return canvas.toDataURL().split(',')[1];
    }),
    'base64',
  );
  if (!real) {
    await tab.route('**/api/ocr', async (route) => {
      assert.equal(route.request().headers()['content-type'], 'image/png');
      assert.equal(route.request().headers()['x-nuqta-field'], undefined);
      await route.fulfill({
        contentType: 'application/x-ndjson',
        body: '{"state":"loading"}\n{"text":"مرحبا بكم"}\n{"done":true}\n',
      });
    });
  }
  await upload('line.png', png, 'image/png');
  await complete();
  console.log('Image:', await get('message').innerText(), await get('editor').inputValue());
  const actual = await get('editor').inputValue();
  await get('clear').click();
  const scan = await PDFDocument.create();
  const picture = await scan.embedPng(png);
  scan.addPage([470, 105]).drawImage(picture, { x: 0, y: 0, width: 470, height: 105 });
  await upload('scanned.pdf', await scan.save());
  await complete();
  console.log('Scanned PDF:', await get('message').innerText(), await get('editor').inputValue());
  const fromScan = await get('editor').inputValue();
  assert.equal(
    await tab.locator('#viewer canvas').evaluate((canvas: HTMLCanvasElement) => canvas.width),
    470,
  );
  await screenshot(real ? 'result' : 'mock-result');
  const expected = real ? 'مرحبا بكم في عالم القراءة' : 'مرحبا بكم';
  for (const value of [actual, fromScan]) {
    assert.equal(value.replace(/\p{M}/gu, '').trim(), expected);
  }
  await get('clear').click();
  await tab.route('**/api/ocr', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.abort().catch(() => {});
  });
  await get('sample').click();
  await get('text-stop').click();
  await get('message').filter({ hasText: 'توقّفت القراءة' }).waitFor();
  await get('clear').click();
  for (const path of ['/api/detect', '/decision.js', '/detection.js', '/records.js']) {
    assert.ok(!requests.has(path), 'Unexpected dependency on the OCR page: ' + path);
  }
  assert.equal(await get('sample').isVisible(), true);
  assert.ok(![...requests].some((path) => path.startsWith('/assets/Register-')));
  await get('mode-register').click();
  await get('choose').waitFor();
  await tab.reload();
  await get('choose').waitFor();
  await get('mode-text').click();
  await get('browse').waitFor();
  await tab.reload();
  await get('browse').waitFor();
  assert.equal(await get('mode-text').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
  console.log('Browser tests passed.');
} finally {
  await browser?.close();
  close();
}
