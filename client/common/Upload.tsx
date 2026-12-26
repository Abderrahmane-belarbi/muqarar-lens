import { useEffect, useEffectEvent, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon } from './ui';

export type WorkspaceProps = { active: boolean; setBusy: (value: boolean) => void };
type Props = {
  register?: boolean;
  busy: boolean;
  compact?: boolean;
  onFiles: (files: File[], bookOnly: boolean) => void;
  setBusy: WorkspaceProps['setBusy'];
  children: ReactNode;
};

// Only the active workspace mounts this input and listens to window events.
export function Upload({ register = false, busy, compact = false, onFiles, setBusy, children }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const pick = () => input.current?.click();
  useLayoutEffect(() => setBusy(busy), [busy, setBusy]);

  const receive = useEffectEvent((files?: FileList, bookOnly = false) => {
    if (!busy && files?.length && !document.querySelector('dialog[open]'))
      onFiles(Array.from(files), bookOnly);
  });
  useEffect(() => {
    function over(e: DragEvent) {
      e.preventDefault();
      if (e.dataTransfer?.types.includes('Files')) document.body.classList.add('dragging');
    }
    function clear() {
      document.body.classList.remove('dragging');
    }
    function leave(e: DragEvent) {
      if (!e.relatedTarget) clear();
    }
    function drop(e: DragEvent) {
      e.preventDefault();
      clear();
      receive(e.dataTransfer?.files, e.target instanceof Element && !!e.target.closest('#attach'));
    }
    function paste(e: ClipboardEvent) {
      if (register || !e.clipboardData?.files.length || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      receive(e.clipboardData.files);
    }
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      clear();
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, [register]);
  return (
    <section className={'input-area' + (compact ? ' compact' : '')} aria-label="إضافة الملفات">
      <input
        type="file"
        id={register ? 'docs' : 'file'}
        hidden
        ref={input}
        multiple={register}
        accept=".pdf,.png,.jpg,.jpeg,.webp"
        disabled={busy}
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []), false);
          e.target.value = '';
        }}
      />
      {compact ? (
        <button id="replace" className="outlined" onClick={pick} disabled={busy}>
          <Icon name="upload" />
          استبدال الملف
        </button>
      ) : (
        <button id={register ? 'choose' : 'browse'} className="dropzone" onClick={pick} disabled={busy}>
          <img src="/files.svg" alt="" draggable={false} />
          <span className="drop-caption">
            <strong>{register ? 'اسحب ملفات المقررات هنا' : 'اسحب صورة أو ملف PDF هنا'}</strong>
            <small>
              <bdi dir="ltr">PDF · JPG · PNG · WebP</bdi> · حتى 50 ميغابايت للملف
            </small>
          </span>
          <span className="primary">
            <Icon name="upload" />
            {register ? 'اختيار الملفات' : 'اختيار ملف'}
          </span>
        </button>
      )}
      <div className="input-tools">{children}</div>
    </section>
  );
}
