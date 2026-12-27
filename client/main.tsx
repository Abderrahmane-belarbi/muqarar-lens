import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Header, Icon, networkMode, developmentHttp } from './common/ui';
import './styles/base.css';

const Register = lazy(() => import('./register/Register'));
const Reader = lazy(() => import('./reader/Reader'));
const choices = [
  { id: 'register', label: 'بيانات المقررات', description: 'صفّ لكل صفحة في جدول Excel', icon: 'sheet' },
  { id: 'text', label: 'النص الكامل', description: 'نص قابل للتعديل والنسخ', icon: 'text' },
] as const;
type Mode = (typeof choices)[number]['id'];
const preference = 'muqarar.output';

function initialMode(): Mode {
  if (/^\/register(?:\.html|\/)?$/.test(location.pathname)) return 'register';
  if (location.pathname.startsWith('/reader')) return 'text';
  try {
    return localStorage.getItem(preference) === 'text' ? 'text' : 'register';
  } catch {
    return 'register';
  }
}

function App() {
  const [mode, setMode] = useState(initialMode);
  const [bothVisited, setBothVisited] = useState(false);
  const [busy, setBusy] = useState(false);
  const register = mode === 'register';
  useEffect(() => {
    document.title = (register ? 'بيانات المقررات' : 'النص الكامل') + ' · Muqarar Lens v1.2';
    try {
      localStorage.setItem(preference, mode);
    } catch {
      /* Storage is optional. */
    }
  }, [mode, register]);

  function choose(next: Mode) {
    if (busy || next === mode) return;
    setBothVisited(true);
    setMode(next);
    // A direct link sets the initial mode. Refresh should reopen the user's new choice.
    if (location.pathname !== '/') history.replaceState(null, '', '/');
  }
  return (
    <>
      <Header />
      <main className="wrap">
        {developmentHttp && (
          <div
            role="note"
            className="mt-3 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
          >
            <strong>وضع التطوير · HTTP</strong> — تُرسل الملفات وكلمات المرور دون تشفير. استخدم بيانات
            تجريبية على شبكة معزولة.
          </div>
        )}
        <div className="mode-heading">
          <h1 id="mode-heading">ماذا تريد استخراجَه؟</h1>
          {busy && <span role="status">يمكنك التبديل بعد انتهاء المعالجة أو إيقافها</span>}
        </div>
        <div className="output-modes" role="group" aria-labelledby="mode-heading">
          {choices.map((c) => (
            <button
              type="button"
              key={c.id}
              id={'mode-' + c.id}
              aria-pressed={mode === c.id}
              disabled={busy && mode !== c.id}
              onClick={() => choose(c.id)}
            >
              <span className="mode-icon">
                <Icon name={c.icon} />
              </span>
              <span>
                <strong>{c.label}</strong>
                <small>{c.description}</small>
              </span>
              <span className="mode-radio" aria-hidden="true" />
            </button>
          ))}
        </div>
        {/* Keep visited panels mounted. Edits, canvases, and table filters stay in this tab. */}
        <div hidden={!register}>
          <Suspense fallback={<p role="status">جارٍ فتح السجل…</p>}>
            {(register || bothVisited) && <Register active={register} setBusy={setBusy} />}
          </Suspense>
        </div>
        <div hidden={register}>
          <Suspense fallback={<p role="status">جارٍ فتح محرّر النص…</p>}>
            {(!register || bothVisited) && <Reader active={!register} setBusy={setBusy} />}
          </Suspense>
        </div>
        <p className="privacy">
          {!developmentHttp && <Icon name="shield" />}
          {networkMode ? (
            <>
              تُعالَج الملفات على خادم الشبكة <bdi>{location.hostname}</bdi>.
            </>
          ) : (
            'تُعالَج الملفات على جهازك.'
          )}{' '}
          احفظ النتائج قبل إغلاق الصفحة أو تحديثها.
        </p>
      </main>
    </>
  );
}
const root = createRoot(document.getElementById('root')!);
if (location.pathname === '/admin' || location.pathname === '/admin/') {
  const NetworkAdmin = lazy(() => import('./NetworkAdmin'));
  root.render(
    <Suspense fallback="جارٍ التحميل…">
      <NetworkAdmin />
    </Suspense>,
  );
} else root.render(<App />);
