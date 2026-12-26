import { normalize } from './arabic.ts';

// Keys are the canonical labels, in menu order. Patterns use normalized Arabic.
const actions = {
  توظيف: /توظيف|[يت]وظف/,
  تعيين: /تعيين|[يت]عين/,
  ترسيم: /ترسيم|[يت]رسم/,
  ترقية: /ترقيه|[يت]رقي/,
  ترتيب: /ترتيب|[يت]رتب/,
  'إعادة ترتيب': /(?:اعاده|[يت]عاد) (?:ال)?ترتيب(?:ه|ها)?/,
  إدماج: /ادماج|[يت]دمج/,
  'إعادة إدماج': /(?:اعاده|[يت]عاد) (?:ال)?ادماج(?:ه|ها)?/,
  نقل: /نقل|[يت]نقل/,
  تكفل: /تكفل|[يت]تكفل/,
  انتداب: /انتداب(?:ه|ها)?|[يت]نتدب/,
  استيداع: /استيداع/,
  'وضع تحت التصرف': /(?:وضع )?تحت (?:ال)?تصرف/,
  'احتساب الخبرة المهنية':
    /(?:احتساب|[يت]حتسب|اعتماد) (?:ال)?(?:خبره|اقدميه)|[يت]حتسب(?= .{1,100} (?:ال)?خبره)/,
  'تعويض الخبرة المهنية': /تعويض (?:ال)?خبره/,
  استقالة: /استقاله|[يت]ستقيل/,
  تقاعد: /تقاعد/,
  'إنهاء مهام': /(?:انهاء|[يت]نهي|انهي|تنهيه) ?(?:ال)?مهام/,
  'فسخ عقد العمل': /(?:فسخ|[يت]فسخ) (?:ال)?عقد(?:ه|ها)?/,
  شطب: /شطب|[يت]شطب/,
  'عقوبة تأديبية': /عقوبه (?:ال)?تاديبيه|تنبيه|انذار|توبيخ|تنزيل|[يت]وبخ|[يت]نذر/,
  تعديل: /تعديل|تصحيح|تعديلي|تصحيحي|[يت]عدل|[يت]صحح/,
  مصادقة: /مصادقه|[يت]صادق/,
  إلغاء: /الغاء|[يت]لغي/,
  عزل: /عزل|[يت]عزل/,
  تسريح: /تسريح|[يت]سرح/,
  توقيف: /توقيف|[يت]وقف/,
  تكليف: /تكليف(?:ه|ها)?|[يت]كلف/,
  'تسوية الوضعية الإدارية': /(?:تسويه|[يت]سوي) (?:ال)?وضعيه/,
  'إحالة على الخدمة الوطنية': /(?:احاله علي )?(?:ال)?خدمه (?:ال)?وطنيه/,
  'وضع خارج الإطار': /(?:وضع )?خارج (?:ال)?اطار/,
  'تمديد فترة التربص':
    /(?:تمديد|تجديد|[يت]مدد|[يت]جدد) (?:فتره |مده )?(?:ال)?تربص(?:ه|ها)?|تربص (?:اخري?|ثان(?:ي|يه)?|اضافيه?)/,
};

export const TYPES = Object.keys(actions);
export const UNCLASSIFIED = 'غير مصنف';
export const TYPE_OPTIONS = [...TYPES, UNCLASSIFIED];

export function searchKey(text: string) {
  return normalize(text.normalize('NFKC'))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Match whole words with Arabic prefixes. Capture a conjunction only when
// it directly introduces another action, not a reason or a quoted decision.
const rules = Object.entries(actions).map(([type, pattern]) => ({
  type,
  pattern: new RegExp('(?:^| )(و ?|ثم )?(?:[بف]?ال|لل|[بف])?(?:' + pattern.source + ')(?= |$)'),
}));

function findActions(text: string) {
  const key = searchKey(text.replace(/[،,؛;+/]/g, ' و '));
  if (!key) return [];
  const matches = [];
  for (const { type, pattern } of rules) {
    const hit = pattern.exec(key);
    if (hit) matches.push({ type, index: hit.index, joined: !!hit[1] });
  }
  // The governing action precedes its object, e.g. تعديل مقرر الترقية.
  return matches
    .sort((a, b) => a.index - b.index)
    .filter((match, i) => i === 0 || match.joined)
    .map((match) => match.type);
}

export function classifyDecision(title: string, article: string) {
  if (/^(?:ال)?محضر (?:اجتماع|جلسه)/.test(searchKey(title || article))) {
    return { type: UNCLASSIFIED, note: 'يبدو أن الوثيقة محضر اجتماع. تحقّق منها قبل اعتماد الصف.' };
  }
  const titles = findActions(title);
  const body = findActions(article);
  const type = titles[0] ?? body[0];
  if (!type) return { type: UNCLASSIFIED, note: 'تعذّر تحديد نوع المقرر. اختر النوع يدويًا.' };
  const compound = titles.length > 1 ? titles : body;
  if (compound.length > 1) {
    return {
      type,
      note: 'ورد أكثر من إجراء في المقرر (' + compound.join('، ') + '). راجع النوع المختار.',
    };
  }
  return { type };
}
