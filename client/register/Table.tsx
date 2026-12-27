import { lazy, Suspense, memo, useEffect, useMemo, useRef, useState } from 'react';
import { HEADERS } from '../../shared/records.ts';
import { elapsed } from '../common/elapsed';
import { Icon, networkMode } from '../common/ui';
import { summarize, useRegister, type RowView } from './entries';
const RowEditor = lazy(() => import('./RowEditor'));

const pageSize = 50;
type Props = { locked: boolean; busy: boolean; reset: () => void; download: () => void };

export const Table = memo(function Table({ locked, busy, reset, download }: Props) {
  const rows = useRegister((s) => s.rows);
  const imported = useRegister((s) => s.imported);
  const [filter, setFilter] = useState(false);
  const [page, setPage] = useState<number | 'last'>('last');
  const [editing, setEditing] = useState<RowView | null>();
  const lastCount = useRef(rows.length);
  useEffect(() => {
    if (rows.length > lastCount.current) {
      setFilter(false);
      setPage(imported && lastCount.current === 0 && !busy ? 0 : 'last');
    }
    lastCount.current = rows.length;
  }, [rows.length, imported, busy]);
  const all = useMemo(() => summarize(rows), [rows]);
  const flagged = all.filter((view) => view.notes.length);
  const filtered = filter && flagged.length > 0;
  const list = filtered ? flagged : all;
  const last = Math.max(0, Math.ceil(list.length / pageSize) - 1);
  const offset = pageSize * (page === 'last' ? last : Math.min(page, last));
  const previous = rows.filter((r) => r.prior).length;
  function atEnd() {
    setFilter(false);
    setPage('last');
  }
  return (
    <section className="records">
      <header>
        <div>
          <h2>
            جدول المقررات <span id="count">{rows.length}</span>
          </h2>
          <p id="summary">
            {rows.length > 0 &&
              (previous ? previous + ' سابق · ' + (rows.length - previous) + ' جديد · ' : '') +
                'اضغط على الصف لمراجعته أو تعديله.'}
            {networkMode && rows.length > 0 && ' عند تنزيل Excel تُحفظ نسخة على الخادم.'}
          </p>
        </div>
        <div className="tools">
          <button
            id="only"
            hidden={!flagged.length}
            aria-pressed={filtered}
            onClick={() => {
              setFilter(!filtered);
              setPage(0);
            }}
          >
            {filtered ? 'عرض الكل' : 'للمراجعة (' + flagged.length + ')'}
          </button>
          <button id="add" className="outlined" disabled={busy} onClick={() => setEditing(null)}>
            + صف يدوي
          </button>
          <button
            id="new"
            hidden={!rows.length && !imported}
            disabled={busy}
            onClick={() => {
              if (confirm('بدء سجل فارغ؟ ستُفقد التغييرات التي لم تنزّلها.')) {
                reset();
                atEnd();
              }
            }}
          >
            سجل جديد
          </button>
          <button
            className="primary"
            id="download"
            disabled={busy || !rows.length}
            onClick={() => download()}
          >
            <Icon name="download" />
            تنزيل Excel
          </button>
        </div>
      </header>
      <div className="scroll">
        <table aria-label="جدول المقررات">
          <thead>
            <tr id="headers">
              <th>الصف</th>
              {HEADERS.map((name) => (
                <th key={name}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody id="rows">
            {list.slice(offset, offset + pageSize).map((item) => {
              const { row, index, notes } = item;
              const source = row.file
                ? row.file.name + ' · ص ' + row.page
                : row.prior
                  ? imported
                  : 'يدوي';
              return (
                <tr
                  key={index}
                  onClick={() => {
                    if (!locked) setEditing(item);
                  }}
                >
                  <td>
                    <button className={notes.length ? 'warn' : ''} disabled={locked}>
                      {index + 1} · {notes.length ? 'مراجعة' : 'تعديل'}
                    </button>
                    <small title={source}>{source}</small>
                    {row.seconds && (
                      <bdi className="row-time" title={'مدة استخراج المقرر بالثواني · ' + row.seconds}>
                        {elapsed(+row.seconds * 1000)}
                      </bdi>
                    )}
                  </td>
                  {row.values.map((value, i) => {
                    const date = i === 1 || i === 2;
                    return (
                      <td key={i}>
                        <span dir={date ? 'ltr' : 'auto'} title={value.length > 60 ? value : undefined}>
                          {date && value ? value.split('-').reverse().join('/') : value || '—'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <div id="empty">
          <Icon name="sheet" />
          <h3>السجل فارغ</h3>
          <p>أضف صورة أو ملف PDF، أو ابدأ من سجل سابق.</p>
        </div>
      )}
      {list.length > pageSize && (
        <div id="navigation">
          <button id="previous" disabled={!offset} onClick={() => setPage(offset / pageSize - 1)}>
            السابق
          </button>
          <span id="range">
            {offset + 1} – {Math.min(offset + pageSize, list.length)} من {list.length}
          </span>
          <button
            id="next"
            disabled={offset + pageSize >= list.length}
            onClick={() => setPage(offset / pageSize + 1)}
          >
            التالي
          </button>
        </div>
      )}
      {editing !== undefined && (
        <Suspense fallback={<p role="status">جارٍ فتح الصف…</p>}>
          <RowEditor
            editing={editing}
            close={() => {
              if (editing === null) atEnd();
              setEditing(undefined);
            }}
          />
        </Suspense>
      )}
    </section>
  );
});
