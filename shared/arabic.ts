export const marks = /[ًٌٍَُِّْٰـ]/g;
export const cleanText = (text: string) => text.replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();

export function normalize(text: string) {
  return text
    .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(marks, '')
    .replace(/[éèê]/gi, 'e')
    .toLowerCase();
}

// Arabic combining marks disappear in the search text, but must stay in the exported original.
export function originalIndex(text: string, offset: number) {
  for (const mark of text.matchAll(marks)) {
    if (mark.index > offset) break;
    offset++;
  }
  return offset;
}
