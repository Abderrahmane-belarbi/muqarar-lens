import { useEffect, useState } from 'react';
import type { Client } from '../server/clients.ts';
import './styles/network.css';

type Account = Client & { password?: string };

export default function NetworkAdmin() {
  const [accounts, setAccounts] = useState<Account[]>();
  const [code, setCode] = useState('');
  const [shown, setShown] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    document.title = 'إدارة الأجهزة · Muqarar Lens';
  }, []);

  function lock() {
    setAccounts(undefined);
    setCode('');
    setShown('');
    setMessage('');
  }
  async function send(change: object) {
    setBusy(true);
    setMessage('');
    setShown('');
    try {
      const res = await fetch('/admin/clients', {
        method: 'POST',
        headers: { 'X-Muqarar-Admin': code.trim(), 'Content-Type': 'application/json' },
        body: JSON.stringify(change),
      });
      if (res.status === 403) {
        lock();
        setMessage('أدخل رمز الإدارة الحالي من نافذة الخادم.');
        return false;
      }
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      setAccounts(data);
      return true;
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'تعذّر تحديث الأجهزة.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <main dir="rtl" className="network-admin">
      <header>
        <div>
          <span dir="ltr">Muqarar Lens</span>
          <h1>إدارة أجهزة الشبكة</h1>
        </div>
        {accounts && (
          <button disabled={busy} onClick={lock}>
            قفل الإدارة
          </button>
        )}
      </header>
      {message && <p role="alert">{message}</p>}
      {!accounts ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send({ action: 'list' });
          }}
        >
          <label>
            رمز الإدارة من نافذة الخادم (Admin code)
            <input
              required
              autoComplete="off"
              dir="ltr"
              type="password"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy}>
            دخول
          </button>
        </form>
      ) : (
        <>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              if (await send({ action: 'add', ip: data.get('ip'), user: data.get('user') }))
                form.reset();
            }}
          >
            <label>
              عنوان الجهاز IPv4
              <input name="ip" dir="ltr" required maxLength={15} placeholder="192.168.1.12" />
            </label>
            <label>
              اسم المستخدم
              <input
                dir="ltr"
                name="user"
                required
                maxLength={32}
                pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,31}"
                title="أحرف لاتينية وأرقام ونقطة وشرطة وشرطة سفلية"
                placeholder="user-2"
              />
            </label>
            <button className="primary" disabled={busy}>
              إضافة جهاز
            </button>
          </form>
          <p>
            تسري التغييرات على الطلبات الجديدة فورًا. بعد تغيير الأجهزة شغّل{' '}
            <bdi>Allow Muqarar Network.cmd</bdi> كمسؤول على الخادم لتحديث جدار الحماية.
          </p>
          <section aria-label="الأجهزة">
            <h2>
              الأجهزة المفعّلة · {accounts.filter((a) => a.enabled).length} من {accounts.length}
            </h2>
            {accounts.map(({ ip, user, enabled, password }) => (
              <article key={ip}>
                <div dir="ltr">
                  <strong>{user}</strong>
                  <br />
                  <span>{ip}</span>
                </div>
                <span className={enabled ? 'enabled' : ''}>{enabled ? 'مفعّل' : 'معطّل'}</span>
                <div>
                  {enabled && (
                    <button
                      aria-expanded={shown === ip}
                      onClick={() => setShown(shown === ip ? '' : ip)}
                    >
                      {shown === ip ? 'إخفاء' : 'عرض كلمة المرور'}
                    </button>
                  )}
                  {shown === ip && <code dir="ltr">{password}</code>}
                </div>
                <button
                  disabled={busy}
                  onClick={() => void send({ action: 'enable', ip, enabled: !enabled })}
                >
                  {enabled ? 'تعطيل' : 'تفعيل'}
                </button>
              </article>
            ))}
          </section>
          <p>
            لكل جهاز كلمة مرور تتغيّر عند إعادة تشغيل الخادم أو إعادة تفعيل الجهاز. شاركها مع صاحبه فقط،
            ثم اقفل الإدارة.
          </p>
        </>
      )}
    </main>
  );
}
