const units = { page: ['صفحة', 'صفحات'], word: ['كلمة', 'كلمات'], character: ['حرف', 'أحرف'] };
export function count(value: number, unit: keyof typeof units) {
  const [singular, plural] = units[unit];
  const last = value % 100;
  return value.toLocaleString('en') + ' ' + (last >= 3 && last <= 10 ? plural : singular);
}

export const preparing = 'تجهيز الصفحة';
export const pageLabel = (page: number, total: number) => 'صفحة ' + page + ' من ' + total;
