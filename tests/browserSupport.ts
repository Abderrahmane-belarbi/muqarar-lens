import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Page, Locator } from 'playwright-core';
import assert from 'node:assert/strict';

export function testServer(port: number, env: NodeJS.ProcessEnv = {}) {
  const server = spawn(process.execPath, ['server/index.ts'], {
    env: { ...process.env, NUQTA_PAGE_DIR: '.test-output/pages', ...env, NUQTA_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    windowsHide: true,
  });
  return {
    url: 'http://127.0.0.1:' + port,
    ready: once(server.stdout!, 'data', { signal: AbortSignal.timeout(15000) }),
    // The IPC disconnect lets the server shut down its own model processes.
    close() {
      if (server.connected) server.disconnect();
    },
  };
}

export function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error.message);
  });
  return errors;
}

export async function boundsOf(locator: Locator) {
  const box = await locator.boundingBox();
  assert.ok(box, 'Expected a visible element: ' + locator);
  return box;
}
