export type OfficePerson = {
  key: string;
  name: string;
  role: string;
  additionalRoles?: string[];
  disabled?: boolean;
  plannedStart?: string;
  unscheduled?: boolean;
};
export type OfficeSnapshot = {
  user: { id: string; name: string; role: string };
  people: OfficePerson[];
  days: Record<string, { entries: OfficePerson[]; closed?: boolean }>;
  now: number;
  workDate: string;
};
export type OfficeRow = {
  id: string;
  date: string;
  sourceRow: number | null;
  inTime: string;
  outTime: string;
  note: string;
  amount?: number | null;
  minutes?: number | null;
  noWork?: boolean;
  duplicate?: boolean;
  overlap?: boolean;
  excludeDuplicate?: boolean;
  status?: string;
  label?: string;
  missingIn?: boolean;
  missingOut?: boolean;
  plannedStart?: string;
  changed?: boolean;
  appFilled?: ('inTime' | 'outTime')[];
  added?: boolean;
  original: { inTime: string; outTime: string; note: string };
};
export type OfficeDocument = {
  id: string;
  sourceId: string;
  filename: string;
  sheetName: string;
  sheetId: number;
  mappingKey: string;
  employeeName: string;
  hourlyRate: number | null;
  originalRate: number | null;
  rateAddress?: string | null;
  recognized: boolean;
  hidden?: boolean;
  synthetic?: boolean;
  person?: OfficePerson | null;
  mapping: Record<string, any>;
  columns: { value: number; label: string }[];
  preview: string[][];
  warnings: string[];
  rows: OfficeRow[];
};
export type OfficeEdits = Record<
  string,
  Partial<Pick<OfficeRow, 'inTime' | 'outTime' | 'note' | 'noWork' | 'excludeDuplicate'>> & {
    value?: number | null;
  }
>;
