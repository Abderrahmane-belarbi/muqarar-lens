// Windows x64. Only fixed public URLs are contacted. User documents never enter setup.
import { createHash } from 'node:crypto';
import {
  createReadStream,
  readdirSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const runtime = resolve('.runtime');
const cache = join(runtime, 'cache');
const python = 'ocr-runtime/.venv/Scripts/python.exe';
const uv = join(runtime, 'uv.exe');
const hf =
  'https://huggingface.co/SalahALHaismawi/Nuqta-Arabic-OCR-4B-GGUF/resolve/4b464825e9cd34d0a03de04d9905136f8f3d0401/';
type Download = [source: string, bytes: number, sha256: string];
const tools = {
  uv: [
    'https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-pc-windows-msvc.zip',
    15809813,
    '4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f',
  ],
  llama: [
    'https://github.com/ggml-org/llama.cpp/releases/download/b13642/llama-b13642-bin-win-cpu-x64.zip',
    27765248,
    'fc193cab4a3bc2b927936e15d541736d66e7b29946ce5e64304bf9ea42aaafb6',
  ],
} satisfies Record<string, Download>;
const models: Download[] = [
  [
    'nuqta-ocr-4b-Q4_K_M.gguf',
    2899676000,
    'f404e54dbedd6984058b512c5401fa3288b3debf14f4213cd1bc2ce31e961e5e',
  ],
  [
    'nuqta-ocr-4b-mmproj-f16.gguf',
    672423072,
    '69499fb23498321a16c6467084e55cf9a294d69b49809c8b962df5db4ab11026',
  ],
];

function run(program: string, args: string[]) {
  const r = spawnSync(program, args, { stdio: 'inherit', windowsHide: true });
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error(basename(program) + ' failed (' + r.status + ').');
}
async function digest(file: string) {
  const hash = createHash('sha256');
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}
function stamp(file: string) {
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
}
const present = (paths: string[]) => paths.every((f) => existsSync(f));
function remember(name: string, value: string) {
  writeFileSync(join(runtime, name), value);
}
function saved(name: string) {
  return stamp(join(runtime, name));
}

// A failed transfer stays local as .part. Never execute or install unverified content.
async function obtain(file: string, [url, size, sha]: Download) {
  mkdirSync(dirname(file), { recursive: true });
  const record = basename(file) + '.verified';
  const signature = () => sha + ' ' + statSync(file).mtimeMs;
  if (existsSync(file)) {
    if (
      statSync(file).size === size &&
      saved(record) === signature() &&
      !process.argv.includes('--verify')
    )
      return;
    console.log('Verifying ' + basename(file) + ' ...');
    if (statSync(file).size === size && (await digest(file)) === sha) {
      remember(record, signature());
      return;
    }
    renameSync(file, file + '.invalid-' + Date.now());
  }
  const part = file + '.part';
  const curl = [
    '--fail',
    '--location',
    '--show-error',
    '--retry',
    '3',
    '--connect-timeout',
    '25',
    '--speed-limit',
    '512',
    '--speed-time',
    '90',
    '--proto',
    '=https',
    '--proto-redir',
    '=https',
    '--output',
    part,
  ];
  console.log('Downloading ' + basename(file) + ' (' + Math.ceil(size / 1048576) + ' MiB)');
  if (existsSync(part) && statSync(part).size > size) renameSync(part, part + '.invalid-' + Date.now());
  if (!existsSync(part) || statSync(part).size < size) {
    if (existsSync(part) && statSync(part).size) {
      const result = spawnSync('curl.exe', [...curl, '--continue-at', '-', url], {
        stdio: 'inherit',
        windowsHide: true,
      });
      if (result.status === 33) run('curl.exe', [...curl, url]);
      else if (result.status !== 0)
        throw Error('Download paused. Run Start Muqarar Lens.cmd again to resume.');
    } else run('curl.exe', [...curl, url]);
  }
  if (statSync(part).size !== size || (await digest(part)) !== sha) {
    renameSync(part, part + '.invalid-' + Date.now());
    throw Error('File verification failed: ' + basename(file) + '. Run setup again.');
  }
  renameSync(part, file);
  remember(record, signature());
}
async function unpack(name: keyof typeof tools, folder: string, required: string[]) {
  const spec = tools[name];
  if (saved(name + '.version') === spec[2] && present(required)) return;
  const zip = join(cache, name + '.zip');
  await obtain(zip, spec);
  mkdirSync(folder, { recursive: true });
  run('tar.exe', ['-xf', zip, '-C', folder]);
  if (!present(required)) throw Error('Missing files in ' + name);
  remember(name + '.version', spec[2]);
}

// Rebuild after source edits, without launching Vite or reading documents on normal startup.
function buildUi(lock: string) {
  function list(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap((item) => {
      const path = join(folder, item.name);
      return item.isDirectory() ? list(path) : [path];
    });
  }
  const files = [
    'index.html',
    'register.html',
    'vite.config.ts',
    ...list('client'),
    ...list('shared'),
    ...list('public'),
  ];
  const hash = createHash('sha256').update(lock);
  for (const file of files.sort()) hash.update(file).update(readFileSync(file));
  const version = hash.digest('hex');
  if (
    saved('ui.version') === version &&
    present(['dist/index.html', 'dist/register.html', 'dist/assets'])
  )
    return;
  run(process.execPath, ['node_modules/vite/bin/vite.js', 'build']);
  remember('ui.version', version);
}
async function setup() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Requires Windows x64.');
  mkdirSync(cache, { recursive: true });
  console.log('[1/5] Verifying local YOLO11 Small OBB ...');
  if (
    !existsSync('ocr-runtime/decisions-04.pt') ||
    (await digest('ocr-runtime/decisions-04.pt')) !==
      'd7fa4f3a7d085e92762b13b522edd324677bd3ee60e038e962147ce253ef4ad4'
  )
    throw Error('Expected the approved local YOLO checkpoint in ocr-runtime/decisions-04.pt.');
  console.log('[2/5] Web, PDF and Excel libraries ...');
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
  const modules = { ...manifest.dependencies, ...manifest.devDependencies };
  const lock = await digest('package-lock.json');
  if (
    saved('npm.version') !== lock ||
    !present(Object.keys(modules).map((m) => join('node_modules', m, 'package.json')))
  ) {
    run(process.execPath, [
      join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
      'ci',
      '--include=dev',
      '--ignore-scripts',
      '--no-fund',
      '--no-audit',
      '--prefer-offline',
      '--fetch-retries=4',
      '--fetch-retry-mintimeout=1500',
    ]);
    remember('npm.version', lock);
  }
  buildUi(lock);
  console.log('[3/5] Python and YOLO CPU libraries ...');
  await unpack('uv', runtime, [uv]);
  const pyVersion = '3.12.16';
  const pyStamp = (await digest('python/requirements.txt')) + ' ' + pyVersion + ' ' + root;
  const libs = ['torch', 'cv2', 'ultralytics', 'numpy', 'torchvision'].map(
    (m) => 'ocr-runtime/.venv/Lib/site-packages/' + m + '/__init__.py',
  );
  const base = join(runtime, 'python', 'cpython-' + pyVersion + '-windows-x86_64-none', 'python.exe');
  if (saved('python.version') !== pyStamp || !present([python, base, ...libs])) {
    Object.assign(process.env, {
      UV_NO_CONFIG: '1',
      UV_PYTHON_INSTALL_DIR: join(runtime, 'python'),
      UV_CACHE_DIR: join(runtime, 'uv-cache'),
      UV_PYTHON_DOWNLOADS: 'automatic',
      UV_HTTP_TIMEOUT: '180',
      UV_CONCURRENT_DOWNLOADS: '4',
      UV_LINK_MODE: 'copy',
    });
    if (
      !existsSync(python) ||
      !existsSync(base) ||
      !stamp('ocr-runtime/.venv/pyvenv.cfg').toLowerCase().includes(runtime.toLowerCase())
    ) {
      if (existsSync('ocr-runtime/.venv'))
        renameSync('ocr-runtime/.venv', 'ocr-runtime/.venv.previous-' + Date.now());
      run(uv, ['venv', '--managed-python', '--python', pyVersion, 'ocr-runtime/.venv']);
    }
    run(uv, [
      'pip',
      'sync',
      '--python',
      python,
      '--require-hashes',
      '--only-binary',
      ':all:',
      'python/requirements.txt',
    ]);
    run(python, ['-u', 'python/detect_fields.py', '--check']);
    remember('python.version', pyStamp);
  }
  console.log('[4/5] llama.cpp CPU ...');
  await unpack('llama', 'llama.cpp', [
    'llama.cpp/llama-server.exe',
    'llama.cpp/ggml-base.dll',
    'llama.cpp/llama.dll',
  ]);
  console.log('[5/5] Nuqta OCR and vision weights ...');
  for (const [file, size, sha] of models) await obtain(join('nuqta-ocr', file), [hf + file, size, sha]);
  console.log('Ready. All processing is local.');
}
try {
  await setup();
} catch (e) {
  console.error('Setup error: ' + (e instanceof Error ? e.message : String(e)));
  process.exitCode = 1;
}
