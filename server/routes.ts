import express, { Router, type RequestHandler } from 'express';
import { archivePage, servePage } from './archive.ts';
import { storeCorrection } from './corrections.ts';
import { detect, detectorInstalled } from './detector.ts';
import { installed, recognize } from './engine.ts';
import { workbook } from './excel.ts';
import { WorkQueue } from './queue.ts';

const detectionQueue = new WorkQueue();
const readingQueue = new WorkQueue();
export const api = Router();
api.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
api.get('/status', (_, res) =>
  res.json({
    app: 'muqarar-lens',
    version: '1.2.0',
    mode: 'extraction',
    installed: installed(),
    detector: detectorInstalled() ? 'decisions-04' : null,
    pageArchive: true,
  }),
);
api.get('/pages/:id', (req, res) => servePage(req, res, req.params.id));

// Parse only the expected representation. The raw bytes are also the workbook worker's input.
function body(type: string, limit: string): RequestHandler {
  const parse = express.raw({ type, limit, inflate: false });
  return (req, res, next) => {
    if (req.get('X-Nuqta') !== '1' || !req.is(type)) {
      res.sendStatus(415);
      return;
    }
    parse(req, res, next);
  };
}
const image: RequestHandler = (req, res, next) => {
  const data: Buffer = req.body;
  if (
    !data ||
    data.length < 32 ||
    data.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
    data.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    res.sendStatus(400);
    return;
  }
  const pixels = data.readUInt32BE(16) * data.readUInt32BE(20);
  if (!pixels || pixels > 2450000) return res.sendStatus(400);
  next();
};
api.post('/detect', body('image/png', '12mb'), image, async (req, res) => {
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  try {
    res.json(await detectionQueue.run(abort.signal, () => detect(req.body, abort.signal)));
  } catch {
    if (!res.destroyed) res.status(503).json({ error: 'تعذّر تشغيل كاشف الحقول المحلي.' });
  }
});
api.post('/ocr', body('image/png', '12mb'), image, async (req, res) => {
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  res.type('application/x-ndjson; charset=utf-8').flushHeaders();
  const send = (event: unknown) => res.write(JSON.stringify(event) + '\n');
  const heartbeat = setInterval(() => res.write('\n'), 15000);
  try {
    await readingQueue.run(
      abort.signal,
      () => recognize(req.body, abort.signal, send, req.get('X-Nuqta-Field')),
      () => send({ state: 'waiting' }),
    );
  } catch (error) {
    if (!abort.signal.aborted)
      send({
        error:
          error instanceof Error && !(error instanceof TypeError)
            ? error.message
            : 'انقطع الاتصال بالمحرّك المحلي. أعد المحاولة.',
      });
  } finally {
    clearInterval(heartbeat);
    res.end();
  }
});
api.post('/pages', body('image/png', '20mb'), async (req, res) => {
  const id = await archivePage(req.body);
  if (id) res.json({ id });
  else res.sendStatus(400);
});
api.post('/corrections', body('image/png', '20mb'), async (req, res) => {
  const ok = await storeCorrection(req.body, req.get('X-Nuqta-Rectangles'));
  res.sendStatus(ok ? 204 : 400);
});
const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
api.post('/excel/read', body(xlsx, '32mb'), workbook('read', 'application/json'));
api.post('/excel/write', body('application/json', '32mb'), workbook('write', xlsx));
