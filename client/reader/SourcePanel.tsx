import { encodePage } from '../processing/ocr.ts';
import { useEffect, useEffectEvent, useRef } from 'react';
import { Icon, useCanvas } from '../common/ui';
import { count } from './extract';
import type { useReader } from './useReader';

async function sample() {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 480;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#182535';
  ctx.textAlign = 'center';
  ctx.font = 'bold 56px Arial';
  ctx.fillText('تجربة استخراج النصوص', 600, 155);
  ctx.font = '44px Arial';
  ctx.fillText('هذه صفحة تجريبية لا تحتوي على بيانات شخصية.', 600, 260);
  ctx.fillText('تجري معالجة الملفات محليًا على جهازك.', 600, 340);
  const blob = await encodePage(canvas);
  if (!blob) throw Error('Unable to draw sample.');
  return new File([blob], 'sample.png', { type: 'image/png' });
}
export function SourcePanel({
  reader,
  zoom,
}: {
  reader: ReturnType<typeof useReader>;
  zoom: () => void;
}) {
  const { current, image, busy, select, move, setToast } = reader;
  const file = useRef<HTMLInputElement>(null);
  const viewer = useCanvas<HTMLButtonElement>(image?.canvas);
  const pick = () => file.current?.click();
  const accept = useEffectEvent((files?: FileList) => {
    if (!files?.length || document.querySelector('dialog[open]')) return;
    if (files.length > 1) return setToast('Please choose one file at a time.');
    void select(files[0]);
  });
  useEffect(() => {
    function drag(e: DragEvent) {
      e.preventDefault();
      if (e.dataTransfer?.types.includes('Files')) document.body.classList.add('dragging');
    }
    function leave(e: DragEvent) {
      if (!e.relatedTarget) document.body.classList.remove('dragging');
    }
    function drop(e: DragEvent) {
      e.preventDefault();
      document.body.classList.remove('dragging');
      accept(e.dataTransfer?.files);
    }
    function paste(e: ClipboardEvent) {
      if (e.clipboardData?.files.length) {
        e.preventDefault();
        accept(e.clipboardData.files);
      }
    }
    window.addEventListener('dragover', drag);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragover', drag);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, []);
  async function clipboard() {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => ['image/png', 'image/jpeg', 'image/webp'].includes(t));
        if (type)
          return select(
            new File([await item.getType(type)], 'Clipboard.' + type.split('/')[1], { type }),
          );
      }
      setToast('Copy an image first, then paste it here.');
    } catch {
      setToast('Press Ctrl + V to paste an image from your clipboard.');
    }
  }
  const size = current?.file.size ?? 0;
  const pages = current?.document.pages ?? 1;
  const page = image?.page ?? 1;
  const dimensions = current && 'dimensions' in current.document ? current.document.dimensions : null;
  return (
    <section id="source" className="panel">
      <header>
        <h2>
          <Icon name="file" />
          Source file
        </h2>
        {current ? (
          <button id="replace" className="link" onClick={pick}>
            Replace file
          </button>
        ) : (
          <button
            className="link"
            id="sample"
            onClick={() =>
              sample()
                .then(select)
                .catch(() => setToast('Choose a file from your device.'))
            }
          >
            Try a sample
            <Icon name="arrow" />
          </button>
        )}
      </header>
      <input
        type="file"
        id="file"
        ref={file}
        accept=".pdf,.png,.jpg,.jpeg,.webp"
        hidden
        onChange={(e) => {
          void select(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {!current ? (
        <>
          <div className="drop-area" id="empty-source">
            <div id="drop" onClick={pick}>
              <img className="art" src="/files.svg" alt="" draggable={false} />
              <h3>Drop your file here</h3>
              <p>JPG, PNG, WebP or PDF &nbsp;·&nbsp; Up to 50 MB</p>
              <button className="primary" id="browse">
                <Icon name="upload" />
                Browse files
              </button>
            </div>
          </div>
          <footer id="paste-row">
            <button id="paste" onClick={clipboard}>
              <Icon name="clipboard" />
              Paste from clipboard
            </button>
            <span className="keys">
              <kbd>Ctrl</kbd> + <kbd>V</kbd>
            </span>
          </footer>
        </>
      ) : (
        <>
          <div className="preview">
            <div className="file-info">
              <div>
                <strong id="file-name" dir="auto">
                  {current.file.name}
                </strong>
                <small id="metadata">
                  {size > 1048576 ? (size / 1048576).toFixed(1) + ' MB' : Math.ceil(size / 1024) + ' KB'}
                  {!dimensions && ' · ' + count(pages, 'page')}
                </small>
              </div>
              <button className="icon" id="clear" aria-label="Remove file" onClick={reader.clear}>
                <Icon name="close" />
              </button>
            </div>
            <button
              id="viewer"
              ref={viewer}
              disabled={!image}
              onClick={zoom}
              aria-label="Enlarge preview"
            >
              <span>
                <Icon name="expand" />
              </span>
            </button>
          </div>
          <footer id="actions">
            <div className="pager">
              <button
                className="icon"
                id="prev"
                hidden={pages < 2}
                disabled={busy || page <= 1}
                onClick={() => move(-1)}
                aria-label="Previous page"
              >
                <Icon name="left" />
              </button>
              <span id="pages">{dimensions || 'Page ' + page + ' of ' + pages}</span>
              <button
                className="icon"
                id="next"
                hidden={pages < 2}
                disabled={busy || page >= pages}
                onClick={() => move(1)}
                aria-label="Next page"
              >
                <Icon name="right" />
              </button>
            </div>
            {busy ? (
              <button id="stop" onClick={reader.stop}>
                <Icon name="stop" />
                Stop
              </button>
            ) : (
              <button id="retry" className="link" onClick={reader.retry}>
                <Icon name="retry" />
                Extract again
              </button>
            )}
          </footer>
        </>
      )}
    </section>
  );
}
