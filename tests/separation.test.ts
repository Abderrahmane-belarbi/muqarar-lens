import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { testServer } from './browserSupport.ts';
import { mkdir, mkdtemp, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const output = resolve('.test-output');
async function run(t: TestContext, port: number, root: string) {
  const service = testServer(port, { NUQTA_LABEL_DIR: root });
  t.after(service.close);
  await service.ready;
  return (path: string, method = 'GET', headers = { 'X-Nuqta': '1' }) =>
    fetch(service.url + path, { method, headers });
}

test('OCR does not serve training or label data', async (t) => {
  await mkdir(output, { recursive: true });
  const temp = await mkdtemp(join(output, 'separate-'));
  const ocr = await run(t, 4361, temp);
  assert.equal((await (await ocr('/api/status')).json()).mode, 'extraction');
  assert.doesNotMatch(await (await ocr('/')).text(), /href="\/label/);
  for (const url of [
    '/label',
    '/label.js',
    '/label.css',
    '/dashboard.js',
    '/api/labels/list',
    '/api/training/status',
  ])
    assert.equal((await ocr(url)).status, 404);
  for (const url of ['/api/training/start', '/api/labels/export'])
    assert.equal((await ocr(url, 'POST')).status, 404);
  assert.deepEqual(await readdir(temp), []);
});
