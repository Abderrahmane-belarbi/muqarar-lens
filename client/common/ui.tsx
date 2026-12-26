import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
export function Icon({ name }: { name: string }) {
  return (
    <svg aria-hidden="true">
      <use href={'/icons.svg#' + name} />
    </svg>
  );
}
export function Header({ onHelp }: { onHelp?: () => void }) {
  const registry = !onHelp;
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [offline, setOffline] = useState(false);
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('theme', String(dark ? 'dark' : 'light'));
    } catch {
      /* Storage is optional. */
    }
  }, [dark]);
  useEffect(() => {
    fetch('/api/status')
      .then((r) => r.json())
      .then((s) => setOffline(!s.installed))
      .catch(() => setOffline(true));
  }, []);
  const logo = (
    <>
      <img src="/logo.svg" width="40" height="40" alt="" />
      <span>
        Muqarar <strong>Lens</strong>
      </span>
      <span className="hidden sm:inline text-[11px] font-semibold tracking-normal text-[var(--muted)] self-end mb-1">
        v1.2
      </span>
    </>
  );
  const engine = (
    <div
      id="engine"
      className={offline ? 'off' : ''}
      title={
        offline
          ? 'Check the llama.cpp and Nuqta model folders. Selectable PDFs still work.'
          : 'Nuqta OCR · llama.cpp'
      }
    >
      <i />
      {offline
        ? registry
          ? 'تحقق من المحرّك'
          : 'Check engine'
        : registry
          ? 'معالجة محلية'
          : 'Local mode'}
    </div>
  );
  return (
    <header className="topbar">
      <div className="wrap">
        {registry ? (
          <a href="/" dir="ltr" lang="en" className="brand">
            {logo}
          </a>
        ) : (
          <div className="brand">{logo}</div>
        )}
        <div className="tools">
          {registry ? (
            <>
              {engine}
              <a className="registry-link" href="/">
                <Icon name="text" />
                استخراج النص
              </a>
            </>
          ) : (
            <>
              <a
                href="/register"
                className="registry-link"
                dir="rtl"
                lang="ar"
                target="_blank"
                rel="noopener"
              >
                <Icon name="sheet" />
                سجل Excel
              </a>
              {engine}
              <span className="divider" />
              <button className="icon" id="help" aria-label="Help" title="Help" onClick={onHelp}>
                <Icon name="help" />
              </button>
            </>
          )}
          <button
            className="icon"
            id="theme"
            aria-label={registry ? 'تبديل المظهر' : 'Toggle dark mode'}
            aria-pressed={dark}
            onClick={() => setDark(!dark)}
          >
            <Icon name={dark ? 'sun' : 'moon'} />
          </button>
        </div>
      </div>
    </header>
  );
}
export function useUnsaved(changed: boolean) {
  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);
}
export function saveBlob(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
export function Modal({
  id,
  children,
  close,
  label,
}: {
  id: string;
  children: ReactNode;
  close: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      id={id}
      aria-label={label}
      ref={ref}
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      {children}
    </dialog>
  );
}
export function useCanvas<T extends HTMLElement>(image?: HTMLCanvasElement) {
  const mount = useRef<T>(null);
  useLayoutEffect(() => {
    if (!image || !mount.current) return;
    mount.current.prepend(image);
    return () => image.remove();
  }, [image]);
  return mount;
}
