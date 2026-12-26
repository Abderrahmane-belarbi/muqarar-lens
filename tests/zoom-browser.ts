import assert from 'node:assert/strict';
import { testServer, boundsOf } from './browserSupport.ts';
import { chromium } from 'playwright-core';

const { url, ready, close } = testServer(4386);
let browser;
try {
  await ready;
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    ignoreDefaultArgs: ['--hide-scrollbars'],
  });
  const page = await browser.newPage({
    deviceScaleFactor: Number(process.env.TEST_SCALE || 1),
    viewport: { width: 1536, height: 860 },
  });
  await page.goto(url + '/register');
  await page.locator('#headers th').nth(7).waitFor();
  // Windows scrollbars take space. Choose viewport widths where a horizontal
  // scrollbar takes away just enough height to flip a clientHeight-based fit.
  await page.addStyleTag({
    content: '#desk{flex:none;height:510px}#desk::-webkit-scrollbar{width:16px;height:16px}',
  });
  // Use the production UI, including its lazy-loaded canvas controller.
  await page.route('**/api/detect', (route) =>
    route.fulfill({
      json: {
        model: 'decisions-04',
        fields: [
          { obb: [0.85, 0.13, 0.1, 0.04, 0], confidence: 0.95 },
          null,
          null,
          null,
          { obb: [0.5, 0.75, 0.92, 0.06, 0], confidence: 0.95 },
        ],
      },
    }),
  );
  const data = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 1280;
    return c.toDataURL().split(',')[1];
  });
  await page
    .locator('#docs')
    .setInputFiles({ name: 'zoom.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') });
  await page.locator('#manual').check();
  await page.locator('#begin').click();
  await page.locator('#layer .box').first().waitFor();
  const results = await page.evaluate(async () => {
    const get = (id: string) => document.getElementById(id)!;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const desk = get('desk'),
      paper = get('paper');
    const source = paper.querySelector('canvas')!;
    get('region-work').classList.add('reading');
    get('live-dock').hidden = false;
    get('region-list').querySelector<HTMLButtonElement>('button:last-child')!.click();
    await document.fonts.ready;
    const samples = [];
    for (const clicks of [2, 3]) {
      get('fit').click();
      const scale = 1.35 ** clicks;
      desk.style.width =
        Math.round((((510 - 44 - 8) * source.width) / source.height) * scale + 16) + 'px';
      for (let n = 0; n < 4; n++) await frame();
      for (let n = 0; n < clicks; n++) get('larger').click();
      for (let n = 0; n < 5; n++) await frame();
      const states = new Set<string>();
      for (let n = 0; n < 24; n++) {
        await frame();
        states.add(
          [desk.clientWidth, desk.clientHeight, paper.clientWidth, desk.scrollTop, desk.scrollLeft].join(
            '/',
          ),
        );
      }
      const hasScrollbar = desk.clientHeight < desk.offsetHeight;
      desk.scrollTop = 110;
      for (let n = 0; n < 5; n++) await frame();
      samples.push({
        zoom: get('fit').textContent,
        states: [...states],
        hasScrollbar,
        scroll: desk.scrollTop,
      });
    }
    get('fit').click();
    for (let n = 0; n < 5; n++) await frame();
    return { samples, fit: paper.clientHeight + 44 <= desk.clientHeight + 1 && desk.scrollTop === 0 };
  });
  console.log(JSON.stringify(results));
  assert.deepEqual(
    results.samples.map((s) => s.zoom),
    ['182%', '246%'],
  );
  for (const sample of results.samples) {
    assert.equal(sample.states.length, 1, 'Zoom must settle at ' + sample.zoom);
    assert.equal(sample.scroll, 110, 'Panning must not snap back');
  }
  assert.ok(results.fit);

  // Real wheel input above a non-selected box must not jump to the selected field.
  const paper = page.locator('#paper');
  const initial = await boundsOf(paper);
  const x = Math.round(initial.x + initial.width * 0.85),
    y = Math.round(initial.y + initial.height * 0.13);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(
    (w) => document.getElementById('paper')!.clientWidth > w + 2,
    initial.width,
    { timeout: 3000 },
  );
  const zoomed = await boundsOf(paper);
  assert.ok(Math.abs(zoomed.x + ((x - initial.x) * zoomed.width) / initial.width - x) < 1);
  assert.ok(Math.abs(zoomed.y + ((y - initial.y) * zoomed.height) / initial.height - y) < 1);
  const box = page.locator('#layer .box[data-id="0"]');
  const oldBox = await boundsOf(box);
  await page.mouse.down();
  await page.mouse.move(x + 14, y + 7, { steps: 3 });
  await page.mouse.up();
  const moved = await boundsOf(box);
  assert.ok(Math.abs(moved.x - oldBox.x - 14) < 1 && Math.abs(moved.y - oldBox.y - 7) < 1);
  await page.locator('#undo').click();
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 100);
  await page.waitForFunction(
    () => document.querySelector<HTMLButtonElement>('#smaller')!.disabled,
    null,
    { timeout: 3000 },
  );
  assert.deepEqual(await boundsOf(paper), initial);

  const wheel = await page.evaluate(async () => {
    const get = (id: string) => document.getElementById(id)!;
    const desk = get('desk'),
      paper = get('paper');
    const rect = () => paper.getBoundingClientRect();
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const send = (node: Element, x: number, y: number, deltaY: number, opts: WheelEventInit = {}) =>
      node.dispatchEvent(
        new WheelEvent('wheel', {
          clientX: x,
          clientY: y,
          deltaY,
          bubbles: true,
          cancelable: true,
          ...opts,
        }),
      );
    let maxDrift = 0,
      maxTotal = 0;
    function check(x: number, y: number, delta: number) {
      const before = rect();
      if (send(get('layer'), x, y, delta)) throw Error('Wheel event not handled');
      const after = rect();
      const dx = after.left + ((x - before.left) * after.width) / before.width - x;
      const dy = after.top + ((y - before.top) * after.height) / before.height - y;
      maxDrift = Math.max(maxDrift, Math.abs(dx), Math.abs(dy));
      if (maxDrift > 1)
        throw Error(JSON.stringify({ before, after, x, y, delta, dx, dy, margin: paper.style.margin }));
    }
    for (const fraction of [0.03, 0.76, 0.97]) {
      const r = rect();
      const x = Math.round(r.left + fraction * r.width),
        y = Math.round(r.top + fraction * r.height);
      for (let n = 0; n < 11; n++) check(x, y, -100);
      if (get('fit').textContent !== '600%') throw Error('Zoom limit');
      const end = rect();
      maxTotal = Math.max(
        maxTotal,
        Math.abs(end.left + ((x - r.left) * end.width) / r.width - x),
        Math.abs(end.top + ((y - r.top) * end.height) / r.height - y),
      );
      for (let n = 0; n < 8; n++) await frame();
      if (end.left !== rect().left || end.top !== rect().top) throw Error('Zoom moved after wheel');
      for (let n = 0; n < 8; n++) check(x, y, 100);
      get('fit').click();
    }
    // Zoom out after panning all the way to the lower-right corner.
    for (let n = 0; n < 6; n++) get('larger').click();
    desk.scrollTo(desk.scrollWidth, desk.scrollHeight);
    const d = desk.getBoundingClientRect();
    check(Math.round(d.left + 50), Math.round(d.top + 50), 100);
    get('fit').click();
    const outside = send(get('region-controls'), 0, 0, -100);
    const modified = send(get('layer'), 0, 0, -100, { shiftKey: true });
    return {
      maxDrift,
      maxTotal,
      outside,
      modified,
      fit: document.querySelector<HTMLButtonElement>('#smaller')!.disabled,
    };
  });
  console.log(wheel);
  assert.ok(wheel.maxTotal < 1, 'Wheel steps accumulated drift');
  assert.ok(wheel.outside && wheel.modified && wheel.fit);
} finally {
  await browser?.close();
  close();
}
