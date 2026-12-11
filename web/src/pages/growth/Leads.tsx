import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation, usePagedList } from '@/lib/hooks';
import { exportCsv } from '@/lib/export';
import { fmtDateTime } from '@/lib/format';
import { CHANNELS, LEAD_STATUSES, fromInput, toInput, statusTone, useGrowthServices, useGrowthStaff, type Lead } from '@/lib/growth';
import { Badge, Button, Card, Checkbox, DataTable, Dialog, Field, Input, PageHeader, Pagination, SearchInput, Select, Textarea } from '@/components/ui';

type Filters = { status?: string; source?: string; growthServiceId?: string; assignedToId?: string; followDue?: string; from?: string; to?: string };

export default function Leads() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { can } = useAuth();
  const [params] = useSearchParams();
  const fromUrl = (): Filters => ({
    status: params.get('status') ?? undefined, followDue: params.get('followDue') ?? undefined, from: params.get('from') ?? undefined, to: params.get('to') ?? undefined,
  });
  const list = usePagedList<Lead, Filters>('growth-leads', '/growth/leads', { sort: 'lastContactAt', filters: fromUrl() });
  // The sidebar links («follow-ups due») and home-page cards change only the query string.
  useEffect(() => { list.setFilters(fromUrl()); }, [params.toString()]); // eslint-disable-line react-hooks/exhaustive-deps
  const services = useGrowthServices();
  const staff = useGrowthStaff();
  const [creating, setCreating] = useState(false);
  const f = list.filters;

  return (
    <div>
      <PageHeader
        title={t('growth.leads.title')}
        subtitle={t('growth.leads.subtitle')}
        actions={
          <>
            <Button variant="outline" onClick={async () => exportCsv('leads', [
              { header: t('growth.leads.name'), value: (r: Lead) => r.fullName ?? '' }, { header: t('growth.leads.phone'), value: (r) => r.phone ?? '' },
              { header: t('growth.leads.source'), value: (r) => t(`growth.channel.${r.source}`) }, { header: t('growth.leads.service'), value: (r) => r.growthService?.name ?? '' },
              { header: t('growth.leads.status'), value: (r) => t(`growth.status.${r.status}`) }, { header: t('growth.leads.interest'), value: (r) => r.interest ?? '' },
              { header: t('growth.leads.firstContact'), value: (r) => fmtDateTime(r.firstContactAt) }, { header: t('growth.leads.lastContact'), value: (r) => fmtDateTime(r.lastContactAt) },
              { header: t('growth.leads.confirmed'), value: (r) => (r.confirmedAt ? t('common.yes') : t('common.no')) }, { header: t('growth.leads.visited'), value: (r) => (r.visitedAt ? t('common.yes') : t('common.no')) },
              { header: t('growth.leads.assignedTo'), value: (r) => r.assignedTo?.fullName ?? '' },
            ], await list.fetchAll())}>{t('common.exportCsv')}</Button>
            {can('growth.leads.manage') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>{t('growth.leads.new')}</Button>}
          </>
        }
      />
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <SearchInput value={list.q} onChange={list.setSearch} placeholder={t('growth.leads.search')} className="w-full sm:w-60" />
          <Select value={f.status ?? ''} onChange={(e) => list.setFilters({ status: e.target.value || undefined })} className="w-auto">
            <option value="">{t('growth.leads.status')}: {t('common.all')}</option>
            {LEAD_STATUSES.map((s) => <option key={s} value={s}>{t(`growth.status.${s}`)}</option>)}
          </Select>
          <Select value={f.source ?? ''} onChange={(e) => list.setFilters({ source: e.target.value || undefined })} className="w-auto">
            <option value="">{t('growth.leads.source')}: {t('common.all')}</option>
            {CHANNELS.map((c) => <option key={c} value={c}>{t(`growth.channel.${c}`)}</option>)}
          </Select>
          <Select value={f.growthServiceId ?? ''} onChange={(e) => list.setFilters({ growthServiceId: e.target.value || undefined })} className="w-auto">
            <option value="">{t('growth.leads.service')}: {t('common.all')}</option>
            {services.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Select value={f.assignedToId ?? ''} onChange={(e) => list.setFilters({ assignedToId: e.target.value || undefined })} className="w-auto">
            <option value="">{t('growth.leads.assignedTo')}: {t('common.all')}</option>
            <option value="me">{t('growth.leads.mine')}</option>
            <option value="none">{t('growth.leads.unassigned')}</option>
            {staff.data?.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
          </Select>
          <Checkbox label={t('growth.leads.followDueOnly')} checked={f.followDue === 'true'} onChange={(e) => list.setFilters({ followDue: e.target.checked ? 'true' : undefined })} />
          {(f.from || f.to) && <Button size="sm" variant="ghost" onClick={() => list.setFilters({ from: undefined, to: undefined })}>{f.from} → {f.to ?? f.from} ✕</Button>}
        </div>
        <DataTable
          rows={list.data?.items}
          loading={list.query.isFetching}
          error={list.query.error}
          rowKey={(r) => r.id}
          sort={list.sort}
          onSort={list.setSort}
          onRowClick={(r) => nav(`/growth/leads/${r.id}`)}
          columns={[
            { key: 'n', header: t('growth.leads.name'), cell: (r) => <><b>{r.fullName ?? '—'}</b><span className="block text-xs text-ink-muted" dir="ltr">{r.phone ?? ''}</span></> },
            { key: 'src', header: t('growth.leads.source'), cell: (r) => <Badge>{t(`growth.channel.${r.source}`)}</Badge> },
            { key: 'svc', header: t('growth.leads.service'), hideOnMobile: true, cell: (r) => r.growthService?.name ?? '—' },
            { key: 'status', header: t('growth.leads.status'), sortable: true, cell: (r) => <>
              <Badge tone={statusTone[r.status]}>{t(`growth.status.${r.status}`)}</Badge>
              {r.doNotContact && <span className="mt-0.5 block text-[11px] text-danger-700">{t('growth.leads.doNotContact')}</span>}
            </> },
            { key: 'interest', header: t('growth.leads.interest'), sortable: true, hideOnMobile: true, cell: (r) => (r.interest ? '★'.repeat(r.interest) : '—') },
            { key: 'lastContactAt', header: t('growth.leads.lastContact'), sortable: true, cell: (r) => <span className="text-xs">{fmtDateTime(r.lastContactAt)}</span> },
            { key: 'nf', header: t('growth.leads.nextFollowUp'), hideOnMobile: true, cell: (r) => (r.nextFollowUpAt ? <span className={new Date(r.nextFollowUpAt) <= new Date() ? 'text-xs font-semibold text-warning-700' : 'text-xs'}>{fmtDateTime(r.nextFollowUpAt)}</span> : '—') },
            { key: 'a', header: t('growth.leads.assignedTo'), hideOnMobile: true, cell: (r) => <span className="text-xs">{r.assignedTo?.fullName ?? t('growth.leads.unassigned')}</span> },
          ]}
        />
        {list.data && <Pagination {...list.data} onPage={list.setPage} />}
      </Card>
      {creating && <LeadForm onClose={() => setCreating(false)} onSaved={(id) => nav(`/growth/leads/${id}`)} />}
    </div>
  );
}

/** New lead, or editing an existing one (lead given). */
export function LeadForm({ lead, onClose, onSaved }: { lead?: Lead; onClose: () => void; onSaved?: (id: string) => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const services = useGrowthServices();
  const [v, setV] = useState({
    fullName: lead?.fullName ?? '', phone: lead?.phone ?? '', source: lead?.source ?? 'PHONE', sourceDetail: lead?.sourceDetail ?? '', growthServiceId: lead?.growthServiceId ?? '',
    interest: lead?.interest ? String(lead.interest) : '', requestedAt: toInput(lead?.requestedAt), requestNote: lead?.requestNote ?? '',
    agentNotes: lead?.agentNotes ?? '', notes: lead?.notes ?? '', nextFollowUpAt: toInput(lead?.nextFollowUpAt), marketingConsent: lead?.marketingConsent ?? false,
  });
  const [dupId, setDupId] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const save = useApiMutation(
    () => {
      const body = {
        ...v, growthServiceId: v.growthServiceId || null, interest: v.interest ? Number(v.interest) : null,
        requestedAt: v.requestedAt ? fromInput(v.requestedAt) : null, nextFollowUpAt: v.nextFollowUpAt ? fromInput(v.nextFollowUpAt) : null,
      };
      return lead ? api.put<Lead>(`/growth/leads/${lead.id}`, body) : api.post<Lead>('/growth/leads', body);
    },
    {
      invalidate: [['growth-leads'], ['growth', 'lead'], ['growth', 'overview']],
      onSuccess: (r) => { onClose(); onSaved?.(r.id); },
      onError: (e: ApiError) => {
        const id = (e.details as { leadId?: string } | undefined)?.leadId;
        if (e.status === 409 && id) setDupId(id);
        else toast.error(e.message);
      },
    },
  );
  const canSave = !!(v.fullName.trim() || v.phone.trim());
  return (
    <Dialog
      open onClose={onClose} size="lg" title={lead ? t('growth.leads.edit') : t('growth.leads.new')}
      footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={save.isPending} disabled={!canSave} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}
    >
      {dupId && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
          {t('growth.leads.duplicate')}
          <Button size="sm" variant="outline" onClick={() => { onClose(); nav(`/growth/leads/${dupId}`); }}>{t('growth.leads.openExisting')}</Button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('growth.leads.name')}><Input value={v.fullName} onChange={set('fullName')} /></Field>
        <Field label={t('growth.leads.phone')} hint={!canSave ? t('growth.leads.phoneOrName') : undefined}><Input dir="ltr" inputMode="tel" value={v.phone} onChange={(e) => { setDupId(null); set('phone')(e); }} placeholder="07XXXXXXXX" /></Field>
        <Field label={t('growth.leads.source')} required>
          <Select value={v.source} onChange={set('source')}>{CHANNELS.map((c) => <option key={c} value={c}>{t(`growth.channel.${c}`)}</option>)}</Select>
        </Field>
        <Field label={t('growth.leads.sourceDetail')}><Input value={v.sourceDetail} onChange={set('sourceDetail')} /></Field>
        <Field label={t('growth.leads.service')}>
          <Select value={v.growthServiceId} onChange={set('growthServiceId')} placeholder="—">{services.data?.filter((s) => s.isActive || s.id === v.growthServiceId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        </Field>
        <Field label={t('growth.leads.interest')}>
          <Select value={v.interest} onChange={set('interest')} placeholder="—">{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{'★'.repeat(n)} {t(`growth.leads.interestLevels.${n}`)}</option>)}</Select>
        </Field>
        <Field label={t('growth.leads.requestedAt')}><Input type="datetime-local" value={v.requestedAt} onChange={set('requestedAt')} /></Field>
        <Field label={t('growth.leads.requestNote')}><Input value={v.requestNote} onChange={set('requestNote')} /></Field>
        <Field label={t('growth.leads.nextFollowUp')}><Input type="datetime-local" value={v.nextFollowUpAt} onChange={set('nextFollowUpAt')} /></Field>
        <div className="flex items-end pb-2"><Checkbox label={t('growth.leads.consent')} checked={v.marketingConsent} onChange={(e) => setV((p) => ({ ...p, marketingConsent: e.target.checked }))} /></div>
        <Field label={t('growth.leads.notes')} className="sm:col-span-2"><Textarea value={v.notes} onChange={set('notes')} rows={2} /></Field>
        {lead && <Field label={t('growth.leads.agentNotes')} className="sm:col-span-2"><Textarea value={v.agentNotes} onChange={set('agentNotes')} rows={2} /></Field>}
      </div>
    </Dialog>
  );
}
