import type { Entry } from '../processing/types.ts';
import { create } from 'zustand';
import { HEADERS } from '../../shared/records.ts';

export type { Entry };
export function warnings(row: Entry, duplicate: boolean) {
  const notes = row.reviewed ? [] : row.notes.slice();
  const missing = HEADERS.filter((_, i) => !row.values[i].trim());
  if (missing.length) notes.push('حقول فارغة — ' + missing.join('، '));
  if (duplicate) notes.push('رقم القرار وتاريخ التحرير مطابقان لصف آخر في السجل.');
  return notes;
}

export function summarize(rows: Entry[]) {
  const keys = new Map<string, number>();
  const identifiers = rows.map(({ values: [number, date] }) => {
    if (!number.trim() || !date) return '';
    const key = number.trim() + '|' + date;
    keys.set(key, (keys.get(key) ?? 0) + 1);
    return key;
  });
  return rows.map((row, i) => ({
    row,
    index: i,
    notes: warnings(row, (keys.get(identifiers[i]) ?? 0) > 1),
  }));
}
export type RowView = ReturnType<typeof summarize>[number];
type Register = {
  rows: Entry[];
  imported: string;
  dirty: boolean;
  append: (rows: Entry[]) => void;
  save: (row: Entry, previous?: Entry) => void;
  remove: (row: Entry) => void;
  reset: () => void;
};
const empty = { rows: [], imported: '', dirty: false };
export const useRegister = create<Register>((set) => ({
  ...empty,
  append: (added) => set((state) => ({ rows: state.rows.concat(added), dirty: true })),
  save: (row, previous) =>
    set((state) => ({
      dirty: true,
      rows: previous ? state.rows.map((r) => (r === previous ? row : r)) : [...state.rows, row],
    })),
  remove: (row) => set((state) => ({ dirty: true, rows: state.rows.filter((r) => r !== row) })),
  reset: () => set(empty),
}));
