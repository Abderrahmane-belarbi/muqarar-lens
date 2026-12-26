import { normalize } from './arabic.ts';

const months = [
  'جانفي|يناير|jan(?:v(?:ier)?)?',
  'فيفري|فبراير|fev(?:r(?:ier)?)?',
  'مارس|mars?',
  'افريل|ابريل|avr(?:il)?',
  'ماي|مايو|mai',
  'جوان|يونيو|juin',
  'جويليه|يوليو|juil(?:let)?|jul',
  'اوت|اغسطس|aout',
  'سبتمبر|sept?(?:embre)?',
  'اكتوبر|oct(?:obre)?',
  'نوفمبر|nov(?:embre)?',
  'ديسمبر|dec(?:embre)?',
];
const monthNumber = months.map((m) => new RegExp('^(?:' + m + ')$'));
export const datePattern = new RegExp(
  '(?<!\\d)(?:(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})|(\\d{1,2})\\s*(?:[/.-]\\s*(\\d{1,2})\\s*[/.-]|(' +
    months.join('|') +
    ')\\.?\\s*(?:سنه\\s*)?)\\s*(\\d{4}))(?!\\d)',
  'gu',
);

// Indices must refer to the same normalized string as the caller's search.
export function dates(normalized: string) {
  const list = [];
  for (const m of normalized.matchAll(datePattern)) {
    const year = +(m[1] || m[7]);
    const month = +(m[2] || m[5] || monthNumber.findIndex((re) => re.test(m[6])) + 1);
    const day = +(m[3] || m[4]);
    if (year < 1901 || year > 2199 || !month || !day) continue;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1 || date.getUTCFullYear() !== year) continue;
    list.push({
      iso: date.toISOString().slice(0, 10),
      index: m.index,
      end: m.index + m[0].length,
      latin: /[a-z]/.test(m[0]),
    });
  }
  return list;
}

export function dateValue(text: string) {
  const value = normalize(text.trim());
  const found = dates(value)[0];
  return found?.index === 0 && found.end === value.length ? found.iso : '';
}

export function readDates(
  headerDates: ReturnType<typeof dates>,
  body: string,
  notes: string[],
  croppedIssue?: string,
) {
  const text = normalize(body);
  const found = dates(text);
  const issued = [],
    active = [];
  const cue =
    /(?:ابتداء[ا]?|اعتبارا?|انطلاقا?|بدايه|يسري\s*(?:مفعوله|(?:هذا\s*)?(?:المقرر|القرار))?|ساري\s*المفعول)\s*(?:[،,:-]\s*)?(?:من|في|ابتداءا?\s*من)?\s*(?:يوم|تاريخ)?\s*[:.-]?\s*$/;
  for (const d of found) {
    const preceding = text.slice(Math.max(0, d.index - 90), d.index);
    if (cue.test(preceding)) active.push(d.iso);
    else if (
      /(?:حرر|تاريخ التحرير|تاريخ الامضاء|الجزائر\s*في|وقع ب)[^\d]{0,45}$/.test(preceding) ||
      ((d.latin || /[.\n]\s*$/.test(preceding)) && !/(?:مولود|مؤرخ)[^\d]{0,25}$/.test(preceding))
    )
      issued.push(d.iso);
  }
  const above = headerDates.map((d) => d.iso);
  const options = [...new Set(issued.length ? issued : above)];
  const issue = croppedIssue ?? (options.length === 1 ? options[0] : '');
  if (croppedIssue === undefined) {
    if (options.length > 1) notes.push('وُجد أكثر من تاريخ محتمل للتحرير.');
    if (issue && issued.length && above.some((d) => d !== issue))
      notes.push('تاريخ الأسفل يختلف عن تاريخ الأعلى. اعتُمد تاريخ الأسفل.');
    if (issue && !issued.length) notes.push('اعتُمد تاريخ أعلى الصفحة. تحقّق من ختم القرار.');
  }
  const effective = [...new Set(active)];
  const signing = /(?:تاريخ|من|يوم)\s*(?:ال)?(?:امضا(?:ء|ئ)|توقيع)/.test(text);
  const incomplete = /(?:ابتداء|اعتبارا?\s*من|انطلاقا?\s*من|يسري مفعوله\s*من)/.test(text) && !signing;
  if (effective.length > 1 || (!effective.length && incomplete)) {
    notes.push('تعذّر تحديد تاريخ السريان بعد عبارة بدء السريان.');
    return { issue, effective: '', linked: false, retryStamp: !options.length };
  }
  if (!effective.length && !signing && issue)
    notes.push('لم يظهر تاريخ سريان مستقل، فاستُخدم تاريخ التحرير.');
  return {
    issue,
    effective: effective[0] || issue,
    linked: !effective.length,
    retryStamp: !options.length,
  };
}
