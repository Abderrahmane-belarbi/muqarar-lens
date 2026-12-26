import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { responseLines, readerBusy } from '../shared/lines.ts';

const root = join(import.meta.dirname, '..');
const executable = join(root, 'llama.cpp', 'llama-server.exe');
const model = join(root, 'nuqta-ocr', 'nuqta-ocr-4b-Q4_K_M.gguf');
const vision = join(root, 'nuqta-ocr', 'nuqta-ocr-4b-mmproj-f16.gguf');
const key = randomBytes(32).toString('hex');
const threads = String(Math.max(1, Math.floor(availableParallelism() / 2)));
const idleMs = 5 * 60_000;
type Chunk = { state: 'loading' | 'reading' } | { text: string } | { done: true };
let engine: { child: ReturnType<typeof spawn>; url: string } | undefined;
let idle: NodeJS.Timeout | undefined;
let busy = false;

export function installed() {
  return [executable, model, vision].every((path) => existsSync(path));
}

async function freePort() {
  const socket = createServer();
  return new Promise<number>((resolve, reject) => {
    socket.on('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const address = socket.address();
      if (!address || typeof address === 'string') {
        socket.close();
        reject(Error('No local port'));
        return;
      }
      const port = address.port;
      socket.close(() => resolve(port));
    });
  });
}

function unload() {
  clearTimeout(idle);
  engine?.child.kill();
  engine = undefined;
}

process.on('exit', unload);

async function launch() {
  if (!installed())
    throw new Error(
      'Check that llama-server.exe and both Nuqta GGUF files are in their original folders.',
    );
  const port = await freePort();
  const url = 'http://127.0.0.1:' + port;
  const child = spawn(
    executable,
    [
      '-m',
      model,
      '--mmproj',
      vision,
      '--alias',
      'nuqta',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--offline',
      '--no-webui',
      '--no-slots',
      '--no-warmup',
      '--reasoning',
      'off',
      '-c',
      '8192',
      '-np',
      '1',
      '-t',
      threads,
      '-tb',
      threads,
      '--poll',
      '0',
      '--cache-ram',
      '0',
      '--no-cache-prompt',
      '--image-max-tokens',
      '4096',
      '--image-min-tokens',
      '64',
      '--log-verbosity',
      '1',
      '--log-colors',
      'off',
      '--sleep-idle-seconds',
      '360',
    ],
    {
      cwd: join(root, 'llama.cpp'),
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, LLAMA_API_KEY: key },
    },
  );
  engine = { child, url };
  let failed = false;
  function closed() {
    failed = true;
    if (engine?.child === child) engine = undefined;
  }
  child.on('error', closed);
  child.on('exit', closed);
  const until = Date.now() + 120_000;
  while (!failed && Date.now() < until) {
    try {
      const check = await fetch(url + '/health', { signal: AbortSignal.timeout(1500) });
      await check.body?.cancel();
      if (check.ok) return;
    } catch {
      /* The server is still binding its port. */
    }
    await sleep(300);
  }
  unload();
  throw new Error('Nuqta could not load. Close memory-intensive apps and retry.');
}

// Stop degenerate generation, without suppressing normal repeated punctuation in tables.
export function looping(text: string) {
  const tail = text.slice(-1536);
  if (/(.)\1{199}$/u.test(tail)) return true;
  for (let size = 2; size <= Math.min(256, tail.length / 6); size++) {
    const unit = tail.slice(-size);
    // Avoid allocating repeated strings for normal prose, the common case.
    const repeats = Math.max(6, Math.ceil(180 / size));
    if (tail.length < size * repeats || !tail.endsWith(unit, tail.length - size)) continue;
    if (tail.endsWith(unit.repeat(repeats))) return true;
  }
  return false;
}

async function* events(response: Response) {
  for await (const line of responseLines(response)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data === '[DONE]') return;
    const event = JSON.parse(data);
    if (event.error) throw new Error('The model could not process this page.');
    if (event.choices?.[0]) yield event.choices[0];
  }
}

const tokenLimits = new Map([
  ['number', 20],
  ['issue', 40],
  ['title', 180],
  ['article', 1024],
]);

export async function recognize(
  bytes: Buffer,
  signal: AbortSignal,
  emit: (event: Chunk) => void,
  field = '',
) {
  if (busy) throw new Error(readerBusy);
  busy = true;
  clearTimeout(idle);
  try {
    if (!engine) {
      emit({ state: 'loading' });
      await launch();
    }
    signal.throwIfAborted();
    if (!engine) throw Error('Nuqta stopped. Try again.');
    emit({ state: 'reading' });
    const url = 'data:image/png;base64,' + bytes.toString('base64');
    const prompt =
      field === 'number'
        ? 'Transcribe the decision number in this image. Output only its digits, including leading zeros.'
        : field === 'issue'
          ? 'Transcribe only the date in the image, including the day, month and year. Keep the original language.'
          : 'Transcribe the Arabic text in this image exactly as written. Include only the diacritics (tashkeel) that are visible in the image.';
    const budget = tokenLimits.get(field) ?? 4096;
    const response = await fetch(engine.url + '/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: 'nuqta',
        stream: true,
        temperature: 0,
        top_k: 1,
        // Long dotted leaders in indexes can otherwise consume the entire output budget.
        grammar: 'root ::= [^.]* ("."{1,48} [^.]+)* "."?',
        repeat_penalty: 1,
        max_tokens: budget,
        cache_prompt: false,
        chat_template_kwargs: { enable_thinking: false },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url } },
              { type: 'text', text: prompt },
            ],
          },
        ],
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('The model rejected this page. Try a smaller image or Fast mode.');
    }
    let text = '',
      prefix = '',
      started = false;
    for await (const event of events(response)) {
      let token = event.delta?.content ?? '';
      if (!started && token) {
        prefix += token;
        if (/^\s*<[^>]*$|^\s*<think>\s*(<[^>]*)?$/i.test(prefix) && prefix.length < 40) continue;
        token = prefix.replace(/^\s*(?:<think>\s*<\/think>\s*)?/i, '');
        started = Boolean(token);
      }
      if (token) {
        text += token;
        if (looping(text))
          throw new Error(
            'Repetition detected. Review the partial text or try another quality setting.',
          );
        emit({ text: token });
      }
      if (event.finish_reason === 'length')
        throw new Error('The page reached the output limit. Split the image into smaller sections.');
      if (event.finish_reason === 'stop') {
        emit({ done: true });
        return;
      }
    }
    throw new Error('The model stopped before the page was complete. Retry to finish.');
  } finally {
    busy = false;
    idle = setTimeout(unload, idleMs);
    idle.unref();
  }
}
