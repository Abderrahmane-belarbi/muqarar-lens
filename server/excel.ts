import { fork } from 'node:child_process';
import { join } from 'node:path';
import type { RequestHandler } from 'express';
import { WorkQueue } from './queue.ts';
import { archiveRegister } from './registerArchive.ts';

type Result = { data: Buffer } | { error: string };
const sheets = new WorkQueue();

// ExcelJS can use substantial memory. Release the entire process after each workbook.
export function workbook(action: 'read' | 'write', type: string): RequestHandler {
  return async (req, res) => {
    const abort = new AbortController();
    res.once('close', () => abort.abort());
    let timeout: NodeJS.Timeout | undefined;
    try {
      const result = await sheets.run(
        abort.signal,
        () =>
          new Promise<Result>((resolve, reject) => {
            const child = fork(join(import.meta.dirname, 'workbook.ts'), [], {
              execArgv: [],
              windowsHide: true,
              serialization: 'advanced',
              stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
            });
            child.once('error', reject);
            child.once('exit', () => reject(Error('Workbook worker stopped')));
            child.once('message', resolve);
            timeout = setTimeout(() => child.kill(), 120000);
            res.once('close', () => {
              if (!res.writableEnded) child.kill();
            });
            child.send({ action, bytes: req.body, base: res.locals.networkOrigin });
          }),
      );
      if (res.destroyed) return;
      if ('error' in result) {
        res.status(422).json(result);
        return;
      }
      if (action === 'write' && res.locals.networkOrigin) {
        try {
          const name = await archiveRegister(result.data);
          res.attachment(name);
        } catch {
          res.status(500).json({
            error:
              'تعذّر حفظ نسخة Excel على الخادم. لم يبدأ التنزيل. تحقّق من مساحة القرص وصلاحيات مجلد outputs/moqararat ثم أعد المحاولة.',
          });
          return;
        }
      }
      res.type(type).end(result.data);
    } catch {
      if (!res.destroyed)
        res
          .status(500)
          .json({ error: 'تعذّر تشغيل محرك Excel المحلي. تأكد من تثبيت المكتبات أو جرّب سجلًا أصغر.' });
    } finally {
      clearTimeout(timeout);
    }
  };
}
