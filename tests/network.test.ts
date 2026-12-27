import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { get as httpsGet } from 'node:https';
import { mkdir, mkdtemp, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { windowsIdentity } from '../server/windowsTls.ts';
import { networkServer } from '../server/network.ts';
import { accounts, clientAccess, loadNetworkFile, parseNetwork } from '../server/clients.ts';

const server = '192.168.10.1';
const client = '192.168.10.2';
const second = '192.168.10.3';
const legacy = { server, client, port: 4318 };

test('private clients only, single-client compatibility and duplicate checks', () => {
  const config = parseNetwork(legacy, [server]);
  assert.deepEqual(config.clients, [client]);
  assert.deepEqual(accounts(config), [{ ip: client, user: 'muqarar', enabled: true }]);
  for (const clients of [
    [],
    [server],
    [client, client],
    ['0.0.0.0'],
    ['192.168.10.0/24'],
    ['10.16.2012.181'],
    ['8.8.8.8'],
    [client, { ip: second, user: 'Muqarar' }],
  ]) {
    assert.throws(() => parseNetwork({ ...config, clients }, [server]));
    assert.throws(() => parseNetwork({ ...legacy, client: clients }, [server]));
  }
  assert.throws(() => parseNetwork({ ...legacy, clients: [second] }, [server]));
  assert.throws(() => parseNetwork(config, [server, client]));
  assert.throws(() => parseNetwork(config, []));
});

test('legacy client lists keep every address and disabled account without rewriting the file', async () => {
  await mkdir('.test-output', { recursive: true });
  const path = join(await mkdtemp(join('.test-output', 'legacy-')), 'network.local.json');
  const clients = [client, second, { ip: '192.168.10.4', user: 'staff', enabled: false }];
  const source = JSON.stringify({ ...legacy, client: clients });
  await writeFile(path, source);
  const { config, save } = loadNetworkFile(path, [server]);
  assert.deepEqual(config.clients, clients);
  assert.deepEqual(
    parseNetwork({ ...legacy, client: [client] }, [server]),
    parseNetwork(legacy, [server]),
  );
  const access = clientAccess(config, save);
  assert.ok(access.credentials(client));
  assert.ok(access.credentials(second));
  assert.equal(access.credentials('192.168.10.4'), undefined);
  assert.equal(await readFile(path, 'utf8'), source);
  access.update({ action: 'add', ip: '192.168.10.5', user: 'new' });
  const saved = JSON.parse(await readFile(path, 'utf8'));
  assert.equal('client' in saved, false);
  assert.deepEqual(saved.clients.slice(0, 3), clients);
});

test('client edits persist without passwords, rotate on reactivation and preserve manual edits', async () => {
  await mkdir('.test-output', { recursive: true });
  const path = join(await mkdtemp(join('.test-output', 'accounts-')), 'network.local.json');
  await writeFile(path, JSON.stringify(legacy));
  const { config, save } = loadNetworkFile(path, [server]);
  const access = clientAccess(config, save);
  const firstLogin = access.credentials(client);
  access.update({ action: 'add', ip: second, user: 'user2' });
  const original = access.credentials(second);
  assert.ok(original && original !== firstLogin);
  assert.throws(() => access.update({ action: 'add', ip: '192.168.10.4', user: 'user2' }));
  assert.throws(() => access.update({ action: 'add', ip: server, user: 'user3' }));
  access.update({ action: 'enable', ip: second, enabled: false });
  assert.equal(access.credentials(second), undefined);
  const saved = loadNetworkFile(path, [server]).config;
  assert.equal(accounts(saved)[1].enabled, false);
  assert.equal((await readFile(path, 'utf8')).includes('password'), false);
  access.update({ action: 'enable', ip: second, enabled: true });
  assert.ok(access.credentials(second) && access.credentials(second) !== original);
  assert.equal(access.credentials(client), firstLogin);
  await writeFile(path, JSON.stringify(legacy));
  assert.throws(() => access.update({ action: 'enable', ip: client, enabled: false }));
  assert.equal(access.credentials(client), firstLogin);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), legacy);
});

test('development HTTP keeps client IP, origin and password checks, Excel links and archives', async (t) => {
  const settings = { server: '127.0.0.2', clients: ['127.0.0.1', '127.0.0.4'], port: 4365 };
  const [primary, other] = settings.clients;
  await mkdir('.test-output', { recursive: true });
  process.env.NUQTA_PAGE_DIR = await mkdtemp(join('.test-output', 'lan-'));
  const archives = join(process.env.NUQTA_PAGE_DIR, 'moqararat');
  process.env.MUQARAR_REGISTER_DIR = archives;
  process.env.NUQTA_PORT = String(settings.port);
  const { app, mountAdmin } = await import('../server/index.ts');
  const { listener, url, adminKey, admin, access } = networkServer(
    app,
    { config: settings, save: () => {} },
    'http',
  );
  assert.equal(url, 'http://127.0.0.2:4365');
  mountAdmin(admin);
  const local = app.listen(settings.port, '127.0.0.1');
  t.after(() => {
    listener.close();
    local.close();
  });
  await once(local, 'listening');
  listener.listen(settings.port, settings.server);
  await once(listener, 'listening');
  const authorization = access.credentials(primary)!;
  const secondAuth = access.credentials(other)!;
  const get = (
    path: string,
    headers: Record<string, string> = {},
    localAddress = primary,
    body?: Buffer,
  ) =>
    new Promise<{ status: number; bytes: Buffer; disposition?: string }>((resolve, reject) => {
      const req = request(
        url + path,
        {
          localAddress,
          agent: false,
          method: body ? 'POST' : 'GET',
          headers: { authorization, ...headers },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () =>
            resolve({
              status: res.statusCode!,
              bytes: Buffer.concat(chunks),
              disposition: res.headers['content-disposition'],
            }),
          );
        },
      );
      req.on('error', reject);
      req.end(body);
    });
  assert.equal((await get('/register')).status, 200);
  assert.equal((await get('/api/status', { authorization: '' })).status, 401);
  assert.equal((await get('/', { authorization: 'Basic invalid' })).status, 401);
  assert.equal((await get('/', { 'X-Forwarded-For': primary }, '127.0.0.3')).status, 403);
  assert.equal((await get('/', { authorization: secondAuth }, other)).status, 200);
  assert.equal((await get('/', { authorization: secondAuth })).status, 401);
  assert.equal((await get('/', {}, other)).status, 401);
  assert.equal(
    (await get('/admin/clients', { 'X-Muqarar-Admin': adminKey }, primary, Buffer.from('{}'))).status,
    404,
  );
  assert.equal((await get('/', { Host: '127.0.0.2:9999' })).status, 403);
  assert.equal((await get('/api/status', { Origin: 'https://example.org' })).status, 403);
  assert.equal((await get('/api/status', { Origin: 'https://127.0.0.2:4365' })).status, 403);
  assert.equal((await get('/admin', { 'X-Forwarded-Proto': 'https' })).status, 404);
  assert.equal((await get('/network.local.json')).status, 404);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2eaIAAAAASUVORK5CYII=',
    'base64',
  );
  const upload = {
    Origin: url,
    'X-Nuqta': '1',
    'X-Forwarded-Proto': 'https',
    'X-Forwarded-Host': 'example.org',
  };
  const result = await get('/api/pages', { ...upload, 'Content-Type': 'image/png' }, primary, png);
  assert.equal(result.status, 200);
  const id = JSON.parse(result.bytes.toString()).id;
  const path = '/api/pages/' + id;
  assert.equal((await get(path, { authorization: '' })).status, 401);
  assert.equal((await get('/api/pages/invalid')).status, 404);
  assert.deepEqual((await get(path)).bytes, png);
  const origin = 'http://127.0.0.1:' + settings.port;
  assert.equal((await fetch(origin + '/admin')).status, 200);
  assert.equal((await get('/admin')).status, 404);
  assert.equal((await fetch(origin + path, { headers: { 'X-Forwarded-Proto': 'https' } })).status, 404);
  assert.equal((await fetch(origin + '/api/status')).status, 200);
  assert.equal((await fetch(origin + '/api/status', { headers: { Origin: url } })).status, 403);
  const rows = [['0001', '', '', 'مقرر ترسيم', 'ترسيم', '', '', '', '1.05', id]];
  const localExport = await fetch(origin + '/api/excel/write', {
    method: 'POST',
    headers: { Origin: origin, 'X-Nuqta': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(rows),
  });
  assert.equal(localExport.status, 200);
  assert.equal(localExport.headers.get('content-disposition'), null);
  await localExport.arrayBuffer();
  await assert.rejects(readdir(archives), { code: 'ENOENT' });
  const output = await get(
    '/api/excel/write',
    { ...upload, 'Content-Type': 'application/json' },
    primary,
    Buffer.from(JSON.stringify(rows)),
  );
  assert.equal(output.status, 200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Uint8Array.from(output.bytes).buffer);
  for (const cell of ['A2', 'J2']) assert.equal(book.worksheets[0].getCell(cell).hyperlink, url + path);
  const input = await get(
    '/api/excel/read',
    { ...upload, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    primary,
    output.bytes,
  );
  assert.deepEqual(JSON.parse(input.bytes.toString()), rows);
  assert.equal((await readdir(archives)).length, 1);
  const exportFor = (ip: string, auth: string, number: string) =>
    get(
      '/api/excel/write',
      { ...upload, authorization: auth, 'Content-Type': 'application/json' },
      ip,
      Buffer.from(JSON.stringify([rows[0].with(0, number)])),
    );
  const both = await Promise.all([
    exportFor(primary, authorization, '0002'),
    exportFor(other, secondAuth, '0003'),
  ]);
  for (const [i, result] of both.entries()) {
    assert.equal(result.status, 200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Uint8Array.from(result.bytes).buffer);
    assert.equal(workbook.worksheets[0].getCell('A2').text, ['0002', '0003'][i]);
  }
  const files = await readdir(archives);
  assert.equal(files.length, 3);
  for (const result of [output, ...both]) {
    const encoded = result.disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    assert.ok(encoded);
    const name = decodeURIComponent(encoded);
    assert.ok(files.includes(name));
    assert.deepEqual(await readFile(join(archives, name)), result.bytes);
  }
  assert.equal((await get('/outputs/moqararat/' + encodeURIComponent(files[0]))).status, 404);

  // Simulate an unavailable archive without changing file permissions on the machine.
  await rename(archives, archives + '-saved');
  await writeFile(archives, 'blocked');
  const blocked = await exportFor(primary, authorization, '0004');
  assert.equal(blocked.status, 500);
  assert.match(JSON.parse(blocked.bytes.toString()).error, /outputs\/moqararat/);
  assert.equal(await readFile(archives, 'utf8'), 'blocked');
  const toggle = (key: string) =>
    fetch(origin + '/admin/clients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Muqarar-Admin': key },
      body: JSON.stringify({ action: 'enable', ip: other, enabled: false }),
    });
  assert.equal((await toggle('wrong')).status, 403);
  assert.equal((await toggle(adminKey)).status, 200);
  assert.equal((await get(path, { authorization: secondAuth }, other)).status, 403);
  assert.equal((await get(path)).status, 200);
});

test(
  'the optional HTTPS listener still validates its certificate and authenticates clients',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const config = { server: '127.0.0.2', clients: ['127.0.0.1'], port: 4369 };
    const identity = windowsIdentity(config.server, '');
    const { app } = await import('../server/index.ts');
    const { listener, url, access } = networkServer(app, { config, save: () => {} }, identity);
    assert.equal(url, 'https://127.0.0.2:4369');
    listener.listen(config.port, config.server);
    t.after(() => {
      listener.close();
    });
    await once(listener, 'listening');
    const check = (authorization: string) =>
      new Promise<number>((resolve, reject) => {
        httpsGet(
          url + '/api/status',
          {
            localAddress: config.clients[0],
            ca: identity.cert.toString(),
            agent: false,
            headers: { authorization, Origin: url },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode!);
          },
        ).on('error', reject);
      });
    assert.equal(await check(''), 401);
    assert.equal(await check(access.credentials(config.clients[0])!), 200);
  },
);
