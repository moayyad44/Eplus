import i18n from '@/i18n';

const locale = () => (i18n.language === 'en' ? 'en-GB' : 'ar-JO-u-nu-latn');

let currency = { symbol: 'د.أ', decimals: 3 };
export const setCurrency = (c: { symbol: string; decimals: number }) => (currency = c);

export const num = (v: unknown) => (v == null || v === '' ? 0 : Number(v));

export const money = (v: unknown, withSymbol = true) => {
  const s = num(v).toLocaleString('en-US', { minimumFractionDigits: currency.decimals, maximumFractionDigits: currency.decimals });
  return withSymbol ? `${s} ${currency.symbol}` : s;
};

/** Unit cost / unit price: up to 4 decimals (at least the currency's), so quantity × unit comes out right to 3. */
export const unitMoney = (v: unknown, withSymbol = true) => {
  const s = num(v).toLocaleString('en-US', { minimumFractionDigits: currency.decimals, maximumFractionDigits: 4 });
  return withSymbol ? `${s} ${currency.symbol}` : s;
};

export const qty = (v: unknown) => num(v).toLocaleString('en-US', { maximumFractionDigits: 2 });

const d = (v: string | Date) => (typeof v === 'string' ? new Date(v) : v);

/** The clinic's date pattern (Settings → Clinic): DMY = dd/mm/yyyy, MDY = mm/dd/yyyy, YMD = yyyy-mm-dd. Never the device's locale. */
export type DateFormat = 'DMY' | 'MDY' | 'YMD';
const readStored = (): DateFormat => {
  try { const v = localStorage.getItem('dateFormat'); return v === 'MDY' || v === 'YMD' ? v : 'DMY'; } catch { return 'DMY'; }
};
let dateFormat: DateFormat = readStored();
export const getDateFormat = () => dateFormat;
export const setDateFormat = (f?: DateFormat | null) => {
  const v: DateFormat = f === 'MDY' || f === 'YMD' ? f : 'DMY';
  if (v === dateFormat) return;
  dateFormat = v;
  try { localStorage.setItem('dateFormat', v); } catch { /* private mode */ }
};
const p2 = (n: number | string) => String(n).padStart(2, '0');
/** Day, month, year → text in the clinic's pattern. */
export const joinDate = (y: number | string, m: number | string, day: number | string) =>
  dateFormat === 'YMD' ? `${y}-${p2(m)}-${p2(day)}` : dateFormat === 'MDY' ? `${p2(m)}/${p2(day)}/${y}` : `${p2(day)}/${p2(m)}/${y}`;
/** Month and year → text in the clinic's pattern (mm/yyyy or yyyy-mm). */
export const joinMonth = (y: number | string, m: number | string) => (dateFormat === 'YMD' ? `${y}-${p2(m)}` : `${p2(m)}/${y}`);
/** «YYYY-MM-DD» → day and month only (chart axes): dd/mm, mm/dd or mm-dd. */
export const fmtShortDay = (v: string) => {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(v);
  if (!m) return v;
  return dateFormat === 'YMD' ? `${m[1]}-${m[2]}` : dateFormat === 'MDY' ? `${m[1]}/${m[2]}` : `${m[2]}/${m[1]}`;
};
/** Placeholder for typing a date, e.g. «يوم/شهر/سنة». */
export const datePlaceholder = () => (dateFormat === 'YMD' ? 'yyyy-mm-dd' : dateFormat === 'MDY' ? 'mm/dd/yyyy' : 'dd/mm/yyyy');

export const fmtDate = (v?: string | Date | null) => {
  if (!v) return '—';
  const x = d(v);
  return Number.isNaN(x.getTime()) ? '—' : joinDate(x.getFullYear(), x.getMonth() + 1, x.getDate());
};
/** For @db.Date values (stored as UTC midnight), and plain «YYYY-MM-DD» strings. */
export const fmtDay = (v?: string | null) => {
  if (!v) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? joinDate(m[1], m[2], m[3]) : fmtDate(v);
};
export const fmtTime = (v?: string | Date | null) => (v ? d(v).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '—');
export const fmtDateTime = (v?: string | Date | null) => (v ? `${fmtDate(v)} ${fmtTime(v)}` : '—');
export const fmtWeekday = (v: string | Date) => d(v).toLocaleDateString(locale(), { weekday: 'long' });
export const fmtMonth = (v: string | Date) => d(v).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });

/** Minutes elapsed since a timestamp, e.g. waiting time. */
export const minutesSince = (v?: string | null) => (v ? Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 60_000)) : 0);
export const duration = (mins: number) => (mins < 60 ? `${mins} د` : `${Math.floor(mins / 60)} س ${mins % 60} د`);

export const ymd = (dt: Date = new Date()) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
export const addDays = (dt: Date, n: number) => {
  const x = new Date(dt);
  x.setDate(x.getDate() + n);
  return x;
};
export const startOfWeek = (dt: Date) => addDays(new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()), -((dt.getDay() + 1) % 7)); // week starts Saturday
export const toLocalInput = (v?: string | Date | null) => {
  if (!v) return '';
  const x = d(v);
  return `${ymd(x)}T${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
};

/** Normalises text for searching: case-insensitive, and treats أ/إ/آ/ا, ة/ه and ى/ي as the same letter, ignoring tashkeel. */
export const searchKey = (s: string | null | undefined) =>
  (s ?? '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();
/** True when any of the fields contains the query (see searchKey). An empty query matches everything. */
export const textMatch = (q: string, ...fields: (string | null | undefined)[]) => {
  const n = searchKey(q);
  return !n || fields.some((f) => searchKey(f).includes(n));
};
