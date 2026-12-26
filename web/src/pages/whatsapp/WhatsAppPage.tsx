import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Ban, CheckCheck, CheckCircle2, Clock, Copy, Eye, RefreshCw, Save, Send, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation, usePagedList } from '@/lib/hooks';
import { fmtDateTime } from '@/lib/format';
import { Badge, Button, Card, CardHeader, DataTable, Dialog, Field, Input, PageHeader, PageLoader, Pagination, SearchInput, Select, StatCard, Switch, Tabs, Textarea, type Tone } from '@/components/ui';

type Tab = 'messages' | 'settings';
type Status = 'PENDING' | 'SENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'CANCELLED' | 'SKIPPED';
const TONE: Record<Status, Tone> = { PENDING: 'warning', SENDING: 'info', SENT: 'info', DELIVERED: 'primary', READ: 'success', FAILED: 'danger', CANCELLED: 'neutral', SKIPPED: 'neutral' };

interface WaStatus { enabled: boolean; engineConnected: boolean; keysEntered: boolean; inWindow: boolean; ready: boolean; last30Days: Partial<Record<Status, number>> }

export default function WhatsAppPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tabs: Tab[] = [...(can('whatsapp.view') ? (['messages'] as const) : []), ...(can('whatsapp.settings') ? (['settings'] as const) : [])];
  const tab = tabs.find((k) => k === params.get('tab')) ?? tabs[0];
  const status = useQuery({ queryKey: ['whatsapp', 'status'], queryFn: () => api.get<WaStatus>('/whatsapp/status'), refetchInterval: 30_000 });
  return (
    <div>
      <PageHeader title={t('wa.title')} subtitle={t('wa.subtitle')} />
      {status.data && <Readiness s={status.data} />}
      {tabs.length > 1 && <Tabs items={tabs.map((k) => ({ key: k, label: t(`wa.tabs.${k}`) }))} value={tab} onChange={(k) => setParams({ tab: k }, { replace: true })} className="mb-4" />}
      {tab === 'messages' && <Messages status={status.data} />}
      {tab === 'settings' && <SettingsTab />}
    </div>
  );
}

/** What is still missing before messages actually go out. */
function Readiness({ s }: { s: WaStatus }) {
  const { t } = useTranslation();
  if (s.ready) return null;
  const steps = [
    { ok: s.engineConnected, label: t('wa.ready.engine') },
    { ok: s.keysEntered, label: t('wa.ready.keys') },
    { ok: s.enabled, label: t('wa.ready.enabled') },
  ];
  return (
    <div className="mb-4 rounded-2xl border border-warning-200 bg-warning-50 px-4 py-3 text-sm text-warning-900">
      <p className="mb-2 flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" />{t('wa.ready.title')}</p>
      <ul className="space-y-1">
        {steps.map((x) => (
          <li key={x.label} className="flex items-center gap-2">
            {x.ok ? <CheckCircle2 className="h-4 w-4 text-success-600" /> : <XCircle className="h-4 w-4 text-danger-500" />}
            <span className={clsx(x.ok && 'text-ink-muted line-through')}>{x.label}</span>
          </li>
        ))}
      </ul>
      {(!s.engineConnected || !s.keysEntered) && <p className="mt-2 text-xs">{t('wa.ready.where')} <a className="font-semibold underline" href="/growth/connections" target="_blank" rel="noreferrer">{t('wa.ready.connections')}</a></p>}
    </div>
  );
}

// ───────────── Message log ─────────────

interface Row {
  id: string; kind: string; category: string; phone: string | null; body: string; status: Status; error: string | null; attempts: number;
  createdAt: string; sentAt: string | null; deliveredAt: string | null; readAt: string | null; nextAttemptAt: string;
  patient: { id: string; fullName: string; fileNumber: string } | null; invoice: { id: string; invoiceNumber: string | null } | null;
}

function Messages({ status }: { status?: WaStatus }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [params] = useSearchParams();
  const list = usePagedList<Row, { status?: string; kind?: string }>('wa-messages', '/whatsapp/messages', { filters: { status: params.get('status') ?? undefined } });
  const [view, setView] = useState<Row | null>(null);
  const retry = useApiMutation((id: string) => api.post(`/whatsapp/messages/${id}/retry`), { invalidate: [['wa-messages'], ['whatsapp']], success: t('wa.log.retried') });
  const cancel = useApiMutation((id: string) => api.post(`/whatsapp/messages/${id}/cancel`), { invalidate: [['wa-messages'], ['whatsapp']], success: t('wa.log.cancelled') });
  const c = status?.last30Days ?? {};
  const filterBy = (s?: string) => list.setFilters({ ...list.filters, status: s });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t('wa.log.cards.sent')} value={(c.SENT ?? 0) + (c.DELIVERED ?? 0) + (c.READ ?? 0)} tone="success" icon={<CheckCheck className="h-5 w-5" />} hint={t('wa.log.cards.read', { n: c.READ ?? 0 })} onClick={() => filterBy(undefined)} />
        <StatCard label={t('wa.log.cards.pending')} value={(c.PENDING ?? 0) + (c.SENDING ?? 0)} tone="warning" icon={<Clock className="h-5 w-5" />} onClick={() => filterBy('PENDING')} />
        <StatCard label={t('wa.log.cards.failed')} value={c.FAILED ?? 0} tone="danger" icon={<XCircle className="h-5 w-5" />} onClick={() => filterBy('FAILED')} />
        <StatCard label={t('wa.log.cards.skipped')} value={c.SKIPPED ?? 0} tone="primary" icon={<Ban className="h-5 w-5" />} onClick={() => filterBy('SKIPPED')} />
      </div>
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <SearchInput value={list.q} onChange={list.setSearch} placeholder={t('wa.log.search')} className="w-full sm:w-72" />
          <Select value={list.filters.status ?? ''} onChange={(e) => filterBy(e.target.value || undefined)} className="w-auto">
            <option value="">{t('common.status')}: {t('common.all')}</option>
            {(Object.keys(TONE) as Status[]).map((s) => <option key={s} value={s}>{t(`wa.status.${s}`)}</option>)}
          </Select>
          <Select value={list.filters.kind ?? ''} onChange={(e) => list.setFilters({ ...list.filters, kind: e.target.value || undefined })} className="w-auto">
            <option value="">{t('common.type')}: {t('common.all')}</option>
            {['INVOICE_THANKS', 'TEST'].map((k) => <option key={k} value={k}>{t(`wa.kind.${k}`)}</option>)}
          </Select>
          <span className="ms-auto text-xs text-ink-muted">{t('wa.log.last30')}</span>
        </div>
        <DataTable
          rows={list.data?.items}
          loading={list.query.isFetching}
          error={list.query.error}
          rowKey={(r) => r.id}
          empty={<p className="py-6 text-center text-sm text-ink-muted">{t('wa.log.empty')}</p>}
          columns={[
            { key: 'p', header: t('wa.log.patient'), cell: (r) => r.patient ? <Link to={`/patients/${r.patient.id}`} className="font-semibold hover:text-primary-700">{r.patient.fullName}<span className="block text-xs font-normal text-ink-muted" dir="ltr">{r.phone ? `+${r.phone}` : '—'}</span></Link> : <span className="text-xs" dir="ltr">{r.phone ? `+${r.phone}` : '—'}</span> },
            { key: 'k', header: t('common.type'), cell: (r) => <span className="text-xs">{t(`wa.kind.${r.kind}`)}{r.invoice && <Link to={`/billing/invoices/${r.invoice.id}`} className="block font-mono text-ink-muted hover:text-primary-700">{r.invoice.invoiceNumber}</Link>}</span> },
            { key: 's', header: t('common.status'), cell: (r) => <span><Badge tone={TONE[r.status]} dot={false}>{t(`wa.status.${r.status}`)}</Badge>{r.error && <span className="mt-1 block max-w-[280px] text-[11px] text-danger-700">{r.error}</span>}{r.status === 'PENDING' && r.attempts > 0 && <span className="mt-1 block text-[11px] text-ink-muted">{t('wa.log.nextTry', { at: fmtDateTime(r.nextAttemptAt) })}</span>}</span> },
            { key: 't', header: t('wa.log.when'), hideOnMobile: true, cell: (r) => <span className="text-xs">{fmtDateTime(r.sentAt ?? r.createdAt)}{r.readAt ? <span className="block text-success-700">{t('wa.log.readAt', { at: fmtDateTime(r.readAt) })}</span> : r.deliveredAt && <span className="block text-primary-700">{t('wa.log.deliveredAt', { at: fmtDateTime(r.deliveredAt) })}</span>}</span> },
            {
              key: 'x', header: '', cell: (r) => (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setView(r)}>{t('wa.log.view')}</Button>
                  {can('whatsapp.send') && (r.status === 'FAILED' || r.status === 'SKIPPED') && r.kind !== 'TEST' && <Button size="sm" variant="ghost" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={retry.isPending && retry.variables === r.id} onClick={() => retry.mutate(r.id)}>{t('wa.log.retry')}</Button>}
                  {can('whatsapp.send') && r.status === 'PENDING' && <Button size="sm" variant="ghost" icon={<Ban className="h-3.5 w-3.5" />} loading={cancel.isPending && cancel.variables === r.id} onClick={() => cancel.mutate(r.id)}>{t('common.cancel')}</Button>}
                </div>
              ),
            },
          ]}
        />
        {list.data && <Pagination page={list.page} pageCount={list.data.pageCount} total={list.data.total} pageSize={list.pageSize} onPage={list.setPage} />}
      </Card>
      <Dialog open={!!view} onClose={() => setView(null)} title={view?.patient?.fullName ?? t('wa.log.view')} subtitle={view?.phone ? `+${view.phone}` : undefined}>
        {view && <Bubble text={view.body} />}
      </Dialog>
    </div>
  );
}

/** The message the way it looks on the patient's phone. */
function Bubble({ text }: { text: string }) {
  return (
    <div className="rounded-2xl bg-[#efeae2] p-4">
      <div className="ms-auto max-w-[92%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-white px-3.5 py-2.5 text-sm leading-relaxed text-ink shadow-sm" dir="auto">{text}</div>
    </div>
  );
}

// ───────────── Settings ─────────────

interface Settings {
  enabled: boolean; reviewUrl: string; sendFrom: string; sendTo: string;
  invoice: { enabled: boolean; templateName: string; language: string; text: string; delayMinutes: number };
}
interface TemplateView { key: string; name: string; language: string; category: string; metaBody: string; variables: string[]; examples: string[]; problems: string[]; preview: string }
interface SettingsResp { settings: Settings; templates: TemplateView[]; variables: string[] }

const EXAMPLE: Record<string, string> = { patient_name: 'أحمد', clinic_name: 'EmergencyPlus', birthday: '15/03/1990', last_visit: '10/12/2026', invoice_number: 'INV-000123' };

function SettingsTab() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['whatsapp', 'settings'], queryFn: () => api.get<SettingsResp>('/whatsapp/settings') });
  const [v, setV] = useState<Settings | null>(null);
  useEffect(() => { if (q.data && !v) setV(q.data.settings); }, [q.data, v]);
  const save = useApiMutation((body: Settings) => api.put<SettingsResp>('/whatsapp/settings', body), {
    invalidate: [['whatsapp']], success: t('common.saved'), onSuccess: (r) => setV(r.settings),
  });
  const [testPhone, setTestPhone] = useState('');
  const test = useApiMutation(() => api.post<{ status: string; error: string | null }>('/whatsapp/test', { phone: testPhone }), {
    invalidate: [['whatsapp'], ['wa-messages']], success: false,
    onSuccess: (r) => (r.status === 'SENT' ? toast.success(t('wa.set.testSent')) : toast.error(r.error ?? t(`wa.status.${r.status}`))),
  });
  const text = useRef<HTMLTextAreaElement>(null);
  if (q.isLoading || !v || !q.data) return <PageLoader />;
  const inv = v.invoice;
  const setInv = (p: Partial<Settings['invoice']>) => setV({ ...v, invoice: { ...inv, ...p } });
  // Live view of what is typed (the server's version after saving).
  const vars: Record<string, string> = { ...EXAMPLE, review_link: v.reviewUrl };
  const preview = inv.text.replace(/\{([a-z_]+)\}/g, (all, k: string) => vars[k] ?? all);
  const tpl = q.data.templates.find((x) => x.key === 'invoice');
  const changed = tpl && (tpl.name !== inv.templateName || q.data.settings.invoice.text !== inv.text);
  const insert = (name: string) => {
    const el = text.current;
    const token = `{${name}}`;
    if (!el) return setInv({ text: inv.text + token });
    const s = el.selectionStart ?? inv.text.length, e = el.selectionEnd ?? s;
    setInv({ text: inv.text.slice(0, s) + token + inv.text.slice(e) });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + token.length, s + token.length); });
  };
  const copy = async (s: string) => { try { await navigator.clipboard.writeText(s); toast.success(t('wa.set.copied')); } catch { toast.error(t('wa.set.copyFailed')); } };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={t('wa.set.general')} />
        <div className="grid gap-4 md:grid-cols-2">
          <Switch checked={v.enabled} onChange={(x) => setV({ ...v, enabled: x })} label={t('wa.set.enabled')} hint={t('wa.set.enabledHint')} />
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('wa.set.sendFrom')} hint={t('wa.set.windowHint')}><Input type="time" value={v.sendFrom} onChange={(e) => setV({ ...v, sendFrom: e.target.value })} dir="ltr" /></Field>
            <Field label={t('wa.set.sendTo')}><Input type="time" value={v.sendTo} onChange={(e) => setV({ ...v, sendTo: e.target.value })} dir="ltr" /></Field>
          </div>
          <Field label={t('wa.set.reviewUrl')} className="md:col-span-2"><Input value={v.reviewUrl} onChange={(e) => setV({ ...v, reviewUrl: e.target.value })} dir="ltr" /></Field>
        </div>
      </Card>

      <Card>
        <CardHeader title={t('wa.set.invoiceTitle')} subtitle={t('wa.set.invoiceSub')} />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <Switch checked={inv.enabled} onChange={(x) => setInv({ enabled: x })} label={t('wa.set.invoiceEnabled')} hint={t('wa.set.invoiceEnabledHint')} />
            <div className="grid grid-cols-3 gap-3">
              <Field label={t('wa.set.templateName')} className="col-span-2"><Input value={inv.templateName} onChange={(e) => setInv({ templateName: e.target.value.trim() })} dir="ltr" /></Field>
              <Field label={t('wa.set.language')}><Input value={inv.language} onChange={(e) => setInv({ language: e.target.value.trim() })} dir="ltr" /></Field>
            </div>
            <Field label={t('wa.set.delay')} hint={t('wa.set.delayHint')}><Input type="number" min={0} max={1440} value={inv.delayMinutes} onChange={(e) => setInv({ delayMinutes: Number(e.target.value) || 0 })} className="w-32" /></Field>
            <Field label={t('wa.set.text')} hint={`${inv.text.length}/1024`}>
              <Textarea ref={text} value={inv.text} onChange={(e) => setInv({ text: e.target.value })} rows={12} />
            </Field>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-ink-muted">{t('wa.set.insert')}:</span>
              {q.data.variables.map((name) => <button key={name} type="button" onClick={() => insert(name)} className="rounded-lg border border-primary-200 bg-primary-50 px-2 py-1 font-medium text-primary-800 hover:bg-primary-100">{t(`wa.var.${name}`)}</button>)}
            </div>
          </div>
          <div className="space-y-3">
            <p className="text-sm font-semibold">{t('wa.set.preview')}</p>
            <Bubble text={preview} />
            {tpl && (
              <div className="rounded-2xl border border-line p-3 text-sm">
                <p className="mb-1 font-semibold">{t('wa.set.metaTitle')}</p>
                <p className="mb-2 text-xs text-ink-muted">{t('wa.set.metaHint')}</p>
                {changed ? <p className="rounded-lg bg-warning-50 p-2 text-xs text-warning-800">{t('wa.set.saveFirst')}</p> : (
                  <>
                    <dl className="mb-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                      <dt className="text-ink-muted">{t('wa.set.metaName')}</dt><dd className="font-mono" dir="ltr">{tpl.name}</dd>
                      <dt className="text-ink-muted">{t('wa.set.metaCategory')}</dt><dd>{t('wa.set.utility')}</dd>
                      <dt className="text-ink-muted">{t('wa.set.language')}</dt><dd className="font-mono" dir="ltr">{tpl.language}</dd>
                    </dl>
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-subtle p-2 font-sans text-xs leading-relaxed" dir="auto">{tpl.metaBody}</pre>
                    <Button size="sm" variant="outline" className="mt-2" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => copy(tpl.metaBody)}>{t('wa.set.copyBody')}</Button>
                    {tpl.variables.length > 0 && (
                      <ul className="mt-2 space-y-0.5 text-xs">
                        {tpl.variables.map((name, i) => <li key={name}><b className="font-mono" dir="ltr">{`{{${i + 1}}}`}</b> = {t(`wa.var.${name}`)} <span className="text-ink-muted">({t('wa.set.example')}: <bdi>{tpl.examples[i]}</bdi>)</span></li>)}
                      </ul>
                    )}
                    {tpl.problems.length > 0 && <p className="mt-2 text-xs text-danger-700">{tpl.problems.join(' — ')}</p>}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button icon={<Save className="h-4 w-4" />} loading={save.isPending} onClick={() => save.mutate(v)}>{t('common.save')}</Button>
      </div>

      <Card>
        <CardHeader title={t('wa.set.testTitle')} subtitle={t('wa.set.testSub')} />
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('wa.set.testPhone')}><Input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="07XXXXXXXX" dir="ltr" className="w-48" /></Field>
          <Button variant="outline" icon={<Send className="h-4 w-4" />} disabled={!testPhone.trim()} loading={test.isPending} onClick={() => test.mutate(undefined)}>{t('wa.set.testSend')}</Button>
        </div>
      </Card>
    </div>
  );
}
