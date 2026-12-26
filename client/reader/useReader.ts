import { useEffect, useRef, useState } from 'react';
import { openDocument } from '../processing/document.ts';
import { useUnsaved } from '../common/ui';
import { extract, type Source, type Settings } from './extract';

function preferences(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem('options') || 'null');
    if (['fast', 'balanced', 'detail'].includes(saved?.quality) && typeof saved.native === 'boolean')
      return saved;
  } catch {
    /* Local storage can be disabled. */
  }
  return { quality: 'balanced', native: true };
}
type OpenFile = { file: File; document: Source };
type Preview = { page: number; canvas: HTMLCanvasElement };

export function useReader() {
  const [current, setCurrent] = useState<OpenFile>();
  const [image, setImage] = useState<Preview>();
  const [settings, setSettings] = useState(preferences);
  const [text, setText] = useState('');
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [message, setMessage] = useState('');
  const [warn, setWarn] = useState(false);
  const [toast, setToast] = useState('');
  const task = useRef<AbortController | null>(null);
  const preview = useRef<AbortController | null>(null);
  const selection = useRef(0);
  const dirty = useRef(false);
  useUnsaved(changed || busy);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4200);
    return () => clearTimeout(timer);
  }, [toast]);
  function edit(value: string, modified = true) {
    setText(value);
    dirty.current = modified;
    setChanged(modified);
  }
  function discard() {
    return !dirty.current || confirm('Discard your edits to the extracted text?');
  }
  function reset() {
    task.current?.abort();
    task.current = null;
    preview.current?.abort();
    current?.document.close();
    setImage(undefined);
    setCurrent(undefined);
    edit('', false);
    setMessage('');
    setBusy(false);
  }
  async function read(document: Source) {
    preview.current?.abort();
    const controller = new AbortController();
    task.current = controller;
    const active = () => task.current === controller;
    edit('', false);
    setBusy(true);
    setWarn(false);
    try {
      const summary = await extract(document, settings, controller.signal, {
        showPage(page, canvas) {
          if (active()) setImage({ page, canvas });
        },
        status(text, step) {
          if (active()) {
            setMessage(text);
            setPhase(step);
          }
        },
        text(value) {
          if (active()) setText(value);
        },
      });
      if (active()) setMessage(summary);
    } catch (error) {
      if (active()) {
        setMessage(
          error instanceof Error
            ? error.message.replace('Failed to fetch', 'Connection lost. Check the Muqarar Lens window.')
            : 'Read failed',
        );
        setWarn(true);
      }
    } finally {
      if (active()) {
        task.current = null;
        setBusy(false);
      }
    }
  }
  async function select(file?: File) {
    if (!file) return;
    const request = ++selection.current;
    try {
      const document = await openDocument(file);
      if (request !== selection.current || !discard()) return document.close();
      reset();
      setCurrent({ file, document });
      await read(document);
    } catch (error) {
      if (request === selection.current)
        setToast(error instanceof Error ? error.message : 'Unable to open file.');
    }
  }
  async function move(delta: number) {
    if (!current || !image || task.current) return;
    preview.current?.abort();
    const controller = (preview.current = new AbortController());
    const page = image.page + delta;
    try {
      const { canvas } = await current.document.read(page, settings, controller.signal);
      if (canvas && !controller.signal.aborted) setImage({ page, canvas });
    } catch {
      if (!controller.signal.aborted) setToast('Could not open this page.');
    }
  }
  function save(value: Settings) {
    setSettings(value);
    try {
      localStorage.setItem('options', JSON.stringify(value));
    } catch {
      /* Preferences are optional. */
    }
    setToast(current ? 'Settings saved for the next extraction.' : 'Settings saved.');
  }
  return {
    current,
    image,
    text,
    edit,
    busy,
    phase,
    warn,
    message,
    settings,
    save,
    select,
    move,
    toast,
    setToast,
    clear() {
      if (discard()) {
        selection.current++;
        reset();
      }
    },
    retry() {
      if (current && !task.current && discard()) void read(current.document);
    },
    stop() {
      task.current?.abort();
    },
  };
}
