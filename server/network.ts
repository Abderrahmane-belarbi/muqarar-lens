import { createServer as httpServer } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import express, { type Express } from 'express';
import { clientAccess, equalSecret, secret, type Network } from './clients.ts';
import { serverIdentity } from './windowsTls.ts';

// Both transports share one access check. Only this listener can mark a LAN request.
export function networkServer(
  app: Express,
  { config, save }: { config: Network; save: (next: Network) => void },
  identity: ReturnType<typeof serverIdentity> | 'http',
) {
  const { server, port } = config;
  const access = clientAccess(config, save);
  const protocol = identity === 'http' ? 'http:' : 'https:';
  const { host, origin: url } = new URL(protocol + '//' + server + ':' + port);
  const gateway = express();
  gateway.disable('x-powered-by');
  gateway.use((req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const expected = access.credentials(req.socket.remoteAddress ?? '');
    if (
      !expected ||
      req.headers.host !== host ||
      (req.headers.origin !== undefined && req.headers.origin !== url)
    ) {
      res.writeHead(403).end();
      return;
    }
    if (!equalSecret(req.headers.authorization, expected)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Muqarar Lens"' }).end();
      return;
    }
    res.locals.networkOrigin = url;
    app(req, res);
  });
  const listener =
    identity === 'http'
      ? httpServer(gateway)
      : httpsServer(
          {
            cert: identity.cert.toString(),
            key: identity.key.export({ type: 'pkcs8', format: 'pem' }),
            minVersion: 'TLSv1.2',
          },
          gateway,
        );
  const adminKey = secret();
  const admin = express.Router();
  admin.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
    if (
      res.locals.networkOrigin ||
      req.socket.remoteAddress !== '127.0.0.1' ||
      req.get('host') !== '127.0.0.1:' + port
    )
      return res.sendStatus(404);
    next();
  });
  admin.post('/clients', express.json({ limit: '2kb' }), (req, res) => {
    if (!equalSecret(req.get('X-Muqarar-Admin'), adminKey)) return res.sendStatus(403);
    try {
      access.update(req.body);
      res.json(access.list());
    } catch {
      res.status(400).json({
        error: 'تحقّق من العنوان واسم المستخدم وعدم تكرارهما. إذا عدّلت الملف يدويًا، أعد تشغيل الخادم.',
      });
    }
  });
  return { listener, url, admin, adminKey, access };
}

export function startNetwork(app: Express, root: string, settings: Parameters<typeof networkServer>[1]) {
  const { server, port } = settings.config;
  const identity = process.env.MUQARAR_DEV_HTTP === '1' ? 'http' : serverIdentity(server, root);
  const { listener, url, admin, adminKey, access } = networkServer(app, settings, identity);
  listener.on('error', (error) => {
    console.error('Network mode failed:', error.message);
    process.exit(1);
  });
  listener.listen(port, server, () => {
    console.log('Network:', url);
    if (identity === 'http') {
      console.warn(
        'DEVELOPMENT ONLY: HTTP sends passwords and documents unencrypted. Use an isolated test network.',
      );
    } else
      console.log(
        'Certificate: Muqarar Client.cer   SHA256:',
        identity.cert.fingerprint256.replaceAll(':', ''),
      );
    for (const { ip, user, password, enabled } of access.list()) {
      if (enabled) console.log('Client:', ip, ' User:', user, ' Password for this run:', password);
    }
    console.log('Server only: http://127.0.0.1:' + port + '/admin  Admin code:', adminKey);
  });
  return admin;
}
