import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { archiveRegister } from '../server/registerArchive.ts';

test('server time, simultaneous exports and existing files never overwrite each other', async () => {
  await mkdir('.test-output', { recursive: true });
  const folder = join(await mkdtemp(join('.test-output', 'excel-')), 'moqararat');
  const now = new Date(2026, 11, 27, 12, 23, 50);
  const first = await archiveRegister(Buffer.from('original'), now, folder);
  assert.equal(first, 'سجل المقررات 27-12-2026 12-23-50.xlsx');
  const exports = ['A', 'B', 'C'];
  const names = await Promise.all(
    exports.map((text) => archiveRegister(Buffer.from(text), now, folder)),
  );
  assert.deepEqual(
    [...names].sort(),
    [2, 3, 4].map((n) => 'سجل المقررات 27-12-2026 12-23-50 (' + n + ').xlsx'),
  );
  for (const [i, name] of names.entries()) {
    assert.equal(await readFile(join(folder, name), 'utf8'), exports[i]);
  }
  assert.equal(await readFile(join(folder, first), 'utf8'), 'original');
  assert.equal(
    await archiveRegister(Buffer.from('next'), new Date(2027, 1, 3, 4, 5, 6), folder),
    'سجل المقررات 03-02-2027 04-05-06.xlsx',
  );
  assert.equal((await readdir(folder)).length, 5);
});
