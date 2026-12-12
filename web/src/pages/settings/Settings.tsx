import { useWarehouses } from '@/lib/catalogs';
import { NursingPresetsCard } from '@/components/shared/NursingPresets';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { api, type Paged } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { joinDate, money, num, setDateFormat, type DateFormat } from '@/lib/format';
import type { Service } from '@/lib/types';
import type { InvoiceTemplate } from '@/lib/billing';
import { Badge, Button, Card, CardHeader, Checkbox, Dialog, Field, IconButton, Input, PageHeader, PageLoader, Select, Tabs, Textarea, useConfirm } from '@/components/ui';
import { usePermissionCatalog, useRoles } from '../staff/Users';
import { CatalogEditor, type FieldDef, type FilterDef } from './CatalogEditor';
import { Backups } from './Backups';
import { AttendancePolicyCard } from './AttendancePolicy';

type Tab = 'clinic' | 'financial' | 'paymentMethods' | 'templates' | 'services' | 'medical' | 'visitTypes' | 'labTests' | 'diagnoses' | 'drugs' | 'inventory' | 'expenses' | 'shifts' | 'payroll' | 'roles' | 'backups';
type SettingsData = Record<string, Record<string, unknown>>;

export default function Settings() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const general = can('settings.view') || can('settings.manage');
  const payroll = can('attendance.settings.view') || can('attendance.settings.manage');
  // Someone given only the attendance/payroll settings sees that tab alone.
  const keys: Tab[] = [
    ...(general ? (['clinic', 'financial', 'paymentMethods', 'templates', 'services', 'medical', 'visitTypes', 'labTests', 'diagnoses', 'drugs', 'inventory', 'expenses', 'shifts'] as const) : []),
    ...(payroll ? (['payroll'] as const) : []),
    ...(general ? (['roles'] as const) : []),
    ...(can('backups.manage') ? (['backups'] as const) : []),
  ];
  const tab: Tab = keys.find((k) => k === params.get('tab')) ?? keys[0];
  const setTab = (k: Tab) => setParams({ tab: k }, { replace: true });
  return (
    <div>
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
      <Tabs items={keys.map((k) => ({ key: k, label: t(`settings.tabs.${k}`) }))} value={tab} onChange={setTab} className="mb-4 lg:flex-wrap" />
      {tab === 'clinic' && <ClinicTab />}
      {tab === 'financial' && <KeyValueForm settingKey="financial" fields={[['currency', 'text'], ['currencySymbol', 'text'], ['decimals', 'number'], ['defaultTaxRate', 'number'], ['invoicePrefix', 'text'], ['receiptPrefix', 'text'], ['invoiceDueDays', 'number'], ['invoiceFooter', 'textarea'], ['thermalReceipt', 'checkbox'], ['requireVisit', 'checkbox']]} ns="financial" />}
      {tab === 'paymentMethods' && <PaymentMethods />}
      {tab === 'templates' && <Templates />}
      {tab === 'services' && <Services />}
      {tab === 'medical' && (
        <div className="space-y-4">
          <KeyValueForm settingKey="medical" fields={[['defaultAppointmentMinutes', 'number'], ['prescriptionFooter', 'textarea'], ['reportDoctorName', 'text']]} ns="medicalS" />
          <NursingPresetsCard />
        </div>
      )}
      {tab === 'visitTypes' && <VisitTypes />}
      {tab === 'labTests' && <LabTests />}
      {tab === 'diagnoses' && <Diagnoses />}
      {tab === 'drugs' && <Drugs />}
      {tab === 'inventory' && (
        <div className="space-y-4">
          <KeyValueForm settingKey="inventory" fields={[['expiryAlertDays', 'number'], ['defaultMinQuantity', 'number']]} ns="inventoryS" />
          <SaleWarehouse />
          <div className="grid gap-4 lg:grid-cols-2">
            <CatalogEditor path="inventory-categories" title={t('inventory.category')} fields={[{ key: 'name', label: t('settings.fields.name'), required: true }]} columns={[{ key: 'n', header: t('settings.fields.name'), cell: (r) => <b>{String(r.name)}</b> }]} />
            <CatalogEditor path="units" title={t('inventory.unit')} fields={[{ key: 'name', label: t('settings.fields.name'), required: true }, { key: 'symbol', label: t('settings.fields.symbol') }]} columns={[{ key: 'n', header: t('settings.fields.name'), cell: (r) => <b>{String(r.name)}</b> }, { key: 's', header: t('settings.fields.symbol'), cell: (r) => String(r.symbol ?? '') }]} />
          </div>
        </div>
      )}
      {tab === 'expenses' && <CatalogEditor path="expense-categories" account={{ map: 'expenseAccounts', list: 'expenses' }} fields={[{ key: 'name', label: t('settings.fields.name'), required: true }]} columns={[{ key: 'n', header: t('settings.fields.name'), cell: (r) => <b>{String(r.name)}</b> }]} />}
      {tab === 'shifts' && <Shifts />}
      {tab === 'payroll' && <AttendancePolicyCard />}
      {tab === 'roles' && <Roles />}
      {tab === 'backups' && <Backups />}
    </div>
  );
}

function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsData>('/settings') });
}

function KeyValueForm({ settingKey, fields, ns }: { settingKey: string; fields: [string, 'text' | 'number' | 'textarea' | 'checkbox'][]; ns: string }) {
  const { t } = useTranslation();
  const { can, refresh } = useAuth();
  const s = useSettings();
  const [v, setV] = useState<Record<string, unknown>>({});
  const stored = JSON.stringify(s.data?.[settingKey] ?? null);
  useEffect(() => { if (s.data) setV(s.data[settingKey] ?? {}); }, [stored, settingKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useApiMutation(() => api.put(`/settings/${settingKey}`, Object.fromEntries(fields.map(([k, type]) => [k, type === 'number' ? Number(v[k]) : v[k]]))), { invalidate: [['settings']], onSuccess: () => refresh() });
  if (!s.data) return <PageLoader />;
  const editable = can('settings.manage');
  return (
    <Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(([k, type]) => type === 'checkbox' ? (
          <Checkbox key={k} className="sm:col-span-2 lg:col-span-3" label={t(`settings.${ns}.${k}`)} checked={Boolean(v[k])} disabled={!editable} onChange={(e) => setV({ ...v, [k]: e.target.checked })} />
        ) : (
          <Field key={k} label={t(`settings.${ns}.${k}`)} error={save.fieldErrors[k]} className={type === 'textarea' ? 'sm:col-span-2 lg:col-span-3' : ''}>
            {type === 'textarea' ? <Textarea rows={2} value={String(v[k] ?? '')} disabled={!editable} onChange={(e) => setV({ ...v, [k]: e.target.value })} /> : <Input type={type} value={String(v[k] ?? '')} disabled={!editable} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}
          </Field>
        ))}
      </div>
      {editable ? <div className="mt-4 flex justify-end"><Button loading={save.isPending} onClick={() => save.mutate(undefined)}>{t('common.saveChanges')}</Button></div> : <p className="mt-3 text-xs text-ink-muted">{t('settings.noEditPermission')}</p>}
    </Card>
  );
}

function ClinicTab() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [stamp, setStamp] = useState(Date.now());
  const pub = useQuery({ queryKey: ['public-clinic'], queryFn: () => api.get<{ hasLogo: boolean }>('/public/clinic') });
  const upload = async (f: File) => {
    const fd = new FormData();
    fd.append('file', f);
    try {
      await api.upload('/settings/logo', fd);
      toast.success(t('common.saved'));
      setStamp(Date.now());
      qc.invalidateQueries({ queryKey: ['public-clinic'] });
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={t('settings.clinic.logo')} />
        <div className="flex items-center gap-4">
          {pub.data?.hasLogo ? <img src={`/api/public/logo?${stamp}`} alt="" className="h-16 w-auto rounded-lg bg-surface-subtle" /> : <span className="grid h-16 w-16 place-items-center rounded-lg bg-surface-sunken text-xs text-ink-muted">—</span>}
          {can('settings.manage') && (
            <>
              <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              <Button variant="outline" icon={<Upload className="h-4 w-4" />} onClick={() => input.current?.click()}>{t('settings.clinic.uploadLogo')}</Button>
            </>
          )}
        </div>
      </Card>
      <DateFormatCard />
      <KeyValueForm settingKey="clinic" ns="clinic" fields={[['name', 'text'], ['nameEn', 'text'], ['phone', 'text'], ['email', 'text'], ['website', 'text'], ['taxNumber', 'text'], ['address', 'textarea'], ['workingHours', 'textarea'], ['reportFooter', 'textarea']]} />
    </div>
  );
}

/** How dates are shown and typed across the whole system (instead of each computer's own setting). */
function DateFormatCard() {
  const { t } = useTranslation();
  const { can, refresh } = useAuth();
  const s = useSettings();
  const stored = ((s.data?.clinic as { dateFormat?: DateFormat } | undefined)?.dateFormat) ?? 'DMY';
  const [f, setF] = useState<DateFormat>(stored);
  useEffect(() => setF(stored), [stored]);
  const save = useApiMutation(() => api.put('/settings/clinic', { dateFormat: f }), { invalidate: [['settings']], onSuccess: () => { setDateFormat(f); refresh(); } });
  const now = new Date();
  const sample = (x: DateFormat) => { setDateFormat(x); const r = joinDate(now.getFullYear(), now.getMonth() + 1, now.getDate()); setDateFormat(stored); return r; };
  const editable = can('settings.manage');
  return (
    <Card>
      <CardHeader title={t('settings.clinic.dateFormat')} subtitle={t('settings.clinic.dateFormatHint')} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('settings.clinic.dateFormat')} className="w-64">
          <Select value={f} disabled={!editable} onChange={(e) => setF(e.target.value as DateFormat)}>
            {(['DMY', 'MDY', 'YMD'] as const).map((x) => <option key={x} value={x}>{t(`settings.clinic.df.${x}`)} — {sample(x)}</option>)}
          </Select>
        </Field>
        {editable && <Button loading={save.isPending} disabled={f === stored} onClick={() => save.mutate(undefined)}>{t('common.saveChanges')}</Button>}
      </div>
    </Card>
  );
}

function PaymentMethods() {
  const { t } = useTranslation();
  const f: FieldDef[] = [
    { key: 'code', label: t('settings.fields.code'), required: true, dir: 'ltr', lockOnEdit: true },
    { key: 'name', label: t('settings.fields.name'), required: true },
    { key: 'sortOrder', label: t('settings.fields.order'), type: 'number' },
    { key: 'requiresReference', label: t('settings.fields.requiresReference'), type: 'checkbox' },
  ];
  return <CatalogEditor path="payment-methods" account={{ map: 'methodAccounts', list: 'methods', types: ['ASSET'] }} fields={f} columns={[
    { key: 'c', header: t('settings.fields.code'), cell: (r) => <span className="font-mono text-xs">{String(r.code)}</span> },
    { key: 'n', header: t('settings.fields.name'), cell: (r) => <b>{String(r.name)}</b> },
    { key: 'r', header: t('settings.fields.requiresReference'), cell: (r) => (r.requiresReference ? t('common.yes') : t('common.no')) },
  ]} />;
}

const CATS = ['EXAMINATION', 'CONSULTATION', 'PROCEDURE', 'LAB', 'NURSING', 'MEDICATION', 'OTHER'];

function Services() {
  const { t } = useTranslation();
  const items = useQuery({ queryKey: ['inventory', 'lookup-all'], queryFn: () => api.get<Paged<{ id: string; name: string }>>('/inventory/items', { pageSize: 200 }).then((r) => r.items) });
  const f: FieldDef[] = [
    { key: 'code', label: t('settings.fields.code'), required: true, dir: 'ltr' },
    { key: 'name', label: t('settings.fields.name'), required: true },
    { key: 'category', label: t('settings.fields.category'), type: 'select', required: true, options: CATS.map((c) => ({ value: c, label: t(`enum.ServiceCategory.${c}`) })) },
    { key: 'price', label: t('settings.fields.price'), type: 'number', required: true },
    { key: 'taxRate', label: t('settings.fields.taxRate'), type: 'number' },
    { key: 'inventoryItemId', label: t('settings.fields.inventoryItem'), type: 'select', options: (items.data ?? []).map((i) => ({ value: i.id, label: i.name })) },
    { key: 'allowPriceEdit', label: t('settings.fields.allowPriceEdit'), type: 'checkbox' },
    // Insurance defaults for the service (contracts can override them).
    { key: 'insurable', label: t('settings.ins.insurable'), type: 'checkbox', fromApi: (v) => (v == null ? true : Boolean(v)) },
    { key: 'insCoveragePercent', label: t('settings.ins.coveragePercent'), type: 'number' },
    { key: 'insMaxAmount', label: t('settings.ins.maxAmount'), type: 'number' },
    { key: 'insRequiresApproval', label: t('settings.ins.requiresApproval'), type: 'checkbox' },
    { key: 'insRequiresReport', label: t('settings.ins.requiresReport'), type: 'checkbox' },
    { key: 'insNotes', label: t('settings.ins.notes'), wide: true },
  ];
  const filters: FilterDef[] = [
    { key: 'category', label: t('settings.fields.category'), options: CATS.map((c) => ({ value: c, label: t(`enum.ServiceCategory.${c}`) })), match: (r, v) => r.category === v },
    {
      key: 'stock', label: t('settings.fields.inventoryItem'),
      options: [{ value: 'linked', label: t('settings.filter.linked') }, { value: 'unlinked', label: t('settings.filter.unlinked') }],
      match: (r, v) => (v === 'linked') === !!r.inventoryItemId,
    },
    {
      key: 'price', label: t('settings.fields.price'),
      options: [{ value: 'zero', label: t('settings.filter.noPrice') }, { value: 'editable', label: t('settings.filter.editable') }, { value: 'fixed', label: t('settings.filter.fixed') }],
      match: (r, v) => (v === 'zero' ? num(r.price) === 0 : v === 'editable' ? !!r.allowPriceEdit : !r.allowPriceEdit && num(r.price) > 0),
    },
  ];
  return <CatalogEditor path="services" searchable filters={filters} fields={f} columns={[
    { key: 'c', header: t('settings.fields.code'), cell: (r) => <span className="font-mono text-xs">{String(r.code)}</span> },
    { key: 'n', header: t('settings.fields.name'), cell: (r) => <b>{String(r.name)}</b> },
    { key: 'cat', header: t('settings.fields.category'), cell: (r) => <Badge dot={false}>{t(`enum.ServiceCategory.${r.category}`)}</Badge> },
    { key: 'p', header: t('settings.fields.price'), cell: (r) => <b className="tabular-nums">{money(r.price)}</b> },
    { key: 'inv', header: t('settings.fields.inventoryItem'), hideOnMobile: true, cell: (r) => (r.inventoryItem as { name: string } | null)?.name ?? '—' },
    { key: 'ins', header: t('settings.ins.title'), hideOnMobile: true, cell: (r) => (r.insurable === false ? <Badge tone="danger" dot={false}>{t('ins.rules.notCovered')}</Badge> : r.insRequiresApproval ? <Badge tone="warning" dot={false}>{t('ins.rules.requiresApproval')}</Badge> : '—') },
  ]} />;
}

function VisitTypes() {
  const { t } = useTranslation();
  return <CatalogEditor path="visit-types" fields={[
    { key: 'name', label: t('settings.fields.name'), required: true }, { key: 'durationMin', label: t('settings.fields.duration'), type: 'number' },
    { key: 'color', label: t('settings.fields.color'), type: 'color' }, { key: 'sortOrder', label: t('settings.fields.order'), type: 'number' },
  ]} columns={[
    { key: 'n', header: t('settings.fields.name'), cell: (r) => <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: String(r.color ?? '#9dd6f4') }} /><b>{String(r.name)}</b></span> },
    { key: 'd', header: t('settings.fields.duration'), cell: (r) => String(r.durationMin) },
  ]} />;
}

function LabTests() {
  const { t } = useTranslation();
  const services = useQuery({ queryKey: ['catalog', 'services'], queryFn: () => api.get<Service[]>('/settings/services') });
  type P = { name: string; unit?: string; referenceRange?: string };
  const f: FieldDef[] = [
    { key: 'code', label: t('settings.fields.code'), required: true, dir: 'ltr' }, { key: 'name', label: t('settings.fields.name'), required: true },
    { key: 'category', label: t('settings.fields.category') }, { key: 'sampleType', label: t('settings.fields.sampleType') },
    { key: 'unit', label: t('settings.fields.unit'), dir: 'ltr' }, { key: 'referenceRange', label: t('settings.fields.referenceRange'), dir: 'ltr' },
    { key: 'labCost', label: t('settings.lab.labCost'), type: 'number' },
    { key: 'serviceId', label: t('settings.fields.service'), type: 'select', wide: true, options: (services.data ?? []).filter((s) => s.category === 'LAB').map((s) => ({ value: s.id, label: `${s.name} — ${money(s.price)}` })) },
    {
      key: 'parameters', label: t('settings.fields.parameters'), type: 'textarea', dir: 'ltr',
      fromApi: (v) => ((v as P[] | null) ?? []).map((p) => [p.name, p.unit ?? '', p.referenceRange ?? ''].join(' | ')).join('\n'),
      toApi: (v) => { const rows = String(v).split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((x) => x[0]); return rows.length ? rows.map(([name, unit, referenceRange]) => ({ name, unit: unit || undefined, referenceRange: referenceRange || undefined })) : null; },
    },
  ];
  return <><LabPriceImport /><CatalogEditor path="lab-tests" searchable fields={f} columns={[
    { key: 'c', header: t('settings.fields.code'), cell: (r) => <span className="font-mono text-xs">{String(r.code)}</span> },
    { key: 'n', header: t('settings.fields.name'), cell: (r) => <b>{String(r.name)}</b> },
    { key: 'cat', header: t('settings.fields.category'), hideOnMobile: true, cell: (r) => String(r.category ?? '—') },
    { key: 'lc', header: t('settings.lab.labCost'), cell: (r) => (r.labCost == null ? '—' : <span className="tabular-nums">{money(r.labCost)}</span>) },
    { key: 'p', header: t('settings.lab.patientPrice'), cell: (r) => { const s = r.service as { name: string; price: number } | null; return s ? <b className="tabular-nums">{money(s.price)}</b> : '—'; } },
    { key: 'm', header: t('settings.lab.margin'), hideOnMobile: true, cell: (r) => { const s = r.service as { price: number } | null; return s && r.labCost != null ? <span className="tabular-nums text-success-700">{money(num(s.price) - num(r.labCost))}</span> : '—'; } },
    { key: 'pp', header: t('settings.fields.parameters'), hideOnMobile: true, cell: (r) => ((r.parameters as P[] | null)?.length ?? 0) || '—' },
  ]} /></>;
}

/** Splits a CSV line, honouring quoted fields. Accepts comma, semicolon or tab separators (Excel exports). */
function splitCsv(line: string, sep: string) {
  const out: string[] = []; let cur = ''; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted; }
    else if (ch === sep && !quoted) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** Imports the referral lab's price list: name, lab price, [patient price], [category]. */
function LabPriceImport() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [reprice, setReprice] = useState(true);
  const file = useRef<HTMLInputElement>(null);
  const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const sep = l.includes('\t') ? '\t' : l.includes(';') && !l.includes(',') ? ';' : ',';
    const [name, lab, patient, category] = splitCsv(l, sep);
    return { name, labCost: Number(lab), patientPrice: patient ? Number(patient) : null, category: category || null };
  }).filter((r) => r.name && Number.isFinite(r.labCost));
  const imp = useApiMutation(() => api.post<{ created: number; updated: number; repriced: number }>('/settings/lab-tests/import', { rows, updatePatientPrice: reprice }), {
    success: false,
    onSuccess: (r) => { toast.success(t('settings.lab.imported', r)); qc.invalidateQueries({ queryKey: ['catalog'] }); setOpen(false); setText(''); },
  });
  if (!can('settings.manage')) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary-100 bg-primary-50 px-4 py-3">
      <p className="text-sm text-primary-900">{t('settings.lab.formula')}</p>
      <Button size="sm" variant="outline" icon={<Upload className="h-4 w-4" />} onClick={() => setOpen(true)}>{t('settings.lab.import')}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} size="lg" title={t('settings.lab.import')}
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>{t('common.cancel')}</Button><Button disabled={!rows.length} loading={imp.isPending} onClick={() => imp.mutate(undefined)}>{t('settings.lab.importN', { count: rows.length })}</Button></>}>
        <p className="mb-2 text-sm leading-relaxed text-ink-soft">{t('settings.lab.importHint')}</p>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <input ref={file} type="file" accept=".csv,.txt" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
          <Button size="sm" variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => file.current?.click()}>{t('settings.lab.chooseFile')}</Button>
          <span className="text-xs text-ink-muted">{t('settings.lab.orPaste')}</span>
        </div>
        <Textarea rows={8} dir="ltr" value={text} onChange={(e) => setText(e.target.value)} placeholder={'CBC, 2\nTSH, 2.5\nVitamin D Total D3, 6, 14'} />
        <Checkbox className="mt-3" label={t('settings.lab.reprice')} checked={reprice} onChange={(e) => setReprice(e.target.checked)} />
        {rows.length > 0 && (
          <div className="mt-3 max-h-48 overflow-y-auto rounded-xl border border-line text-xs">
            <table className="w-full">
              <thead className="sticky top-0 bg-surface-subtle"><tr><th className="p-1.5 text-start">{t('settings.fields.name')}</th><th className="p-1.5">{t('settings.lab.labCost')}</th><th className="p-1.5">{t('settings.lab.patientPrice')}</th></tr></thead>
              <tbody>{rows.slice(0, 200).map((r, i) => <tr key={i} className="border-t border-line"><td className="p-1.5" dir="auto">{r.name}</td><td className="p-1.5 text-center tabular-nums">{r.labCost}</td><td className="p-1.5 text-center tabular-nums">{r.patientPrice ?? Math.round((r.labCost + 1) * 2 * 1000) / 1000}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function Diagnoses() {
  const { t } = useTranslation();
  return <CatalogEditor path="diagnosis-codes" idKey="code" searchable fields={[
    { key: 'code', label: 'ICD-10', required: true, dir: 'ltr', lockOnEdit: true }, { key: 'name', label: t('settings.fields.name'), required: true, dir: 'ltr' }, { key: 'nameAr', label: t('settings.fields.nameAr') },
  ]} columns={[
    { key: 'c', header: 'ICD-10', cell: (r) => <b className="font-mono" dir="ltr">{String(r.code)}</b> },
    { key: 'n', header: t('settings.fields.name'), cell: (r) => <span dir="ltr">{String(r.name)}</span> },
    { key: 'a', header: t('settings.fields.nameAr'), cell: (r) => String(r.nameAr ?? '') },
  ]} />;
}

function Drugs() {
  const { t } = useTranslation();
  const keys = ['name', 'genericName', 'form', 'strength', 'defaultDose', 'defaultFrequency', 'defaultRoute'];
  return <CatalogEditor path="drugs" searchable fields={keys.map((k) => ({ key: k, label: t(`settings.fields.${k}`), required: k === 'name', dir: ['name', 'genericName', 'strength'].includes(k) ? 'ltr' as const : undefined }))} columns={[
    { key: 'n', header: t('settings.fields.name'), cell: (r) => <b dir="ltr">{String(r.name)}</b> },
    { key: 'g', header: t('settings.fields.genericName'), cell: (r) => <span dir="ltr">{String(r.genericName ?? '')}</span> },
    { key: 'd', header: t('settings.fields.defaultDose'), hideOnMobile: true, cell: (r) => String(r.defaultDose ?? '') },
    { key: 'f', header: t('settings.fields.defaultFrequency'), hideOnMobile: true, cell: (r) => String(r.defaultFrequency ?? '') },
  ]} />;
}

function Shifts() {
  const { t } = useTranslation();
  return <CatalogEditor path="shifts" fields={[
    { key: 'name', label: t('settings.fields.name'), required: true },
    { key: 'type', label: t('settings.fields.type'), type: 'select', required: true, options: ['MORNING', 'EVENING', 'NIGHT', 'CUSTOM'].map((x) => ({ value: x, label: t(`enum.ShiftType.${x}`) })) },
    { key: 'startTime', label: t('settings.fields.startTime'), type: 'time', required: true }, { key: 'endTime', label: t('settings.fields.endTime'), type: 'time', required: true },
    { key: 'color', label: t('settings.fields.color'), type: 'color' },
  ]} columns={[
    { key: 'n', header: t('settings.fields.name'), cell: (r) => <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: String(r.color ?? '#9dd6f4') }} /><b>{String(r.name)}</b></span> },
    { key: 't', header: t('settings.fields.type'), cell: (r) => t(`enum.ShiftType.${r.type}`) },
    { key: 'h', header: t('common.time'), cell: (r) => <span dir="ltr">{String(r.startTime)} – {String(r.endTime)}</span> },
  ]} />;
}

function Templates() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const list = useQuery({ queryKey: ['catalog', 'invoice-templates', 'all'], queryFn: () => api.get<InvoiceTemplate[]>('/settings/invoice-templates', { all: 'true' }) });
  const services = useQuery({ queryKey: ['catalog', 'services'], queryFn: () => api.get<Service[]>('/settings/services') });
  const [edit, setEdit] = useState<{ id?: string; name: string; description: string; isDefault: boolean; isActive: boolean; allowedRoleKeys: string[]; allowedUserIds: string[]; items: { serviceId: string; quantity: number; isMandatory: boolean }[] } | null>(null);
  const [perms, setPerms] = useState(false);
  const roles = useRoles();
  const users = useQuery({ queryKey: ['users', 'lookup', 'all'], queryFn: () => api.get<{ id: string; fullName: string }[]>('/users/lookup'), staleTime: 5 * 60_000 });
  const roleName = (k: string) => roles.data?.find((r) => r.key === k)?.name ?? k;
  const userName = (id: string) => users.data?.find((u) => u.id === id)?.fullName ?? '—';
  const save = useApiMutation(() => (edit!.id ? api.put(`/settings/invoice-templates/${edit!.id}`, edit) : api.post('/settings/invoice-templates', edit)), { invalidate: [['catalog']], onSuccess: () => setEdit(null) });
  const confirm = useConfirm();
  const remove = useApiMutation((id: string) => api.del<{ deleted: boolean }>(`/settings/invoice-templates/${id}`), {
    invalidate: [['catalog']], success: false,
    onSuccess: (r) => (r.deleted ? toast.success(t('settings.deleted')) : toast.info(t('settings.deactivatedInstead'), { duration: 7000 })),
  });
  const editable = can('settings.manage');
  return (
    <div className="space-y-4">
      <p className="rounded-2xl bg-primary-50 px-4 py-3 text-sm text-primary-800">{t('settings.templates.hint')}</p>
      {editable && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ name: '', description: '', isDefault: false, isActive: true, allowedRoleKeys: [], allowedUserIds: [], items: [] })}>{t('settings.templates.new')}</Button>}
      <div className="grid gap-4 lg:grid-cols-2">
        {list.data?.map((tpl) => (
          <Card key={tpl.id} className={tpl.isActive ? '' : 'opacity-50'}>
            <CardHeader
              title={<span className="flex items-center gap-2">{tpl.name}{tpl.isDefault && <Badge tone="primary">{t('settings.templates.isDefault')}</Badge>}</span>}
              subtitle={tpl.description}
              actions={editable && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setEdit({ id: tpl.id, name: tpl.name, description: tpl.description ?? '', isDefault: tpl.isDefault, isActive: tpl.isActive, allowedRoleKeys: tpl.allowedRoleKeys ?? [], allowedUserIds: tpl.allowedUserIds ?? [], items: tpl.items.map((i) => ({ serviceId: i.serviceId, quantity: num(i.quantity), isMandatory: i.isMandatory })) })}>{t('common.edit')}</Button>
                  {!tpl.isDefault && <IconButton size="sm" label={t('common.delete')} onClick={async () => (await confirm({ message: t('settings.deleteConfirm', { name: tpl.name }), danger: true, confirmLabel: t('common.delete') })) && remove.mutate(tpl.id)}><Trash2 className="h-4 w-4 text-danger-600" /></IconButton>}
                </>
              )}
            />
            <p className="mb-2 text-xs text-ink-muted">{t('settings.templates.allowed')}: <b className="text-ink">{tpl.allowedRoleKeys?.length || tpl.allowedUserIds?.length ? [...tpl.allowedRoleKeys.map(roleName), ...tpl.allowedUserIds.map(userName)].join('، ') : t('settings.templates.nobody')}</b></p>
            {tpl.items.length ? (
              <ul className="space-y-1 text-sm">{tpl.items.map((i) => <li key={i.id} className="flex justify-between"><span>{i.service.name} × {num(i.quantity)} {i.isMandatory && <Badge tone="primary" dot={false}>{t('settings.templates.mandatory')}</Badge>}</span><span className="tabular-nums">{money(i.service.price)}</span></li>)}</ul>
            ) : <p className="text-sm text-ink-muted">—</p>}
          </Card>
        ))}
      </div>
      {edit && (
        <Dialog open onClose={() => setEdit(null)} size="lg" title={edit.id ? t('common.edit') : t('settings.templates.new')} footer={<><Button variant="outline" onClick={() => setEdit(null)}>{t('common.cancel')}</Button><Button loading={save.isPending} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
          <div className="space-y-3">
            <Field label={t('settings.templates.name')} required error={save.fieldErrors.name}><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label={t('common.description')}><Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <div className="flex gap-6">
              <Checkbox label={t('settings.templates.isDefault')} checked={edit.isDefault} onChange={(e) => setEdit({ ...edit, isDefault: e.target.checked })} />
              <Checkbox label={t('common.active')} checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-bold">{t('settings.templates.allowed')}</p>
                <p className="text-xs text-ink-muted">{edit.allowedRoleKeys.length || edit.allowedUserIds.length ? [...edit.allowedRoleKeys.map(roleName), ...edit.allowedUserIds.map(userName)].join('، ') : t('settings.templates.nobody')}</p>
              </div>
              <Button size="sm" variant="outline" icon={<ShieldCheck className="h-4 w-4" />} onClick={() => setPerms(true)}>{t('settings.templates.permissions')}</Button>
            </div>
            <p className="text-sm font-bold">{t('settings.templates.items')}</p>
            {edit.items.map((it, i) => (
              <div key={i} className="grid grid-cols-[1fr_90px_auto_auto] items-center gap-2">
                <Select value={it.serviceId} onChange={(e) => setEdit({ ...edit, items: edit.items.map((x, j) => (j === i ? { ...x, serviceId: e.target.value } : x)) })} placeholder={t('common.select')}>
                  {services.data?.map((s) => <option key={s.id} value={s.id}>{s.name} — {money(s.price)}</option>)}
                </Select>
                <Input type="number" min={1} value={it.quantity} onChange={(e) => setEdit({ ...edit, items: edit.items.map((x, j) => (j === i ? { ...x, quantity: Number(e.target.value) } : x)) })} />
                <Checkbox label={t('settings.templates.mandatory')} checked={it.isMandatory} onChange={(e) => setEdit({ ...edit, items: edit.items.map((x, j) => (j === i ? { ...x, isMandatory: e.target.checked } : x)) })} />
                <IconButton label={t('common.remove')} onClick={() => setEdit({ ...edit, items: edit.items.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4 text-danger-600" /></IconButton>
              </div>
            ))}
            <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ ...edit, items: [...edit.items, { serviceId: '', quantity: 1, isMandatory: true }] })}>{t('settings.templates.addItem')}</Button>
          </div>
        </Dialog>
      )}
      {edit && perms && (
        <Dialog open onClose={() => setPerms(false)} title={`${t('settings.templates.permissions')}: ${edit.name || t('settings.templates.new')}`} footer={<Button onClick={() => setPerms(false)}>{t('common.done')}</Button>}>
          <div className="space-y-1">
            <div className="mb-2 flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setEdit({ ...edit, allowedRoleKeys: (roles.data ?? []).filter((r) => r.key !== 'admin').map((r) => r.key) })}>{t('settings.templates.allRoles')}</Button>
              <Button size="sm" variant="ghost" onClick={() => setEdit({ ...edit, allowedRoleKeys: [], allowedUserIds: [] })}>{t('settings.templates.clear')}</Button>
            </div>
              <p className="mb-2 text-xs text-ink-muted">{t('settings.templates.allowedHint')}</p>
              <p className="mb-1 text-xs font-semibold">{t('settings.templates.roles')}</p>
              <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1">
                {roles.data?.filter((r) => r.key !== 'admin').map((r) => (
                  <Checkbox key={r.id} label={r.name} checked={edit.allowedRoleKeys.includes(r.key)} onChange={(e) => setEdit({ ...edit, allowedRoleKeys: e.target.checked ? [...edit.allowedRoleKeys, r.key] : edit.allowedRoleKeys.filter((k) => k !== r.key) })} />
                ))}
              </div>
              <p className="mb-1 text-xs font-semibold">{t('settings.templates.users')}</p>
              <div className="grid max-h-64 gap-y-1 overflow-y-auto rounded-lg border border-line p-2 sm:grid-cols-2">
                {users.data?.map((u) => (
                  <Checkbox key={u.id} label={u.fullName} checked={edit.allowedUserIds.includes(u.id)} onChange={(e) => setEdit({ ...edit, allowedUserIds: e.target.checked ? [...edit.allowedUserIds, u.id] : edit.allowedUserIds.filter((x) => x !== u.id) })} />
                ))}
              </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Roles() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const roles = useRoles();
  const catalog = usePermissionCatalog();
  const [edit, setEdit] = useState<{ id?: string; key: string; name: string; description: string; permissions: string[]; isSystem?: boolean } | null>(null);
  const save = useApiMutation(() => (edit!.id ? api.put(`/roles/${edit!.id}`, edit) : api.post('/roles', edit)), { invalidate: [['roles'], ['me']], onSuccess: () => setEdit(null) });
  const del = useApiMutation((id: string) => api.del(`/roles/${id}`), { invalidate: [['roles']], success: t('common.done') });
  const editable = can('roles.manage');
  const modules = [...new Set(catalog.data?.map((p) => p.module))];
  return (
    <div className="space-y-4">
      {editable && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ key: '', name: '', description: '', permissions: [] })}>{t('settings.roles.new')}</Button>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {roles.data?.map((r) => (
          <Card key={r.id}>
            <CardHeader
              title={<span className="flex items-center gap-2">{r.name}{(r as { isSystem?: boolean }).isSystem && <Badge tone="info" dot={false}>{t('settings.roles.system')}</Badge>}</span>}
              subtitle={`${t('settings.roles.permissionsCount', { count: r.permissions.length })} · ${(r as { userCount?: number }).userCount ?? 0} ${t('settings.roles.users')}`}
              actions={editable && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setEdit({ ...r, description: (r as { description?: string }).description ?? '', isSystem: (r as { isSystem?: boolean }).isSystem })}>{t('common.edit')}</Button>
                  {!(r as { isSystem?: boolean }).isSystem && <IconButton size="sm" label={t('common.delete')} onClick={() => del.mutate(r.id)}><Trash2 className="h-4 w-4 text-danger-600" /></IconButton>}
                </>
              )}
            />
          </Card>
        ))}
      </div>
      {edit && (
        <Dialog open onClose={() => setEdit(null)} size="xl" title={edit.id ? `${t('common.edit')}: ${edit.name}` : t('settings.roles.new')} footer={<><Button variant="outline" onClick={() => setEdit(null)}>{t('common.cancel')}</Button><Button loading={save.isPending} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            {!edit.id && <Field label={t('settings.roles.key')} required error={save.fieldErrors.key}><Input value={edit.key} onChange={(e) => setEdit({ ...edit, key: e.target.value })} dir="ltr" /></Field>}
            <Field label={t('settings.roles.name')} required error={save.fieldErrors.name}><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label={t('settings.roles.description')}><Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {modules.map((m) => {
              const perms = catalog.data!.filter((p) => p.module === m);
              const all = perms.every((p) => edit.permissions.includes(p.key));
              return (
                <div key={m} className="rounded-2xl border border-line p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <b className="text-sm">{t(`settings.modules.${m}`)}</b>
                    <Checkbox label={t('settings.roles.selectAll')} checked={all} onChange={(e) => setEdit({ ...edit, permissions: e.target.checked ? [...new Set([...edit.permissions, ...perms.map((p) => p.key)])] : edit.permissions.filter((k) => !perms.some((p) => p.key === k)) })} />
                  </div>
                  <div className="space-y-1.5">
                    {perms.map((p) => <Checkbox key={p.key} className="w-full" label={<span className="text-xs">{p.description}</span>} checked={edit.permissions.includes(p.key)} onChange={(e) => setEdit({ ...edit, permissions: e.target.checked ? [...edit.permissions, p.key] : edit.permissions.filter((k) => k !== p.key) })} />)}
                  </div>
                </div>
              );
            })}
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** Which warehouse invoices take sold items from. */
function SaleWarehouse() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const s = useSettings();
  const w = useWarehouses();
  const current = (s.data?.inventory as { saleWarehouseId?: string | null } | undefined)?.saleWarehouseId ?? '';
  const save = useApiMutation((id: string) => api.put('/settings/inventory', { saleWarehouseId: id || null }), { invalidate: [['settings'], ['inventory']] });
  if (!s.data) return null;
  return (
    <Card>
      <Field label={t('settings.inventoryS.saleWarehouseId')} className="max-w-md">
        <Select value={current} disabled={!can('settings.manage') || save.isPending} onChange={(e) => save.mutate(e.target.value)}>
          <option value="">{t('settings.inventoryS.saleWarehouseDefault')}</option>
          {w.data?.filter((x) => x.isActive || x.id === current).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
      </Field>
    </Card>
  );
}
