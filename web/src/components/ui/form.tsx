import { forwardRef, useEffect, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import clsx from 'clsx';
import { CalendarDays, Search, X } from 'lucide-react';
import { datePlaceholder, getDateFormat, joinDate, joinMonth } from '@/lib/format';

/** Callers may pass their own width (w-40, w-auto…); only default to full width otherwise. */
const width = (className?: string) => (/(^|\s)!?(w-|min-w-)/.test(className ?? '') ? '' : 'w-full');

const control =
  'rounded-xl border bg-white px-3 text-sm text-ink placeholder:text-ink-muted/70 transition focus:outline-none focus:ring-2 focus:ring-primary-300 focus:border-primary-400 disabled:bg-surface-sunken disabled:text-ink-muted';

/** Form field. Use `group` for button groups / multiple controls so the label doesn't activate the first one. */
export function Field({ label, error, hint, required, children, className, group }: { label?: ReactNode; error?: string; hint?: ReactNode; required?: boolean; children: ReactNode; className?: string; group?: boolean }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className={clsx('block', className)} {...(group ? { role: 'group', 'aria-label': typeof label === 'string' ? label : undefined } : {})}>
      {label && (
        <span className="mb-1.5 block text-xs font-semibold text-ink-soft">
          {label}
          {required && <span className="ms-0.5 text-danger-600">*</span>}
        </span>
      )}
      {children}
      {error ? <span className="mt-1 block text-xs text-danger-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-ink-muted">{hint}</span> : null}
    </Tag>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, invalid, ...rest }, ref) {
  // Dates are typed and shown in the clinic's pattern (Settings → Clinic), not the device's: the browser's own
  // date box follows the computer's language and may show mm/dd/yyyy.
  const { type, ...other } = rest;
  if (type === 'date' || type === 'month') return <DateInput {...other} className={className} invalid={invalid} kind={type as 'date' | 'month'} />;
  if (type === 'datetime-local') return <DateTimeInput {...other} className={className} invalid={invalid} />;
  return <input ref={ref} className={clsx(control, width(className), 'h-10', invalid ? 'border-danger-600' : 'border-line-strong', className)} {...rest} />;
});

const pad2 = (n: number) => String(n).padStart(2, '0');
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate();

/** Text typed in the clinic's pattern → «YYYY-MM-DD» (or «YYYY-MM» for a month); null when not a real date. */
export function parseTypedDate(text: string, kind: 'date' | 'month'): string | null {
  const t = text.trim().replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  const f = getDateFormat();
  let parts = t.split(/[\/\-.\s]+/).filter(Boolean);
  if (parts.length === 1 && /^\d+$/.test(parts[0])) {
    const n = parts[0];
    if (kind === 'month' && n.length === 6) parts = f === 'YMD' ? [n.slice(0, 4), n.slice(4)] : [n.slice(0, 2), n.slice(2)];
    else if (kind === 'date' && n.length === 8) parts = f === 'YMD' ? [n.slice(0, 4), n.slice(4, 6), n.slice(6)] : [n.slice(0, 2), n.slice(2, 4), n.slice(4)];
  }
  if (!parts.every((x) => /^\d+$/.test(x))) return null;
  if (kind === 'month') {
    if (parts.length !== 2) return null;
    const [y, m] = f === 'YMD' ? [parts[0], parts[1]] : [parts[1], parts[0]];
    if (y.length !== 4) return null;
    const mm = Number(m);
    return mm >= 1 && mm <= 12 ? `${y}-${pad2(mm)}` : null;
  }
  if (parts.length !== 3) return null;
  const [y, m, d] = f === 'YMD' ? parts : f === 'MDY' ? [parts[2], parts[0], parts[1]] : [parts[2], parts[1], parts[0]];
  if (y.length !== 4) return null;
  const yy = Number(y), mm = Number(m), dd = Number(d);
  if (yy < 1900 || yy > 2200 || mm < 1 || mm > 12 || dd < 1 || dd > daysIn(yy, mm)) return null;
  return `${yy}-${pad2(mm)}-${pad2(dd)}`;
}
/** «YYYY-MM-DD» / «YYYY-MM» → text in the clinic's pattern. */
const showValue = (v: string, kind: 'date' | 'month') => {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(v);
  if (!m) return '';
  return kind === 'month' ? joinMonth(m[1], m[2]) : m[3] ? joinDate(m[1], m[2], m[3]) : '';
};
/** Callers read `e.target.value` only, like a native input. */
const fakeEvent = (value: string, name?: string) => ({ target: { value, name }, currentTarget: { value, name } }) as unknown as ChangeEvent<HTMLInputElement>;

type DateProps = Omit<InputProps, 'type'> & { kind: 'date' | 'month' };

function DateInput({ kind, value, onChange, min, max, disabled, className, invalid, placeholder, name, onBlur, ...rest }: DateProps) {
  const v = String(value ?? '');
  const [text, setText] = useState(() => showValue(v, kind));
  const [bad, setBad] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const fmt = getDateFormat();
  // A new value from outside (or another pattern) replaces the text, but not while it is the value just typed.
  useEffect(() => { if (parseTypedDate(text, kind) !== v || !v) { setText(showValue(v, kind)); setBad(false); } }, [v, kind, fmt]); // eslint-disable-line react-hooks/exhaustive-deps
  const emit = (nv: string) => onChange?.(fakeEvent(nv, name));
  const outOfRange = (iso: string) => (min && iso < String(min)) || (max && iso > String(max));
  const type = (t: string) => {
    setText(t);
    if (!t.trim()) { setBad(false); if (v) emit(''); return; }
    const iso = parseTypedDate(t, kind);
    if (iso && !outOfRange(iso)) { setBad(false); if (iso !== v) emit(iso); } else setBad(true);
  };
  const open = () => {
    const el = picker.current;
    if (!el || disabled) return;
    try { el.showPicker(); } catch { el.focus(); el.click(); }
  };
  return (
    <div className={clsx('relative', width(className), className)}>
      <input
        {...rest}
        name={name}
        type="text"
        inputMode="numeric"
        dir="ltr"
        autoComplete="off"
        value={text}
        disabled={disabled}
        placeholder={placeholder ?? (kind === 'month' ? (fmt === 'YMD' ? 'yyyy-mm' : 'mm/yyyy') : datePlaceholder())}
        onChange={(e) => type(e.target.value)}
        onBlur={(e) => { setText(showValue(v, kind)); setBad(false); onBlur?.(e); }}
        className={clsx(control, 'h-10 w-full pl-9 text-left tabular-nums', invalid || bad ? 'border-danger-600' : 'border-line-strong')}
      />
      <button type="button" tabIndex={-1} disabled={disabled} onClick={(e) => { e.preventDefault(); open(); }} className="absolute inset-y-0 left-0 flex w-9 items-center justify-center text-ink-muted hover:text-primary-600 disabled:opacity-40" aria-label="calendar">
        <CalendarDays className="h-4 w-4" />
      </button>
      <input ref={picker} type={kind} tabIndex={-1} aria-hidden value={v} min={min} max={max} onChange={(e) => emit(e.target.value)} className="pointer-events-none absolute bottom-0 left-0 h-0 w-0 opacity-0" />
    </div>
  );
}

/** Date in the clinic's pattern + time; the value stays «YYYY-MM-DDTHH:mm». */
function DateTimeInput({ value, onChange, min, max, disabled, className, invalid, name, ...rest }: InputProps) {
  const v = String(value ?? '');
  const [date, time] = [v.slice(0, 10), v.slice(11, 16)];
  const emit = (d: string, t: string) => onChange?.(fakeEvent(d ? `${d}T${t || '00:00'}` : '', name));
  const minD = min ? String(min).slice(0, 10) : undefined, maxD = max ? String(max).slice(0, 10) : undefined;
  return (
    <div className={clsx('flex gap-2', width(className), className)}>
      <DateInput {...rest} kind="date" name={name} value={date} min={minD} max={maxD} disabled={disabled} invalid={invalid} className="min-w-0 flex-1" onChange={(e) => emit(e.target.value, time)} />
      <input type="time" dir="ltr" value={time} disabled={disabled || !date} onChange={(e) => emit(date, e.target.value)} className={clsx(control, 'h-10 w-28 shrink-0', invalid ? 'border-danger-600' : 'border-line-strong')} />
    </div>
  );
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea({ className, invalid, rows = 3, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} className={clsx(control, width(className), 'py-2 leading-relaxed', invalid ? 'border-danger-600' : 'border-line-strong', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean; placeholder?: string }>(function Select(
  { className, invalid, placeholder, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} className={clsx(control, width(className), 'h-10 pe-8', invalid ? 'border-danger-600' : 'border-line-strong', className)} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {children}
    </select>
  );
});

export function Checkbox({ label, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className={clsx('inline-flex cursor-pointer items-center gap-2 text-sm text-ink', className)}>
      <input type="checkbox" className="h-4 w-4 rounded border-line-strong text-primary-600 accent-primary-600" {...rest} />
      {label}
    </label>
  );
}

/** Debounced search box. */
export function SearchInput({ value, onChange, placeholder, delay = 300, className, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; delay?: number; className?: string; autoFocus?: boolean }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    if (v === value) return;
    const id = setTimeout(() => onChange(v), delay);
    return () => clearTimeout(id);
  }, [v, value, onChange, delay]);
  return (
    <div className={clsx('relative', className)}>
      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
      <input value={v} autoFocus={autoFocus} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className={clsx(control, 'w-full h-10 border-line-strong ps-9 pe-8')} />
      {v && (
        <button type="button" onClick={() => { setV(''); onChange(''); }} className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink" aria-label="clear">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** On/off switch for a policy, with a short description of its effect. */
export function Switch({ checked, onChange, label, hint, disabled, className }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean; className?: string }) {
  return (
    <label className={clsx('flex cursor-pointer items-start justify-between gap-3', disabled && 'cursor-not-allowed opacity-70', className)}>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-ink-muted">{hint}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className={clsx('flex h-6 w-11 items-center rounded-full p-0.5 transition peer-focus-visible:ring-2 peer-focus-visible:ring-primary-300', checked ? 'justify-end bg-primary-500' : 'justify-start bg-line-strong')}>
          <span className="h-5 w-5 rounded-full bg-white shadow" />
        </span>
      </span>
    </label>
  );
}
