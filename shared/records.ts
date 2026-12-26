import { cleanText, normalize, marks, originalIndex } from './arabic.ts';
import { dates, dateValue, datePattern, readDates } from './dates.ts';

export const HEADERS = [
  'رقم القرار',
  'تاريخ التحرير',
  'تاريخ السريان',
  'عنوان المقرر',
  'نوع المقرر',
  'المادة الأولى',
  'الاسم الكامل',
];
export const TYPES = [
  'ترقية',
  'ترتيب',
  'إدماج',
  'نقل',
  'إستقالة',
  'تقاعد',
  'إنتداب',
  'تعيين',
  'إنهاء مهام',
];
export const CROP_LABELS = [HEADERS[0], HEADERS[1], HEADERS[3], HEADERS[5], 'المواد الأخرى'];
export const emptyValues = () => HEADERS.map(() => '');

const typeRules: [number, RegExp][] = [
  [8, /(?:انهاء|تنهي|انهي|تنهيه|ينهي)\s*(?:ال)?مهام/],
  [4, /استقال|يستقيل/],
  [5, /تقاعد/],
  [6, /انتداب|ينتدب|تنتدب/],
  [0, /ترقيه|(?:^|\s)[يت]رقي(?:\s|$)/],
  [1, /ترتيب|(?:^|\s)[يت]رتب/],
  [2, /ادماج|(?:^|\s)[يت]دمج/],
  [3, /(?:^|\s)(?:ال|ب|[يت])?نقل/],
  [7, /تعيين|(?:^|\s)[يت]عين/],
];
function category(text: string) {
  const t = normalize(text).replace(/[:،.]/g, ' ');
  const rule = typeRules.find(([, re]) => re.test(t));
  return rule ? TYPES[rule[0]] : '';
}

function personName(article: string) {
  const marker = /(?:^|[\s:،])(?:السيد[ةه]?|المعني[ةه]?)\s*[:\-،]?\s+/gu;
  for (const match of article.matchAll(marker)) {
    const tail = article
      .slice(match.index + match[0].length)
      .replace(/\s+/gu, ' ')
      .trim();
    const name = tail
      .split(
        /[,،.؛:()\/\d٠-٩]|(?:\s+)(?:في|بصفة|بصفته|بصفتها|برتب[ةه]|رتب[ةه]|من|[إا]لى|على|لشغل|المولود[ةه]?|بوظيفة|بمنصب|بمديرية|[إا]بتداء[اًا]?|[إا]عتبار[اًا]?|المعين[ةه]?|الذي|التي|مدير[ةه]?|رئيس[ةه]?|المكلف[ةه]?|بمهام|بقسم|الموظف[ةه]?|بموجب|بالتكليف|الحاصل[ةه]?)(?=\s|$)/u,
      )[0]
      .trim();
    if (/^(?:الوزير|وزير|مدير|المدير|رئيس|الأمين|الامين|المعني|السيد)/.test(name)) continue;
    if (/^[\p{L}\p{M}' -]+$/u.test(name) && name.split(' ').length <= 7) return name;
  }
  return '';
}

function readHeader(header: string, isolated: boolean, notes: string[]) {
  // OCR sometimes separates individual digits on the enlarged stamp line.
  if (isolated) header = header.replace(/^(\s*\d{2,8}\s+)([0-3])\s+(\d)(?=\s*[a-zA-Z])/, '$1$2$3');
  // Stamps can be transcribed after the minister's line in a flat OCR stream.
  const minister = header.search(/[إا]ن\s+وزير/);
  const afterMinister = minister < 0 ? '' : header.slice(minister);
  if (minister >= 0) header = header.slice(0, minister).trim();
  const key = normalize(header);
  const start = key.search(/مستخرج\s+من|(?:ال)?مقرر|(?:ال)?قرار/);
  const main = start < 0 ? '' : header.slice(start);
  const label = normalize(main);
  const extract = /مستخرج|الجماعي/.test(label);
  const explicit =
    !extract &&
    key.match(
      /(?:رقم\s+ال(?:مقرر|قرار)\s*[:.،-]?\s*|(?:مقرر|قرار)\s*(?:وزاري\s*)?(?:رقم\s*[:.،-]?\s*|عدد\s*|(?=\d)))(\d{1,8})(?!\d)/,
    );
  const prefix = start < 0 ? header : header.slice(0, start);
  // An extract often quotes another decision and another date in its title.
  // Neither is the stamp of the extract itself.
  const candidates = dates(key).filter(
    (d) =>
      start < 0 ||
      d.index < start ||
      (d.latin && !/مؤرخ\s*(?:في)?\s*$/.test(key.slice(0, d.index))) ||
      (!extract &&
        /(?:مؤرخ|بتاريخ|حرر|تاريخ التحرير|في)\s*(?:في\s*)?[:.-]?\s*$/.test(key.slice(0, d.index))),
  );
  candidates.push(...dates(normalize(afterMinister)));
  let digits = '';
  const stamp = normalize(prefix)
    .replace(datePattern, ' ')
    .match(/^\s*[-.:،]?\s*(\d(?:\s?\d){0,7})(?!\d)/);
  if (isolated && stamp) digits = stamp[1].replace(/\s/g, '');
  if (!digits && explicit) digits = explicit[1];
  const endNumber =
    !explicit &&
    label
      .replace(datePattern, (m) => ' '.repeat(m.length))
      .trimEnd()
      .match(/(?<!رقم)\s+(\d{2,7})$/);
  const extra: string[] =
    normalize(prefix + ' ' + afterMinister)
      .replace(datePattern, ' ')
      .match(/(?<!\d)\d{1,8}(?!\d)/g) || [];
  if (endNumber) extra.push(endNumber[1]);
  if (!digits && extra.length === 1) digits = extra[0];
  if (!digits && extra.length > 1) notes.push('توجد عدة أرقام في أعلى الصفحة.');
  let title =
    main ||
    header
      .split('\n')
      .filter((s) => category(s))
      .at(-1) ||
    '';
  if (main && endNumber) title = title.slice(0, endNumber.index);
  title = title
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^(مقرر|قرار)\s+رقم\s+(?:ال)?م[ؤو]رخ\s+في\s+(?=يتضمن)/u, '$1 ')
    .replace(/^.*?عنوان (?:المقرر|القرار)\s*[:.-]?\s*/u, '');
  return { number: digits, title, candidates };
}

// Match just the heading on a normalized copy and slice the original to keep
// spelling, diacritics and any internal references to the first article.
export function articleBody(value: string) {
  const text = cleanText(value);
  const heading = normalize(text).match(/^الماده\s*[:\-]?\s*(?:ال)?اولي(?=$|[\s:：.،؛\-–—])/u);
  if (!heading) return text;
  const offset = originalIndex(text, heading[0].length);
  return text.slice(offset).replace(/^[\s:：.،؛\-–—]+/u, '');
}

function buildRecord(
  number: string,
  title: string,
  article: string,
  time: ReturnType<typeof readDates>,
  notes: string[],
) {
  const name = personName(article);
  if (name && !name.includes(' ')) notes.push('قد يكون الاسم غير مكتمل.');
  const kind = category(title) || category(article);
  const values = [number, time.issue, time.effective, title, kind, articleBody(article), name];
  return { values, notes, linked: time.linked };
}

// Only the isolated number and date may populate those columns. Titles often
// refer to a different collective decision, and articles can cite older dates.
export function recordFromCrops(
  parts: string[],
  boxes: ReadonlyArray<{ box: number[]; confidence?: number; uncertain?: boolean } | null>,
) {
  const [num, stamp, title, article, second] = parts.map(cleanText);
  const notes: string[] = [];
  const number =
    normalize(num)
      .match(/^[^\d]*?(\d(?:\s*\d){0,7})[^\d]*$/)?.[1]
      .replace(/\s/g, '') || '';
  let formatted = normalize(stamp)
    .replace(/^[^\d]+|[^\d]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  formatted = formatted
    .replace(/^(\d)\s+(\d)(?=\s*[a-z\u0621-\u064a])/, '$1$2')
    .replace(/^(\d{4})\s+([a-z\u0621-\u064a]+\.?)\s+(\d{1,2})$/, '$3 $2 $1');
  const issue = dateValue(formatted);
  const single = /ماده\s*(?:وحيده|فريده)/.test(normalize(article));
  boxes.forEach((p, i) => {
    if (!p && !(i === 4 && single)) notes.push('لم يحدّد YOLO موضع ' + CROP_LABELS[i] + '.');
    else if (p && (p.uncertain || (p.confidence ?? 1) < 0.45))
      notes.push('تحقّق من موضع ' + CROP_LABELS[i] + '.');
    else if (p && !parts[i].trim()) notes.push('تعذّرت قراءة ' + CROP_LABELS[i] + '.');
  });
  if (stamp && !issue) notes.push('راجع التاريخ في الختم الأصلي.');
  if (issue && boxes[1] && boxes[1].box[1] < 0.5)
    notes.push('استُخدم ختم أعلى الصفحة. راجع تاريخ التحرير.');
  if (num && !number) notes.push('راجع الأرقام المكتوبة في موضع رقم القرار.');
  const time = readDates([], article + '\n' + second, notes, issue);
  return buildRecord(number, title.replace(/\s+/g, ' '), article, time, notes);
}

export function parseRecord(raw: string, { isolated = false, uncertain = false, ocr = false } = {}) {
  const notes: string[] = [];
  const text = cleanText(raw);
  // Locate both boundaries before removing a redundant first-article heading.
  const key = normalize(text);
  const first = key.search(/الماده\s*[:\-]?\s*(?:(?:ال)?اولي|0?1(?!\d))/);
  const cut = first < 0 ? text.length : originalIndex(text, first);
  const header = text
    .slice(0, cut)
    .split(/(?:بمقتض[ىي]|بناء\s+عل[ىي]|(?:^|\s)يـ*قـ*رر(?:\s|$))/u)[0]
    .replace(marks, '')
    .trim();
  const body = text.slice(cut);
  const second =
    first < 0
      ? -1
      : key
          .slice(first)
          .search(/الماده\s*[:\-]?\s*(?:(?:ال)?ثانيه|0?2(?!\d)|الثالثه)|حرر\s+(?:ب|في)|عن\s+وزير/);
  const article = second < 0 ? body.trim() : text.slice(cut, originalIndex(text, first + second)).trim();
  const top = readHeader(header, isolated, notes);
  const time = readDates(top.candidates, body, notes);
  if (uncertain || (ocr && top.number && !isolated)) notes.push('تحقّق من قراءة رقم القرار في الأصل.');
  if (article && second < 0) notes.push('لم تظهر حدود المادة الثانية. راجع نهاية المادة الأولى.');
  return { ...buildRecord(top.number, top.title, article, time, notes), retryStamp: time.retryStamp };
}
