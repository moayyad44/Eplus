import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Archive, CheckCircle2, Plus, RotateCcw } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation, useDebounced } from '@/lib/hooks';
import { fmtDateTime, money } from '@/lib/format';
import { KB_CATEGORIES, useGrowthServices, type KbCategory, type Knowledge as K } from '@/lib/growth';
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, ErrorState, Field, IconButton, Input, PageHeader, SearchInput, Select, Skeleton, Tabs, Textarea } from '@/components/ui';

interface AgentView {
  clinic: { name: string; address: string; phone: string; website: string; workingHours: string };
  services: { id: string; name: string; description: string | null; audience: string | null; valueProposition: string | null; approach: string | null; offerings: { name: string; price: number | null; note: string | null }[] }[];
  knowledge: { id: string; category: KbCategory; title: string; question: string | null; content: string; service: string | null }[];
}

export default function Knowledge() {
  const { t } = useTranslation();
  const { can, canAny } = useAuth();
  const [tab, setTab] = useState<'entries' | 'agentView'>('entries');
  return (
    <div>
      <PageHeader title={t('growth.kb.title')} subtitle={t('growth.kb.subtitle')} />
      <Tabs className="mb-4" value={tab} onChange={setTab} items={[
        { key: 'entries', label: t('growth.kb.tabs.entries') },
        { key: 'agentView', label: t('growth.kb.tabs.agentView'), hidden: !canAny('growth.knowledge.approve', 'growth.agents.manage') },
      ]} />
      {tab === 'entries' ? <Entries canEdit={can('growth.knowledge.edit')} canApprove={can('growth.knowledge.approve')} /> : <AgentViewPanel />}
    </div>
  );
}

function Entries({ canEdit, canApprove }: { canEdit: boolean; canApprove: boolean }) {
  const { t } = useTranslation();
  const services = useGrowthServices();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [archived, setArchived] = useState(false);
  const dq = useDebounced(q);
  const params = { q: dq, category, status: archived ? 'ARCHIVED' : status };
  const list = useQuery({ queryKey: ['growth', 'knowledge', params], queryFn: () => api.get<K[]>('/growth/knowledge', params) });
  const [edit, setEdit] = useState<Partial<K> | null>(null);
  const inv = [['growth', 'knowledge']];
  const approve = useApiMutation((id: string) => api.post(`/growth/knowledge/${id}/approve`), { invalidate: inv });
  const archive = useApiMutation((v: { id: string; archived: boolean }) => api.post(`/growth/knowledge/${v.id}/archive`, { archived: v.archived }), { invalidate: inv });

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder={t('common.searchPlaceholder')} className="w-full sm:w-60" />
        <Select value={category} onChange={(e) => setCategory(e.target.value)} className="w-auto">
          <option value="">{t('growth.kb.category')}: {t('common.all')}</option>
          {KB_CATEGORIES.map((c) => <option key={c} value={c}>{t(`growth.category.${c}`)}</option>)}
        </Select>
        {!archived && (
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
            <option value="">{t('common.status')}: {t('common.all')}</option>
            <option value="APPROVED">{t('growth.kstatus.APPROVED')}</option>
            <option value="DRAFT">{t('growth.kstatus.DRAFT')}</option>
          </Select>
        )}
        <Checkbox label={t('growth.kb.showArchived')} checked={archived} onChange={(e) => setArchived(e.target.checked)} />
        {canEdit && <Button className="ms-auto" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ category: 'FAQ' })}>{t('growth.kb.new')}</Button>}
      </div>
      <p className="mb-3 text-xs text-ink-muted">{t('growth.kb.noPrices')}</p>
      {list.isLoading ? <Skeleton className="h-40" /> : list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.length ? <EmptyState title={t('growth.kb.empty')} /> : (
        <ul className="divide-y divide-line">
          {list.data.map((k) => (
            <li key={k.id} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <button className="min-w-0 flex-1 text-start" disabled={!canEdit || (k.status === 'APPROVED' && !canApprove)} onClick={() => setEdit(k)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-sm">{k.title}</b>
                    <Badge>{t(`growth.category.${k.category}`)}</Badge>
                    {k.growthService && <Badge tone="violet">{k.growthService.name}</Badge>}
                    <Badge tone={k.status === 'APPROVED' ? 'success' : k.status === 'DRAFT' ? 'warning' : 'neutral'} dot>{t(`growth.kstatus.${k.status}`)}</Badge>
                  </div>
                  {k.question && <p className="mt-1 text-xs text-ink-muted">«{k.question}»</p>}
                  <p className="mt-1 whitespace-pre-wrap text-sm text-ink-soft">{k.content}</p>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    {t('growth.kb.version', { v: k.version })} · {fmtDateTime(k.updatedAt)}{k.updatedByName && ` · ${k.updatedByName}`}{k.approvedByName && ` · ${t('growth.kb.approvedBy', { n: k.approvedByName })}`}
                  </p>
                </button>
                {canApprove && (
                  <div className="flex gap-1">
                    {k.status === 'DRAFT' && <Button size="sm" variant="success" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => approve.mutate(k.id)}>{t('growth.kb.approve')}</Button>}
                    {k.status !== 'ARCHIVED'
                      ? <IconButton size="sm" label={t('growth.kb.archive')} onClick={() => archive.mutate({ id: k.id, archived: true })}><Archive className="h-4 w-4" /></IconButton>
                      : <IconButton size="sm" label={t('growth.kb.restore')} onClick={() => archive.mutate({ id: k.id, archived: false })}><RotateCcw className="h-4 w-4" /></IconButton>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {edit && <KnowledgeForm value={edit} services={services.data ?? []} canApprove={canApprove} onClose={() => setEdit(null)} />}
    </Card>
  );
}

export function KnowledgeForm({ value, services, canApprove, onClose }: { value: Partial<K>; services: { id: string; name: string }[]; canApprove: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState({ category: value.category ?? 'FAQ', title: value.title ?? '', question: value.question ?? '', content: value.content ?? '', growthServiceId: value.growthServiceId ?? '' });
  const [approveNow, setApproveNow] = useState(true);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const save = useApiMutation(() => {
    const body = { ...v, growthServiceId: v.growthServiceId || null, approve: canApprove && approveNow };
    return value.id ? api.put(`/growth/knowledge/${value.id}`, body) : api.post('/growth/knowledge', body);
  }, { invalidate: [['growth', 'knowledge']], onSuccess: onClose });
  return (
    <Dialog open onClose={onClose} size="lg" title={value.id ? t('growth.kb.edit') : t('growth.kb.new')}
      footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={save.isPending} disabled={v.title.trim().length < 2 || v.content.trim().length < 2} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('growth.kb.category')} required><Select value={v.category} onChange={set('category')}>{KB_CATEGORIES.map((c) => <option key={c} value={c}>{t(`growth.category.${c}`)}</option>)}</Select></Field>
        <Field label={t('growth.kb.service')}><Select value={v.growthServiceId} onChange={set('growthServiceId')} placeholder="—">{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <Field label={t('growth.kb.titleField')} required className="sm:col-span-2"><Input value={v.title} onChange={set('title')} /></Field>
        <Field label={t('growth.kb.question')} className="sm:col-span-2"><Input value={v.question} onChange={set('question')} /></Field>
        <Field label={t('growth.kb.content')} required className="sm:col-span-2" hint={t('growth.kb.noPrices')}><Textarea value={v.content} onChange={set('content')} rows={6} /></Field>
      </div>
      {canApprove ? <Checkbox className="mt-3" label={t('growth.kb.approveNow')} checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} /> : <p className="mt-3 rounded-xl bg-warning-50 p-3 text-xs text-warning-700">{t('growth.kb.draftHint')}</p>}
    </Dialog>
  );
}

function AgentViewPanel() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['growth', 'knowledge', 'agent-view'], queryFn: () => api.get<AgentView>('/growth/knowledge/agent-view') });
  if (q.isLoading) return <Skeleton className="h-60" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-primary-50 p-3 text-sm text-primary-800">{t('growth.kb.agentViewHint')}</p>
      <Card>
        <p className="mb-2 text-sm font-bold">{t('growth.kb.clinicInfo')}</p>
        <ul className="space-y-1 text-sm text-ink-soft">
          <li><b>{d.clinic.name}</b></li>
          {d.clinic.address && <li>{d.clinic.address}</li>}
          {d.clinic.phone && <li dir="ltr" className="text-end">{d.clinic.phone}</li>}
          {d.clinic.workingHours && <li>{d.clinic.workingHours}</li>}
        </ul>
      </Card>
      {d.services.map((s) => (
        <Card key={s.id}>
          <p className="text-sm font-bold">{s.name}</p>
          {s.description && <p className="mt-1 text-sm text-ink-soft">{s.description}</p>}
          <ul className="mt-2 space-y-1 text-sm">
            {s.offerings.map((o, i) => <li key={i} className="flex justify-between gap-2"><span>{o.name}{o.note && <span className="text-xs text-ink-muted"> — {o.note}</span>}</span><span className={o.price == null ? 'text-xs text-ink-muted' : 'font-semibold tabular-nums'}>{o.price == null ? t('growth.kb.priceHidden') : money(o.price)}</span></li>)}
          </ul>
        </Card>
      ))}
      <Card>
        <ul className="divide-y divide-line">
          {d.knowledge.map((k) => <li key={k.id} className="py-2 text-sm"><Badge>{t(`growth.category.${k.category}`)}</Badge> <b>{k.title}</b>{k.service && <span className="text-xs text-ink-muted"> · {k.service}</span>}<p className="mt-1 whitespace-pre-wrap text-ink-soft">{k.content}</p></li>)}
          {!d.knowledge.length && <li className="py-6 text-center text-sm text-ink-muted">{t('growth.kb.empty')}</li>}
        </ul>
      </Card>
    </div>
  );
}
