import { useRef } from 'react';
import { Upload, type WorkspaceProps } from '../common/Upload';
import { Icon } from '../common/ui';
import { LivePanel, ReviewWorkspace } from '../review/ReviewWorkspace';
import { BatchOptions } from './BatchOptions';
import { Table } from './Table';
import { useBatch } from './useBatch';
import '../styles/register.css';
import '../styles/review.css';
import '../styles/live.css';

export default function Register({ active, setBusy }: WorkspaceProps) {
  const b = useBatch();
  const book = useRef<HTMLInputElement>(null);
  return (
    <>
      {active && (
        <Upload register busy={b.busy} onFiles={b.accept} setBusy={setBusy}>
          <button id="attach" disabled={b.busy || !!b.imported} onClick={() => book.current?.click()}>
            <Icon name="sheet" />
            إرفاق سجل سابق
          </button>
          <span id="base" dir="auto">
            {b.imported || 'اختياري · لإكمال جدول Excel نزّلته سابقًا'}
          </span>
          <input
            hidden
            type="file"
            id="book"
            accept=".xlsx"
            ref={book}
            onChange={(e) => {
              void b.accept(Array.from(e.target.files ?? []), true);
              e.target.value = '';
            }}
          />
        </Upload>
      )}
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
      <Table locked={b.books} busy={b.busy} reset={b.reset} download={b.download} />
      {b.files.length > 0 && (
        <BatchOptions count={b.files.length} defaults={b.defaults} close={b.cancel} begin={b.begin} />
      )}
      <ReviewWorkspace />
    </>
  );
}
