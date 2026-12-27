import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkQueue } from '../server/queue.ts';

test('concurrent clients are served in order, skip cancellations and recover from errors', async () => {
  const queue = new WorkQueue();
  const gate = Promise.withResolvers<void>();
  const signal = new AbortController().signal;
  const stopped = new AbortController();
  const events: string[] = [];
  const first = queue.run(signal, async () => {
    events.push('first');
    await gate.promise;
    events.push('done');
    return 'a';
  });
  const cancelled = queue.run(stopped.signal, async () => assert.fail('cancelled job ran'));
  const second = queue.run(
    signal,
    async () => {
      events.push('second');
      throw Error('failed job');
    },
    () => events.push('waiting'),
  );
  const last = queue.run(signal, async () => {
    events.push('last');
    return 'b';
  });
  stopped.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.deepEqual(events, ['first', 'waiting']);
  gate.resolve();
  assert.equal(await first, 'a');
  await assert.rejects(second, /failed job/);
  assert.equal(await last, 'b');
  assert.deepEqual(events, ['first', 'waiting', 'done', 'second', 'last']);
});
