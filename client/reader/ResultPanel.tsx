import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon, saveBlob } from '../common/ui';
import { count } from './extract';
import type { useReader } from './useReader';

const directions = { auto: 'Auto', rtl: 'Right to left', ltr: 'Left to right' };
export function ResultPanel({ reader }: { reader: ReturnType<typeof useReader> }) {
  const { text, current, busy, message, phase, warn } = reader;
  const editor = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const [direction, setDirection] = useState<keyof typeof directions>('auto');
  const deferred = useDeferredValue(text);
  const counts = useMemo(
    () => [
      count(deferred.match(/\S+/gu)?.length || 0, 'word'),
      count([...deferred].length, 'character'),
    ],
    [deferred],
  );
  const working = busy && !text;
  const disabled = !text.trim();
  useLayoutEffect(() => {
    const area = editor.current;
    if (area && busy && follow.current) area.scrollTop = area.scrollHeight;
  }, [text, busy]);
  useLayoutEffect(() => {
    if (!busy && editor.current) editor.current.scrollTop = 0;
    follow.current = true;
  }, [busy]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      reader.setToast('Text copied.');
    } catch {
      editor.current?.select();
      reader.setToast('Press Ctrl + C to copy the selected text.');
    }
  }
  function download() {
    if (current)
      saveBlob(
        new Blob([text], { type: 'text/plain;charset=utf-8' }),
        current.file.name.replace(/\.[^.]+$/, '') + '.txt',
      );
  }
  return (
    <section className="panel" id="result">
      <header>
        <h2>
          <Icon name="text" />
          Extracted text
        </h2>
        <div className="tools">
          <button id="copy" disabled={disabled} title="Copy text" onClick={copy}>
            <Icon name="copy" />
            Copy
          </button>
          <span className="divider" />
          <button
            id="download"
            className="icon"
            disabled={disabled}
            onClick={download}
            title="Download .txt"
            aria-label="Download text"
          >
            <Icon name="download" />
          </button>
        </div>
      </header>
      <div className="output">
        {!current && (
          <div id="empty-output">
            <svg className="paper" viewBox="0 0 72 72" fill="none" aria-hidden="true">
              <rect
                x="7"
                y="6"
                width="58"
                height="60"
                rx="17"
                fill="currentColor"
                opacity=".1"
                stroke="none"
              />
              <g strokeWidth="2.3">
                <path d="M23 23q0-4 4-4h13l10 10v20q0 4-4 4H27q-4 0-4-4Z" />
                <path d="M39 20v7q0 3 3 3h7M30 36h13m-13 6h9" />
              </g>
            </svg>
            <h3>No text yet</h3>
            <p>Your extracted text will appear here.</p>
          </div>
        )}
        {working && (
          <div id="working">
            <div className="scanner">
              <img src="/logo.svg" alt="" />
            </div>
            <h3>{phase}…</h3>
            <p>
              {phase === 'Preparing page'
                ? 'Opening your file.'
                : 'Scanned pages can take several minutes on this CPU.'}
            </p>
          </div>
        )}
        <textarea
          id="editor"
          ref={editor}
          aria-label="Extracted text"
          dir={direction}
          spellCheck={false}
          autoComplete="off"
          value={text}
          hidden={!current || working}
          readOnly={busy}
          onChange={(e) => reader.edit(e.target.value)}
          onScroll={(e) => {
            const box = e.currentTarget;
            follow.current = box.scrollTop + box.clientHeight >= box.scrollHeight - 55;
          }}
        />
        {message && (
          <div id="message" role="status" dir="auto" className={warn ? 'warn' : ''}>
            {message}
          </div>
        )}
      </div>
      <footer>
        <div className="counts">
          <span id="words">{counts[0]}</span>
          <i />
          <span id="chars">{counts[1]}</span>
        </div>
        <label className="direction">
          <Icon name="direction" />
          <span id="dir-name">{directions[direction]}</span>
          <Icon name="down" />
          <select
            id="direction"
            aria-label="Text direction"
            value={direction}
            onChange={(e) => setDirection(e.target.value as keyof typeof directions)}
          >
            {Object.entries(directions).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </footer>
    </section>
  );
}
