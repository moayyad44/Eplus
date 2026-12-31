import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Plus, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { fmtDateTime } from '@/lib/format';
import { CHANNELS, KB_CATEGORIES, useGrowthServices, type Channel } from '@/lib/growth';
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Segmented, Select, Skeleton, Textarea, useConfirm } from '@/components/ui';

interface Q {
  id: string; question: string; context: string | null; channel: Channel | null; status: 'OPEN' | 'ANSWERED' | 'DISMISSED'; askedCount: number; createdAt: string;
  lead: { id: string; fullName: string | null; phone: string | null } | null; growthService: { id: string; name: string } | null; knowledge: { id: string; title: string; status: string } | null;
}

export default function Questions() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const confirm = useConfirm();
  const [status, setStatus] = useState<Q['status']>('OPEN');
  const list = useQuery({ queryKey: ['growth', 'questions', status], queryFn: () => api.get<Q[]>('/growth/questions', { status }) });
  const [answering, setAnswering] = useState<Q | null>(null);
  const [adding, setAdding] = useState(false);
  const dismiss = useApiMutation((v: { id: string; reason?: string }) => api.post(`/growth/questions/${v.id}/dismiss`, { reason: v.reason }), { invalidate: [['growth', 'questions'], ['growth', 'overview']] });
  return (
    <div>
      <PageHeader title={t('growth.questions.title')} subtitle={t('growth.questions.subtitle')} actions={can('growth.leads.manage') && <Button variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>{t('growth.questions.add')}</Button>} />
      <div className="mb-4"><Segmented value={status} onChange={setStatus} items={(['OPEN', 'ANSWERED', 'DISMISSED'] as const).map((s) => ({ key: s, label: t(`growth.qstatus.${s}`) }))} /></div>
      <Card>
        {list.isLoading ? <Skeleton className="h-40" /> : list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.length ? <EmptyState title={t('growth.questions.empty')} /> : (
          <ul className="divide-y divide-line">
            {list.data.map((q) => (
              <li key={q.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{q.question}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <Badge tone={q.askedCount > 1 ? 'warning' : 'neutral'}>{t('growth.questions.asked', { n: q.askedCount })}</Badge>
                    {q.channel && <Badge>{t(`growth.channel.${q.channel}`)}</Badge>}
                    {q.growthService && <Badge tone="violet">{q.growthService.name}</Badge>}
                    <span>{fmtDateTime(q.createdAt)}</span>
                    {q.lead && <Link className="text-primary-700 hover:underline" to={`/growth/leads/${q.lead.id}`}>{q.lead.fullName ?? q.lead.phone}</Link>}
                  </div>
                  {q.context && <p className="mt-1 text-xs text-ink-soft">{q.context}</p>}
                  {q.knowledge && <p className="mt-1 text-xs text-success-700">{t('growth.questions.linked', { t: q.knowledge.title })}</p>}
                </div>
                {q.status === 'OPEN' && (
                  <div className="flex gap-2">
                    {can('growth.knowledge.edit') && <Button size="sm" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => setAnswering(q)}>{t('growth.questions.answer')}</Button>}
                    {can('growth.knowledge.approve') && <Button size="sm" variant="ghost" icon={<XCircle className="h-4 w-4" />} onClick={async () => { const r = await confirm({ message: q.question, reason: { label: t('growth.questions.dismissReason') } }); if (r) dismiss.mutate({ id: q.id, reason: r === 'ok' ? undefined : r }); }}>{t('growth.questions.dismiss')}</Button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {answering && <AnswerDialog q={answering} onClose={() => setAnswering(null)} />}
      {adding && <AddDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

function AnswerDialog({ q, onClose }: { q: Q; onClose: () => void }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const services = useGrowthServices();
  const [v, setV] = useState({ title: q.question.slice(0, 160), category: 'FAQ', content: '', growthServiceId: q.growthService?.id ?? '' });
  const [approve, setApprove] = useState(true);
  const save = useApiMutation(() => api.post(`/growth/questions/${q.id}/answer`, { ...v, growthServiceId: v.growthServiceId || null, approve }), { invalidate: [['growth', 'questions'], ['growth', 'knowledge'], ['growth', 'overview']], onSuccess: onClose });
  return (
    <Dialog open onClose={onClose} size="lg" title={t('growth.questions.answer')} subtitle={q.question}
      footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={save.isPending} disabled={v.content.trim().length < 2} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('growth.kb.category')}><Select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>{KB_CATEGORIES.map((c) => <option key={c} value={c}>{t(`growth.category.${c}`)}</option>)}</Select></Field>
        <Field label={t('growth.kb.service')}><Select value={v.growthServiceId} onChange={(e) => setV({ ...v, growthServiceId: e.target.value })} placeholder="—">{services.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <Field label={t('growth.kb.titleField')} className="sm:col-span-2"><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label={t('growth.questions.answerField')} required className="sm:col-span-2" hint={t('growth.kb.noPrices')}><Textarea value={v.content} onChange={(e) => setV({ ...v, content: e.target.value })} rows={5} /></Field>
      </div>
      {can('growth.knowledge.approve') ? <Checkbox className="mt-3" label={t('growth.kb.approveNow')} checked={approve} onChange={(e) => setApprove(e.target.checked)} /> : <p className="mt-3 rounded-xl bg-warning-50 p-3 text-xs text-warning-700">{t('growth.kb.draftHint')}</p>}
    </Dialog>
  );
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const services = useGrowthServices();
  const [v, setV] = useState({ question: '', context: '', channel: '', growthServiceId: '' });
  const save = useApiMutation(() => api.post('/growth/questions', { ...v, channel: v.channel || null, growthServiceId: v.growthServiceId || null }), { invalidate: [['growth', 'questions'], ['growth', 'overview']], onSuccess: onClose });
  return (
    <Dialog open onClose={onClose} title={t('growth.questions.add')}
      footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={save.isPending} disabled={v.question.trim().length < 3} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
      <div className="space-y-4">
        <Field label={t('growth.questions.question')} required><Textarea value={v.question} onChange={(e) => setV({ ...v, question: e.target.value })} rows={3} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('growth.lead.contactChannel')}><Select value={v.channel} onChange={(e) => setV({ ...v, channel: e.target.value })} placeholder="—">{CHANNELS.map((c) => <option key={c} value={c}>{t(`growth.channel.${c}`)}</option>)}</Select></Field>
          <Field label={t('growth.kb.service')}><Select value={v.growthServiceId} onChange={(e) => setV({ ...v, growthServiceId: e.target.value })} placeholder="—">{services.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        </div>
        <Field label={t('common.notes')}><Input value={v.context} onChange={(e) => setV({ ...v, context: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}
