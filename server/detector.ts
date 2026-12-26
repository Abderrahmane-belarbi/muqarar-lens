import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const root = join(import.meta.dirname, '..');
const python = join(
  root,
  'ocr-runtime',
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
);
const script = join(root, 'python', 'detect_fields.py');
const weights = join(root, 'ocr-runtime/decisions-04.pt');
export const detectorInstalled = () => [python, script, weights].every((f) => existsSync(f));
type Detection = {
  model: 'decisions-04';
  fields: ({ obb: number[]; confidence: number; uncertain: boolean } | null)[];
};
type Pending = (error: Error | null, data?: Detection) => void;
type Worker = { child: ReturnType<typeof spawn>; pending?: Pending };
let worker: Worker | undefined;
let idle: NodeJS.Timeout | undefined;
function stop() {
  clearTimeout(idle);
  worker?.child.kill();
  worker = undefined;
}
process.on('exit', stop);

function start() {
  const child = spawn(python, ['-u', script], {
    cwd: root,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const state: Worker = { child };
  function fail() {
    if (worker === state) stop();
    state.pending?.(new Error('Field detector stopped'));
  }
  child.on('exit', fail);
  child.on('error', fail);
  child.stdin.on('error', fail);
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    if (!state.pending) return;
    let data;
    try {
      data = JSON.parse(line);
    } catch {
      return fail();
    }
    if (data.model !== 'decisions-04' || data.fields?.length !== 5) return fail();
    state.pending(null, data);
  });
  return state;
}

// The browser submits pages sequentially. Keep one model in RAM between pages.
export async function detect(image: Buffer, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!detectorInstalled()) throw new Error('Missing local detector');
  if (worker?.pending) throw new Error('Field detector busy');
  clearTimeout(idle);
  const state = (worker ??= start());
  return new Promise<Detection>((resolve, reject) => {
    const cancel = () => {
      if (state === worker) stop();
      state.pending?.(new Error('Field detection interrupted'));
    };
    const timer = setTimeout(cancel, 90000);
    signal.addEventListener('abort', cancel, { once: true });
    state.pending = (error, data) => {
      state.pending = undefined;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (state === worker) idle = setTimeout(stop, 5 * 60_000).unref();
      if (error) reject(error);
      else if (data) resolve(data);
      else reject(Error('Missing detection'));
    };
    const header = Buffer.alloc(4);
    header.writeUInt32BE(image.length);
    state.child.stdin!.write(header);
    state.child.stdin!.write(image);
  });
}
