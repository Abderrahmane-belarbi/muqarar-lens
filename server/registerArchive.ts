import { mkdir, open, unlink } from 'node:fs/promises';
import { join } from 'node:path';

const directory =
  process.env.MUQARAR_REGISTER_DIR || join(import.meta.dirname, '..', 'outputs', 'moqararat');

function timestamp(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = [date.getDate(), date.getMonth() + 1, date.getFullYear()].map(pad).join('-');
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join('-');
  return day + ' ' + time;
}

export async function archiveRegister(data: Buffer, now = new Date(), folder = directory) {
  await mkdir(folder, { recursive: true });
  const base = 'سجل المقررات ' + timestamp(now);
  for (let copy = 1; ; copy++) {
    const name = base + (copy === 1 ? '' : ' (' + copy + ')') + '.xlsx';
    const path = join(folder, name);
    // Reserve the name atomically, even when two clients export in the same second.
    let file;
    try {
      file = await open(path, 'wx', 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
    try {
      try {
        await file.writeFile(data);
        await file.sync();
      } finally {
        await file.close();
      }
      return name;
    } catch (error) {
      await unlink(path).catch(() => {});
      throw error;
    }
  }
}
