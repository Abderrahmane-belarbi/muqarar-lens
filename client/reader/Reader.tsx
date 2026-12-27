import { useState } from 'react';
import { Upload, type WorkspaceProps } from '../common/Upload';
import { Icon, networkMode } from '../common/ui';
import { ReaderDialogs } from './ReaderDialogs';
import { useReader } from './useReader';
import { SourcePanel } from './SourcePanel';
import { ResultPanel } from './ResultPanel';
async function sample() {
  const { encodePage } = await import('../processing/ocr.ts');
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 480;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#182535';
  ctx.textAlign = 'center';
  ctx.font = 'bold 56px Arial';
  ctx.fillText('تجربة استخراج النصوص', 600, 155);
  ctx.font = '44px Arial';
  ctx.fillText('هذه صفحة تجريبية لا تحتوي على بيانات شخصية.', 600, 260);
  ctx.fillText(
    networkMode ? 'تجري معالجة الصور على خادم الشبكة.' : 'تجري معالجة الملفات محليًا على جهازك.',
    600,
    340,
  );
  const blob = await encodePage(canvas);
  if (!blob) throw Error('تعذّر تجهيز المثال.');
  return new File([blob], 'sample.png', { type: 'image/png' });
}

async function clipboard() {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => ['image/png', 'image/jpeg', 'image/webp'].includes(t));
      if (type)
        return new File([await item.getType(type)], 'صورة من الحافظة.' + type.split('/')[1], { type });
    }
  } catch {
    throw new Error('اضغط على Ctrl + V للصق الصورة.');
  }
  throw new Error('انسخ صورة أولًا ثم الصقها هنا.');
}

export default function Reader({ active, setBusy }: WorkspaceProps) {
  const reader = useReader();
  const [mode, setMode] = useState<'settings' | 'zoom'>();
  function accept(files: File[]) {
    if (files.length > 1) return reader.setToast('اختر ملفًا واحدًا في نمط النص الكامل.');
    void reader.select(files[0]);
  }
  return (
    <>
      {active && (
        <Upload
          busy={reader.busy || reader.opening}
          setBusy={setBusy}
          compact={!!reader.current}
          onFiles={accept}
        >
          {!reader.current && (
            <>
              <button id="paste" onClick={() => reader.select(clipboard)} disabled={reader.opening}>
                <Icon name="clipboard" />
                لصق صورة{' '}
                <span className="keys" dir="ltr">
                  <kbd>Ctrl</kbd> + <kbd>V</kbd>
                </span>
              </button>
              <button
                className="link"
                id="sample"
                disabled={reader.opening}
                onClick={() => reader.select(sample)}
              >
                تجربة مثال
                <Icon name="arrow" />
              </button>
            </>
          )}
          <button id="settings" onClick={() => setMode('settings')}>
            <Icon name="settings" />
            إعدادات القراءة
          </button>
        </Upload>
      )}
      <div
        className={
          reader.current
            ? 'grid grid-cols-1 min-[851px]:grid-cols-2 gap-4 min-[1001px]:gap-6'
            : 'text-placeholder'
        }
      >
        <SourcePanel reader={reader} zoom={() => setMode('zoom')} />
        <ResultPanel reader={reader} />
      </div>
      {mode && (
        <ReaderDialogs
          mode={mode}
          image={reader.image?.canvas}
          preferences={reader.settings}
          save={reader.save}
          close={() => setMode(undefined)}
        />
      )}
      {reader.toast && (
        <div id="toast" role="status">
          {reader.toast}
        </div>
      )}
    </>
  );
}
