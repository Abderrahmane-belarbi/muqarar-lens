import { useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Header, Icon } from '../common/ui';
import { LivePanel, ReviewWorkspace } from '../review/ReviewWorkspace';
import { BatchOptions } from './BatchOptions';
import { Table } from './Table';
import { useBatch } from './useBatch';
import '../styles/base.css';
import '../styles/register.css';
import '../styles/review.css';
import '../styles/live.css';

type PickerProps = {
  book?: boolean;
  busy: boolean;
  onFiles: (files: File[], book: boolean) => void;
  children: ReactNode;
};
function Picker({ book = false, busy, onFiles, children }: PickerProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        id={book ? 'attach' : 'choose'}
        className="upload-card"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          e.currentTarget.classList.add('hover');
        }}
        onDragLeave={(e) => e.currentTarget.classList.remove('hover')}
        onDrop={(e) => {
          e.preventDefault();
          e.currentTarget.classList.remove('hover');
          if (!busy) onFiles(Array.from(e.dataTransfer.files), book);
        }}
      >
        <span className="badge">
          <Icon name={book ? 'sheet' : 'upload'} />
        </span>
        <span>{children}</span>
      </button>
      <input
        ref={input}
        hidden
        type="file"
        id={book ? 'book' : 'docs'}
        multiple={!book}
        accept={book ? '.xlsx' : '.pdf,.jpg,.jpeg,.webp,.png'}
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []), book);
          e.target.value = '';
        }}
      />
    </>
  );
}
function Register() {
  const b = useBatch();
  return (
    <>
      <Header />
      <main className="wrap">
        <div className="intro">
          <div>
            <h1>سجل المقررات</h1>
            <p>حدّد حقول المقررات تلقائيًا أو راجع حدودها قبل القراءة. تُحفظ كل صفحة في صف مستقل.</p>
          </div>
          <button className="primary" id="download" disabled={b.busy || !b.count} onClick={b.download}>
            <Icon name="download" />
            تنزيل Excel
          </button>
        </div>
        <div className="grid grid-cols-1 min-[661px]:grid-cols-2 min-[851px]:grid-cols-[2fr_3fr] gap-2.5 min-[851px]:gap-[18px] mb-4 min-[661px]:mb-6">
          <Picker book busy={b.busy || !!b.imported} onFiles={b.accept}>
            <strong>
              إرفاق سجل سابق <small>اختياري</small>
            </strong>
            <span id="base">{b.imported || 'اختر ملف XLSX نزّلته سابقًا لإكمال الجدول.'}</span>
          </Picker>
          <Picker busy={b.busy} onFiles={b.accept}>
            <strong>إضافة مقررات</strong>
            <span>اختر الملفات أو اسحبها هنا لاختيار طريقة الاستخراج</span>
            <small dir="ltr">PDF · JPG · PNG · WebP &nbsp; / &nbsp; 50 MB</small>
          </Picker>
        </div>
        <div
          className={'notice' + (b.busy ? ' busy' : '') + (b.notice.alert ? ' alert' : '')}
          id="feedback"
          hidden={!b.notice.text}
        >
          <span id="status" role="status">
            {b.notice.text}
          </span>
          {b.job && (
            <button className="outlined" id="stop" onClick={() => b.job?.abort()}>
              إيقاف
            </button>
          )}
        </div>
        <LivePanel />
        <Table locked={b.books} busy={b.busy} reset={b.reset} />
        <p className="footnote">
          <Icon name="shield" />
          تُعالَج الملفات على جهازك. نزّل نسخة محدّثة قبل إغلاق الصفحة لتحتفظ بالتغييرات.
        </p>
      </main>
      {b.files.length > 0 && (
        <BatchOptions count={b.files.length} defaults={b.defaults} close={b.cancel} begin={b.begin} />
      )}
      <ReviewWorkspace />
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Register />);
