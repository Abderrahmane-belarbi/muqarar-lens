import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
export const networkMode = !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
export const developmentHttp = networkMode && location.protocol === 'http:';
export function Icon({ name }: { name: string }) {
  return (
    <svg aria-hidden="true">
      <use href={'/icons.svg#' + name} />
    </svg>
  );
}
export function Header() {
  const [help, setHelp] = useState(false);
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
          ? 'تحقّق من مجلدَي llama.cpp وNuqta. ما زالت قراءة النص المضمّن في PDF متاحة.'
          : 'Nuqta OCR · llama.cpp'
      }
    >
      <i />
      {offline ? 'تحقّق من المحرّك' : networkMode ? 'معالجة عبر الشبكة' : 'معالجة محلية'}
    </div>
  );
  return (
    <header className="topbar">
      <div className="wrap">
        <div className="brand" dir="ltr" lang="en">
          {logo}
        </div>
        <div className="tools">
          {engine}
          <span className="divider" />
          <button
            className="icon"
            id="help"
            aria-label="دليل الاستخدام"
            title="دليل الاستخدام"
            onClick={() => setHelp(true)}
          >
            <Icon name="help" />
          </button>
          <button
            className="icon"
            id="theme"
            aria-label="تبديل المظهر"
            title="تبديل المظهر"
            aria-pressed={dark}
            onClick={() => setDark(!dark)}
          >
            <Icon name={dark ? 'sun' : 'moon'} />
          </button>
        </div>
      </div>
      {help && (
        <Modal id="instructions" label="دليل الاستخدام" close={() => setHelp(false)}>
          <header>
            <h2>دليل الاستخدام</h2>
            <button className="icon close" aria-label="إغلاق" onClick={() => setHelp(false)}>
              <Icon name="close" />
            </button>
          </header>
          <div className="guide">
            <h3>بيانات المقررات</h3>
            <p>
              أرفق سجل Excel سابقًا إن أردت إكماله. أضف الصور أو ملفات PDF ثم اختر الاعتماد التلقائي أو
              مراجعة التحديدات. تظهر كل صفحة في صف مستقل. اضغط على الصف لتصحيح البيانات قبل تنزيل السجل.
            </p>
            <h3>النص الكامل</h3>
            <p>
              اختر ملفًا واحدًا أو الصق صورة باستخدام <bdi>Ctrl + V</bdi>. تبدأ القراءة تلقائيًا وتظهر
              الصفحات في محرّر واحد. راجع الأسماء والأرقام، ثم انسخ النص أو نزّله بصيغة TXT.
            </p>
            <h3>التبديل والحفظ</h3>
            <p>
              يمكنك العودة إلى النتيجتين في هذا التبويب. يتذكّر البرنامج آخر نمط اخترته. نزّل نتائجك قبل
              تحديث الصفحة أو إغلاقها.
            </p>
          </div>
        </Modal>
      )}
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
