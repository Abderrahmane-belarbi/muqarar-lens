import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { isIPv4 } from 'node:net';
import { join } from 'node:path';
import { z } from 'zod';

const privateIp = z
  .string()
  .refine(
    (ip) => isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip),
    'Use a single private IPv4 address.',
  );
const username = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/);
const namedClient = z
  .object({ ip: privateIp, user: username, enabled: z.boolean().default(true) })
  .strict();
const settings = z
  .object({
    server: privateIp,
    port: z.number().int().min(1).max(65535),
    clients: z.array(z.union([privateIp, namedClient])).min(1),
  })
  .strict();

export type Network = z.infer<typeof settings>;
export type Client = z.infer<typeof namedClient>;
export function accounts(config: Network): Client[] {
  return config.clients.map((item, index) =>
    typeof item === 'string'
      ? { ip: item, user: index === 0 ? 'muqarar' : 'muqarar-' + (index + 1), enabled: true }
      : item,
  );
}

export function parseNetwork(input: unknown, addresses: string[]) {
  // Older network files may use "client" for one IP or for the entire list.
  if (input && typeof input === 'object' && 'client' in input && !('clients' in input)) {
    const { client, ...rest } = input;
    input = { ...rest, clients: typeof client === 'string' ? [client] : client };
  }
  const config = settings.parse(input);
  if (!addresses.includes(config.server))
    throw Error(
      'This computer does not have the server address ' + config.server + '. Check network.local.json.',
    );
  const ips = new Set(addresses);
  const users = new Set<string>();
  for (const { ip, user } of accounts(config)) {
    if (ips.has(ip) || users.has(user.toLowerCase()))
      throw Error('Each client needs a distinct remote address and username.');
    ips.add(ip);
    users.add(user.toLowerCase());
  }
  return config;
}

export function readNetwork(root: string) {
  const path = join(root, 'network.local.json');
  const local = Object.values(networkInterfaces()).flatMap(
    (group) => group?.map((n) => n.address) ?? [],
  );
  return loadNetworkFile(path, local);
}

// A local edit from the admin page must never overwrite a newer manual edit.
export function loadNetworkFile(path: string, local: string[]) {
  let source = readFileSync(path, 'utf8');
  const config = parseNetwork(JSON.parse(source.replace(/^\uFEFF/, '')), local);
  return {
    config,
    save(next: Network) {
      parseNetwork(next, local);
      if (readFileSync(path, 'utf8') !== source) throw Error('Configuration changed');
      const json = JSON.stringify(next, null, 2) + '\n';
      const pending = path + '.' + randomBytes(6).toString('hex') + '.tmp';
      writeFileSync(pending, json, { flag: 'wx' });
      renameSync(pending, path);
      source = json;
    },
  };
}

export function secret() {
  return randomBytes(16).toString('base64url');
}
export function equalSecret(actual: string | undefined, expected: string) {
  const value = Buffer.from(actual ?? '');
  const target = Buffer.from(expected);
  return value.length === target.length && timingSafeEqual(value, target);
}

const edit = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }),
  z.object({ action: z.literal('add'), ip: privateIp, user: username }),
  // A toggle references an existing entry. Only additions introduce a new address.
  z.object({ action: z.literal('enable'), ip: z.string().ip({ version: 'v4' }), enabled: z.boolean() }),
]);

export function clientAccess(network: Network, save: (next: Network) => void) {
  let config = network;
  const passwords = new Map<string, string>();
  const credentials = new Map<string, string>();
  function refresh() {
    credentials.clear();
    for (const { ip, user, enabled } of accounts(config)) {
      if (!enabled) {
        passwords.delete(ip);
        continue;
      }
      const password = passwords.get(ip) ?? secret();
      passwords.set(ip, password);
      credentials.set(ip, 'Basic ' + Buffer.from(user + ':' + password).toString('base64'));
    }
  }
  refresh();
  function list() {
    return accounts(config).map((client) => ({ ...client, password: passwords.get(client.ip) }));
  }
  return {
    list,
    credentials: (ip: string) => credentials.get(ip),
    update(data: unknown) {
      const change = edit.parse(data);
      if (change.action === 'list') return;
      const current = accounts(config);
      const index = current.findIndex((c) => c.ip === change.ip);
      const clients = config.clients.slice();
      if (change.action === 'add') {
        if (index >= 0) throw Error('Duplicate address');
        clients.push({ ip: change.ip, user: change.user, enabled: true });
      } else {
        if (index < 0) throw Error('Unknown address');
        if (current[index].enabled === change.enabled) return;
        clients[index] = { ...current[index], enabled: change.enabled };
      }
      const next = { ...config, clients };
      save(next);
      config = next;
      refresh();
    },
  };
}
