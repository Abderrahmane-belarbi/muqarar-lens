import type { Boxes } from '../../shared/obb.ts';

export type Entry = {
  values: string[];
  notes: string[];
  linked: boolean;
  reviewed?: boolean;
  prior?: boolean;
  file?: File;
  page?: number;
  seconds?: string;
  imageId?: string;
  signature?: string;
  raw?: string;
  boxes?: Boxes;
  incomplete?: boolean;
  archiveFailed?: boolean;
};

export type Status = (text: string) => void;
export type Progress<T = HTMLCanvasElement> = {
  crops: (parts: (T | null)[], names?: string[]) => void;
  field: (index: number) => void;
  stream: (index: number, text: string) => void;
  values: (values: string[]) => void;
};
export type Display = Progress & { stage: Status; finish: (row: Entry) => void };
