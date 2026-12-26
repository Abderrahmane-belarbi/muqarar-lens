import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

test('older images remain readable while new archives always write inside v1.2', async (t) => {
  const output = resolve('.test-output');
  await mkdir(output, { recursive: true });
  const folder = await mkdtemp(join(output, 'archives-'));
  const previous = join(folder, 'previous');
  const current = join(folder, 'current');
  await mkdir(previous);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2eaIAAAAASUVORK5CYII=',
    'base64',
  );
  const id = createHash('sha256').update(png).digest('hex');
  const file = id + '.png';
  await writeFile(join(previous, file), png);
  const env = { MUQARAR_PREVIOUS_PAGES: previous, NUQTA_PAGE_DIR: current };
  for (const [name, value] of Object.entries(env)) {
    const saved = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (saved === undefined) delete process.env[name];
      else process.env[name] = saved;
    });
  }
  const { archivePage, existingPagePath } = await import('../server/archive.ts');
  assert.equal(existingPagePath(id), join(previous, file));
  assert.throws(() => existingPagePath('../' + file));
  assert.equal(await archivePage(png), id);
  assert.equal(existingPagePath(id), join(current, file));
  assert.deepEqual(await readFile(join(previous, file)), png);
});
