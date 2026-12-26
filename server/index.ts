import express, { type ErrorRequestHandler } from 'express';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { api } from './routes.ts';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const port = z.coerce
  .number()
  .int()
  .min(1)
  .max(65535)
  .parse(process.env.NUQTA_PORT ?? 4318);
const url = 'http://127.0.0.1:' + port;
const app = express();
app.disable('x-powered-by');

// A local web page must not be able to read the archive through a foreign Host or Origin.
app.use((req, res, next) => {
  const host = req.get('host');
  const origin = req.get('origin');
  if (
    (host !== '127.0.0.1:' + port && host !== 'localhost:' + port) ||
    (origin && origin !== 'http://' + host)
  ) {
    res.sendStatus(403);
    return;
  }
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  });
  next();
});
app.use('/api', api);
app.get(['/register', '/register.html', '/reader'], (_, res) => res.sendFile(join(dist, 'index.html')));
app.use('/assets', express.static(join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
app.use(
  '/pdf',
  (req, res, next) => {
    if (
      !/^\/(build\/pdf(\.worker)?\.min\.mjs|(cmaps|standard_fonts|wasm|iccs)\/[\w.-]+\.\w+)$/.test(
        req.path,
      )
    ) {
      res.sendStatus(404);
      return;
    }
    next();
  },
  express.static(join(root, 'node_modules/pdfjs-dist'), { maxAge: '1d' }),
);
app.use(express.static(dist, { redirect: false }));
app.use((_, res) => res.sendStatus(404));
const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (res.headersSent) return res.end();
  if (error.status === 413) return res.status(413).json({ error: 'حجم الملف أكبر من الحد المسموح.' });
  if (error.code === 'ENOENT') return res.sendStatus(404);
  res.status(500).json({ error: 'تعذّرت معالجة الطلب محليًا.' });
};
app.use(errors);

function openBrowser() {
  if (process.argv.includes('--open'))
    spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' }).unref();
}
const server = app.listen(port, '127.0.0.1', () => {
  console.log('Muqarar Lens v1.2  ' + url + '  •  Ctrl+C to stop');
  openBrowser();
});
server.on('error', async (error) => {
  if ('code' in error && error.code === 'EADDRINUSE') {
    const status = await fetch(url + '/api/status', {
      signal: AbortSignal.timeout(2500),
      redirect: 'error',
    })
      .then((response) => response.json())
      .catch(() => null);
    if (status?.app === 'muqarar-lens' && status.version === '1.2.0') return openBrowser();
  }
  console.error('Could not open Muqarar Lens.', error.message);
  process.exitCode = 1;
});
for (const event of ['SIGINT', 'SIGTERM', 'SIGHUP', 'disconnect'])
  process.once(event, () => process.exit());
