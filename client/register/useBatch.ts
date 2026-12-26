import { useEffect, useEffectEvent, useRef, useState, useCallback } from 'react';
import { useUnsaved } from '../common/ui';
import { importWorkbook, exportWorkbook } from './excel';
import { useRegister, type Entry } from './entries';
import type { Options } from './BatchOptions';

export function useBatch() {
  const [notice, setNotice] = useState({ text: '', alert: false });
  const [books, setBooks] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [job, setJob] = useState<AbortController>();
  const imported = useRegister((s) => s.imported);
  const dirty = useRegister((s) => s.dirty);
  const count = useRegister((s) => s.rows.length);
  const defaults = useRef<Options>({ manual: false, mode: 'visual', archive: true, save: false });
  const busy = books || !!job || files.length > 0;
  useUnsaved(dirty || busy);
  const message = (text: string, alert = false) =>
    setNotice((old) => (old.text === text && old.alert === alert ? old : { text, alert }));
  async function excel(file?: File) {
    if (busy) return false;
    setBooks(true);
    message(file ? 'جارٍ التحقّق من السجل السابق…' : 'جارٍ إنشاء ملف Excel…');
    try {
      const info = await (file ? importWorkbook(file) : exportWorkbook());
      message(info, !file && info.includes('للمراجعة'));
      return true;
    } catch (e) {
      message(e instanceof Error ? e.message : 'تعذّر الوصول إلى خدمة Excel.', true);
      return false;
    } finally {
      setBooks(false);
    }
  }
  async function accept(incoming: File[], bookOnly = false) {
    if (busy || !incoming.length || document.querySelector('dialog[open]')) return;
    const sheets = incoming.filter((f) => /\.xlsx$/i.test(f.name));
    if (
      (bookOnly && (sheets.length !== 1 || incoming.length !== 1)) ||
      sheets.length > 1 ||
      (imported && sheets.length)
    ) {
      return message('أرفق سجل Excel واحدًا فقط. اختر «سجل جديد» لتغيير السجل السابق.', true);
    }
    if (sheets.length && !(await excel(sheets[0]))) return;
    setFiles(incoming.filter((file) => file !== sheets[0]));
  }
  const onDrop = useEffectEvent((event: DragEvent) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    void accept(Array.from(event.dataTransfer?.files ?? []));
  });
  useEffect(() => {
    const prevent = (event: Event) => event.preventDefault();
    const drop = (event: DragEvent) => onDrop(event);
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', drop);
    };
  }, []);
  async function begin(options: Options) {
    defaults.current = options;
    const controller = new AbortController();
    setFiles([]);
    setJob(controller);
    const { rows, append } = useRegister.getState();
    const reviewed: Entry[] = [];
    try {
      const { runBatch } = await import('../review/batch.ts');
      await runBatch(files, rows, options, controller, message, (row: Entry) => {
        if (options.manual) reviewed.push(row);
        else append([row]);
      });
    } catch (error) {
      message('تعذّر إتمام الدفعة. ' + (error instanceof Error ? error.message : ''), true);
    } finally {
      // Manual review can finish out of order. Commit sorted rows in a single render.
      if (reviewed.length) append(reviewed);
      setJob(undefined);
    }
  }
  const reset = useCallback(async () => {
    useRegister.getState().reset();
    setNotice({ text: '', alert: false });
    const { live } = await import('../review/live.ts');
    live.clear();
  }, []);
  return {
    busy,
    job,
    files,
    begin,
    cancel: () => setFiles([]),
    notice,
    books,
    defaults: defaults.current,
    imported,
    count,
    accept,
    reset,
    download: () => excel(),
  };
}
