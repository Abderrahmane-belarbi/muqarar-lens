import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyDecision, TYPES, TYPE_OPTIONS, UNCLASSIFIED } from '../shared/decisionTypes.ts';
import { parseRecord, recordFromCrops } from '../shared/records.ts';

const examples = {
  توظيف: ['توظيف عن طريق المسابقة على أساس الشهادات', 'يوظف بصفة متربص'],
  تعيين: ['تعيين في منصب عالٍ', 'تعيّن بالنيابة'],
  ترسيم: ['يرسم في رتبته'],
  ترقية: ['ترقية اختيارية على سبيل التسوية', 'ترقية في الدرجة', 'يرقى في الوظيفة العليا'],
  ترتيب: ['يرتب في الوظيفة العليا'],
  'إعادة ترتيب': ['إعادة ترتيب في الوظيفة العليا', 'يعاد ترتيبه'],
  إدماج: ['الإدماج في الرتبة'],
  'إعادة إدماج': ['إعادة الإدماج بعد الإحالة على الاستيداع', 'يعاد إدماجها بعد انتهاء الانتداب'],
  نقل: ['النقل الإجباري'],
  تكفل: ['التكفل بعد عملية نقل'],
  انتداب: ['إنتداب', 'تجديد الإنتداب', 'إنهاء الانتداب', 'تمديد الإِنْـتِدَاب'],
  استيداع: ['الإحالة على الاستيداع', 'تجديد الإحالة على الإستيداع', 'تمديد الاستيداع'],
  'وضع تحت التصرف': ['يوضع تحت تصرف الإدارة', 'إنهاء الوضع تحت التصرف'],
  'احتساب الخبرة المهنية': ['اعتماد الأقدمية المهنية', 'تحتسب للمعني الخبرة المهنية السابقة'],
  'تعويض الخبرة المهنية': ['مراجعة تعويض الخبرة المهنية'],
  استقالة: ['قبول الإستقالة'],
  تقاعد: ['الإحالة على التقاعد'],
  'إنهاء مهام': ['إنهاء مهام مدير', 'تنهى مهام المعني'],
  'فسخ عقد العمل': ['فسخ عقد عمل', 'يفسخ عقد العمل'],
  شطب: ['الشطب بسبب الوفاة', 'يشطب من تعداد المستخدمين'],
  'عقوبة تأديبية': ['إنذار كتابي', 'التوبيخ', 'تنبيه', 'التنزيل في الرتبة'],
  تعديل: ['تصحيح مقرر التعيين', 'تعديل قرار الترقية في الدرجة', 'تعديل وإتمام مقرر النقل'],
  مصادقة: ['المصادقة على جدول الترقية في الدرجة'],
  إلغاء: ['إلغاء مقرر التعيين', 'يلغى قرار الترقية'],
  عزل: ['العزل بسبب إهمال المنصب'],
  تسريح: ['يسرح المتربص'],
  توقيف: ['التوقيف التحفظي'],
  تكليف: ['التكليف بالنيابة', 'إنهاء التكليف بمهام', 'تجديد التكليف'],
  'تسوية الوضعية الإدارية': ['تسوية الوضعية المهنية', 'تسوى الوضعية المالية'],
  'إحالة على الخدمة الوطنية': ['يوضع في وضعية الخدمة الوطنية'],
  'وضع خارج الإطار': ['تجديد الوضع خارج الإطار'],
  'تمديد فترة التربص': ['تجديد فترة التربص', 'تمدد مدة التربص', 'إخضاع المتربص لفترة تربص أخرى'],
};

test('each action works in a title or as an article fallback without flagging its object', () => {
  assert.deepEqual(TYPES, Object.keys(examples));
  assert.equal(new Set(TYPE_OPTIONS).size, 33);
  for (const [type, phrases] of Object.entries(examples)) {
    for (const phrase of phrases) {
      assert.deepEqual(classifyDecision('مقرر يتضمن ' + phrase, ''), { type }, phrase);
      assert.deepEqual(classifyDecision('مقرر', phrase), { type }, phrase);
    }
  }
});

test('priority, wording and review flags agree for full text and YOLO crops', () => {
  const title = 'مُقَرّر يتضمن ترقية في الدرجة وإعادة ترتيب';
  const article = 'يُرتّب المعني في الوظيفة العليا.';
  const first = 'المادة الأولى: ' + article;
  const next = 'المادة الثانية: يلغى النص السابق.';
  const pdf = parseRecord([title, first, next].join('\n'));
  const crops = recordFromCrops(['', '', title, first, next], []);
  for (const row of [pdf, crops]) {
    assert.deepEqual(row.values.slice(3, 6), [title, 'ترقية', article]);
    assert.match(row.notes.join(' '), /ترقية، إعادة ترتيب/);
  }
  for (const join of [' و', ' و ', '، ', ' ثم ', ' / ']) {
    const result = classifyDecision('مقرر', 'يرقى المعني' + join + 'يعاد ترتيبه');
    assert.match(result.note ?? '', /ترقية، إعادة ترتيب/);
  }
  assert.equal(classifyDecision('مقرر التعيين', 'ينقل من جهة أخرى').type, 'تعيين');
  assert.equal(parseRecord('تعديل مقرر الترقية المادة الأولى: نص').values[4], 'تعديل');
});

test('unknown titles, minutes, missing text and second article references do not invent a type', () => {
  const minutes = parseRecord('محضر اجتماع لجنة الترقية المادة الأولى: يعين المعني');
  assert.equal(minutes.values[4], UNCLASSIFIED);
  assert.match(minutes.notes.join(' '), /محضر اجتماع/);
  const row = parseRecord('مقرر تنظيمي المادة الأولى: ينشر النص المادة الثانية: يلغى مقرر النقل');
  assert.equal(row.values[4], UNCLASSIFIED);
  assert.match(row.notes.join(' '), /نوع المقرر/);
  assert.ok(!recordFromCrops(['', '', '', '', ''], []).values.some(Boolean));
});
