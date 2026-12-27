import { useState } from 'react';
import { Modal, networkMode } from '../common/ui';
import { useRegister } from './entries';
import type { MatchMode } from '../../shared/fingerprints.ts';

const explanations: Record<MatchMode, string> = {
  visual: 'نتخطّى التطابق التام ونطلب قرارك عند التشابه. أرفق السجل السابق أولًا للمقارنة مع بصماته.',
  exact: 'نتخطّى الصفحات المطابقة تمامًا فقط. أرفق السجل السابق أولًا للمقارنة معه.',
  off: 'سيُعاد استخراج كل الصفحات دون حفظ بصمات جديدة.',
};
export type Options = {
  manual: boolean;
  mode: MatchMode;
  archive: boolean;
  save: boolean;
};

type Props = { count: number; defaults: Options; begin: (settings: Options) => void; close: () => void };
export function BatchOptions({ count, defaults, begin, close }: Props) {
  const [manual, setManual] = useState(defaults.manual);
  const [mode, setMode] = useState(defaults.mode);
  const rows = useRegister((s) => s.rows);
  return (
    <Modal id="options" label="طريقة الاستخراج" close={close}>
      <form
        id="mode-form"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          begin({ manual, mode, archive: data.has('archive'), save: manual && data.has('corrections') });
        }}
      >
        <h2 id="mode-title">كيف تريد استخراج المعلومات؟</h2>
        <p id="file-count">
          عدد الملفات {count}
          {rows.length > 0 &&
            ' · ' + rows.filter((r) => r.signature).length + ' من ' + rows.length + ' صفًا ببصمة'}
        </p>
        <label className="choice">
          <input
            type="radio"
            name="method"
            id="automatic"
            checked={!manual}
            onChange={() => setManual(false)}
          />
          <span>
            <strong>الاعتماد التلقائي</strong>
            <small>يحدّد YOLO الحقول وتبدأ القراءة مباشرة. يمكنك مراجعة النص في الجدول.</small>
          </span>
        </label>
        <label className="choice">
          <input
            type="radio"
            name="method"
            id="manual"
            checked={manual}
            onChange={() => setManual(true)}
          />
          <span>
            <strong>المراجعة والتعديل قبل القراءة</strong>
            <small>صحّح الحدود والميل واعتمد كل صفحة قبل إرسال قصاصاتها إلى OCR.</small>
          </span>
        </label>
        <label id="correction-option" hidden={!manual}>
          <input name="corrections" type="checkbox" id="save-corrections" />
          <span>
            حفظ الصفحات المصحّحة للتدريب لاحقًا
            <small>
              تُحفظ الصورة الكاملة والتحديدات {networkMode ? 'على الخادم' : 'محليًا'} في{' '}
              <bdi>outputs/obb-corrections</bdi> بعد إنهاء المراجعة.
            </small>
          </span>
        </label>
        <label className="finger-label" htmlFor="matching">
          فحص التكرار
        </label>
        <select id="matching" value={mode} onChange={(e) => setMode(e.target.value as Options['mode'])}>
          <option value="visual">دقيق · بصمة رقمية وتنبيه للتشابه البصري</option>
          <option value="exact">سريع · التطابق التام فقط</option>
          <option value="off">معطّل · إعادة معالجة جميع الصفحات</option>
        </select>
        <small id="match-hint">{explanations[mode]}</small>
        <label id="archive-option">
          <input name="archive" type="checkbox" id="archive-pages" defaultChecked={defaults.archive} />
          <span>
            حفظ صورة مستقلة لكل صفحة وربطها بصفّ Excel
            <small>
              {networkMode ? (
                'تُحفظ الصور على الخادم. تتطلب روابط Excel تشغيله وتسجيل الدخول.'
              ) : (
                <>
                  تُحفظ الصفحات محليًا في <bdi>outputs/pages</bdi>. أبقِ المجلد في مكانه ليعمل الرابط.
                </>
              )}
            </small>
          </span>
        </label>
        <div className="actions">
          <button type="button" onClick={close}>
            إلغاء
          </button>
          <button className="primary" id="begin" type="submit">
            {manual ? 'بدء المراجعة' : 'بدء الاستخراج'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
