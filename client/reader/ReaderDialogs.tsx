import { useLayoutEffect, useRef } from 'react';
import { Modal, Icon } from '../common/ui';
import type { Settings } from './extract';

type Props = {
  mode: 'settings' | 'zoom';
  preferences: Settings;
  image?: HTMLCanvasElement;
  save: (value: Settings) => void;
  close: () => void;
};
export function ReaderDialogs({ mode, preferences, image, save, close }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!canvas.current || !image) return;
    canvas.current.width = image.width;
    canvas.current.height = image.height;
    canvas.current.getContext('2d')?.drawImage(image, 0, 0);
  }, [image]);
  const heading = { zoom: 'معاينة الملف', settings: 'إعدادات القراءة' }[mode];
  const id = { zoom: 'zoom', settings: 'preferences-dialog' }[mode];
  return (
    <Modal id={id} label={heading} close={close}>
      <header>
        <h2 id={mode + '-title'}>{heading}</h2>
        <button className="icon close" aria-label="إغلاق" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      {mode === 'zoom' && (
        <div>
          <canvas ref={canvas} onClick={(e) => e.currentTarget.classList.toggle('full')} />
        </div>
      )}
      {mode === 'settings' && (
        <form
          id="preferences"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            save({ quality: form.get('quality') as Settings['quality'], native: form.has('native') });
            close();
          }}
        >
          <fieldset>
            <legend>جودة القراءة</legend>
            {[
              ['fast', 'سريعة', 'دقة أقل للنصوص الكبيرة والواضحة.'],
              ['balanced', 'متوازنة', 'تحافظ على تفاصيل الصور الصغيرة وتناسب الاستخدام اليومي.'],
              ['detail', 'عالية الدقة', 'حتى 2.4 ميغابكسل للنصوص الدقيقة. تستغرق وقتًا أطول.'],
            ].map(([key, name, hint]) => (
              <label key={key}>
                <input
                  type="radio"
                  name="quality"
                  value={key}
                  defaultChecked={preferences.quality === key}
                />
                <span>
                  {name}
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <label>
            <input type="checkbox" name="native" defaultChecked={preferences.native} />
            <span>
              استخدام النص المضمّن في PDF
              <small>
                تُقرأ الصفحات النصية مباشرة. عطّل الخيار إذا كانت الصفحة تجمع بين نص وصورة ممسوحة ضوئيًا.
              </small>
            </span>
          </label>
          <button className="primary" value="save">
            حفظ الإعدادات
          </button>
        </form>
      )}
    </Modal>
  );
}
