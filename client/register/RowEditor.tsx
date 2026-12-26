import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Icon, useCanvas } from '../common/ui';
import { openDocument, pageImage } from '../processing/document.ts';
import { previewCrops } from '../processing/detection.ts';
import { TYPES, emptyValues } from '../../shared/records.ts';
import { useRegister, type RowView, type Entry } from './entries';

async function pageCanvas(row: Entry, signal: AbortSignal) {
  if (row.file) {
    const doc = await openDocument(row.file);
    try {
      signal.throwIfAborted();
      const page = await doc.read(
        row.page ?? 1,
        { quality: row.boxes ? 'locate' : 'detail', native: false },
        signal,
      );
      return pageImage(page);
    } finally {
      await doc.close();
    }
  }
  const res = await fetch('/api/pages/' + row.imageId, { headers: { 'X-Nuqta': '1' }, signal });
  if (!res.ok) throw Error('Missing page');
  const bitmap = await createImageBitmap(await res.blob());
  const copy = document.createElement('canvas');
  copy.width = bitmap.width;
  copy.height = bitmap.height;
  copy.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return copy;
}
function Original({ row }: { row: Entry }) {
  const [page, setPage] = useState<HTMLCanvasElement>();
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [parts, setParts] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    pageCanvas(row, controller.signal)
      .then((canvas) => {
        if (!controller.signal.aborted) setPage(canvas);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [row]);
  const canvas = useMemo(
    () => (parts && page && row.boxes ? previewCrops(page, row.boxes) : page),
    [page, parts, row],
  );
  const target = useCanvas<HTMLDivElement>(canvas);
  const toggle = () => setZoom((old) => !old);
  return (
    <aside id="original">
      <header>
        <bdi id="file-name">
          {row.file ? row.file.name + ' · الصفحة ' + row.page : 'صورة المقرر المحفوظة'}
        </bdi>
        {row.boxes && (
          <button
            id="toggle-crops"
            className="outlined"
            disabled={!page}
            onClick={() => setParts(!parts)}
          >
            {parts ? 'الصفحة كاملة' : 'قصاصات YOLO'}
          </button>
        )}
        <button id="magnify" className="icon" aria-label="تكبير أو تصغير الصورة" onClick={toggle}>
          <Icon name="expand" />
        </button>
      </header>
      <div id="preview" className={zoom ? 'zoom' : ''} onClick={toggle} ref={target}>
        {!page && (error ? 'تعذّر عرض الصفحة الأصلية.' : 'جارٍ فتح الصفحة…')}
      </div>
    </aside>
  );
}
const names = ['number', 'issue', 'effective', 'title', 'kind', 'article', 'person'];
export default function RowEditor({ editing, close }: { editing: RowView | null; close: () => void }) {
  const row = editing?.row;
  const [values, setValues] = useState<string[]>(() => row?.values.slice() ?? emptyValues());
  const [linked, setLinked] = useState(row?.linked ?? true);
  const first = useRef<HTMLInputElement>(null);
  function field(i: number) {
    return {
      id: names[i],
      value: values[i],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const next = values.slice();
        next[i] = e.target.value;
        if (i === 1 && linked) next[2] = next[1];
        if (i === 2) setLinked(false);
        setValues(next);
      },
    };
  }
  const title = editing
    ? 'مراجعة الصف ' + (editing.index + 1) + (row?.seconds ? ' · ' + row.seconds + ' ث' : '')
    : 'إضافة صف يدوي';
  return (
    <Modal id="review" label={title} close={close}>
      <header>
        <h2 id="review-label">{title}</h2>
        <button className="icon" id="cancel" aria-label="إغلاق" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      <div className="review-grid">
        <form
          id="fields"
          onSubmit={(e) => {
            e.preventDefault();
            if (!values.some((v) => v.trim())) {
              first.current?.focus();
              return;
            }
            useRegister.getState().save({ ...row, values, notes: [], reviewed: true, linked }, row);
            close();
          }}
        >
          <ul id="notes">
            {editing?.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
          <div className="pair">
            <label>
              رقم القرار
              <input {...field(0)} type="text" dir="auto" maxLength={250} ref={first} />
            </label>
            <label>
              نوع المقرر
              <select {...field(4)}>
                <option value="">غير محدّد</option>
                {[...new Set([...TYPES, values[4]])].filter(Boolean).map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            الاسم الكامل
            <input {...field(6)} maxLength={500} />
          </label>
          <div className="pair">
            <label>
              تاريخ التحرير
              <input type="date" {...field(1)} min="1901-01-01" max="2199-12-31" />
            </label>
            <label>
              تاريخ السريان
              <input type="date" {...field(2)} min="1901-01-01" max="2199-12-31" />
            </label>
          </div>
          <label id="sync">
            <input
              type="checkbox"
              id="linked"
              checked={linked}
              onChange={(e) => {
                setLinked(e.target.checked);
                if (e.target.checked) setValues(values.map((v, i) => (i === 2 ? values[1] : v)));
              }}
            />
            تاريخ السريان هو تاريخ التحرير
          </label>
          <label>
            عنوان المقرر
            <textarea {...field(3)} rows={2} maxLength={32767} />
          </label>
          <label>
            المادة الأولى
            <textarea {...field(5)} rows={5} maxLength={32767} />
          </label>
          {row?.raw && (
            <details id="transcription">
              <summary>النص الذي قرأه البرنامج</summary>
              <p id="raw">{row.raw}</p>
            </details>
          )}
          <div className="actions">
            {row && (
              <button
                type="button"
                id="remove"
                onClick={() => {
                  if (confirm('حذف هذا الصف من النسخة الحالية؟')) {
                    useRegister.getState().remove(row);
                    close();
                  }
                }}
              >
                حذف الصف
              </button>
            )}
            <button className="primary" type="submit">
              حفظ الصف
            </button>
          </div>
        </form>
        {row && (row.file || row.imageId) ? <Original row={row} /> : <aside hidden />}
      </div>
    </Modal>
  );
}
