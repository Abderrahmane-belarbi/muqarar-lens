import { fork } from 'node:child_process';
import { join } from 'node:path';
import type { RequestHandler } from 'express';

type Result = { data: Buffer } | { error: string };
let busy = false;

// ExcelJS can use substantial memory. Release the entire process after each workbook.
export function workbook(action: 'read' | 'write', type: string): RequestHandler {
  return async (req, res) => {
    if (busy) return res.status(409).json({ error: 'توجد عملية Excel أخرى قيد التنفيذ.' });
    busy = true;
    let timeout: NodeJS.Timeout | undefined;
    try {
      const result = await new Promise<Result>((resolve, reject) => {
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
        child.send({ action, bytes: req.body });
      });
      if ('error' in result) res.status(422).json(result);
      else res.type(type).end(result.data);
    } catch {
      if (!res.destroyed)
        res
          .status(500)
          .json({ error: 'تعذّر تشغيل محرك Excel المحلي. تأكد من تثبيت المكتبات أو جرّب سجلًا أصغر.' });
    } finally {
      clearTimeout(timeout);
      busy = false;
    }
  };
}
