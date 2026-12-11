import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, FileBarChart2, Send, Trash2, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { addDays, fmtDate, fmtDateTime, money, ymd } from '@/lib/format';
import { usd } from '@/lib/growth';
import { Badge, Button, Card, CardHeader, DateRangePicker, Dialog, EmptyState, ErrorState, Field, PageHeader, Segmented, Skeleton, StatCard, Tabs, Textarea, useConfirm, type Range } from '@/components/ui';

interface Metrics {
  leads: { total: number; requested: number; confirmed: number; visited: number; highInterest: number; byAgent: { social: number; voice: number; staff: number } };
  conversion: { leadToBooking: number | null; bookingToVisit: number | null; leadToVisit: number | null };
  activityInPeriod: { bookingsConfirmed: number; visits: number };
  byChannel: { channel: string; leads: number; requested: number; confirmed: number; visited: number; conversion: number | null; revenue: number; adSpend: number; costPerLead: number | null; costPerBooking: number | null; costPerVisit: number | null }[];
  byService: { service: string; leads: number; confirmed: number; visited: number; conversion: number | null }[];
  conversations: { started: number; inbound: number; agentReplies: number; staffReplies: number; systemMessages: number; handoffs: number; medianFirstResponseSec: number | null };
  calls: { count: number; minutes: number; successful: number };
  questions: { newInPeriod: number; topOpen: { question: string; askedCount: number }[] };
  followUps: { sent: number; leads: number; laterBooked: number };
  lostReasons: { reason: string; count: number }[];
  money: { revenue: number; adSpend: number; aiCostUsd: Record<string, number>; aiCostTotalUsd: number };
}
interface Proposal { id: string; type: string; title: string; rationale: string; expectedImpact: string | null; content: string | null; status: 'PENDING' | 'APPROVED' | 'REJECTED'; decisionNote: string | null; knowledgeId: string | null; createdAt: string; report?: { id: string; kind: string } | null }
interface ReportRow { id: string; kind: string; periodFrom: string; periodTo: string; status: 'READY' | 'METRICS_ONLY' | 'FAILED'; summary: string | null; error: string | null; costUsd: string | null; createdAt: string; _count: { proposals: number } }
interface Report extends ReportRow { metrics: { current: Metrics; previous: Metrics | null }; insights: { title: string; detail: string }[] | null; proposals: Proposal[] }

const pct = (v: number | null | undefined) => (v == null ? '—' : `${v}%`);

/** AI marketing manager: figures computed by code, reports and proposals written by the AI, and a chat on the real figures. */
export default function Cmo() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'metrics' | 'reports' | 'proposals' | 'chat'>('metrics');
  return (
    <div>
      <PageHeader title={t('growth.cmo.title')} subtitle={t('growth.cmo.subtitle')} />
      <Tabs className="mb-4" value={tab} onChange={setTab} items={(['metrics', 'reports', 'proposals', 'chat'] as const).map((k) => ({ key: k, label: t(`growth.cmo.tabs.${k}`) }))} />
      {tab === 'metrics' ? <MetricsTab /> : tab === 'reports' ? <ReportsTab /> : tab === 'proposals' ? <ProposalsTab /> : <ChatTab />}
    </div>
  );
}

function MetricsTab() {
  const [range, setRange] = useState<Range>({ from: ymd(addDays(new Date(), -29)), to: ymd() });
  const q = useQuery({ queryKey: ['growth', 'metrics', range], queryFn: () => api.get<Metrics>('/growth/metrics', { ...range }) });
  return (
    <div className="space-y-4">
      <DateRangePicker value={range} onChange={setRange} />
      {q.isLoading ? <Skeleton className="h-60" /> : q.error || !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <MetricsView m={q.data} />}
    </div>
  );
}

export function MetricsView({ m }: { m: Metrics }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label={t('growth.home.newLeads')} value={m.leads.total} />
        <StatCard label={t('growth.cmo.m.requested')} value={m.leads.requested} tone="violet" />
        <StatCard label={t('growth.home.confirmed')} value={m.leads.confirmed} tone="success" />
        <StatCard label={t('growth.home.visited')} value={m.leads.visited} tone="success" />
        <StatCard label={t('growth.home.toBooking')} value={pct(m.conversion.leadToBooking)} />
        <StatCard label={t('growth.home.toVisit')} value={pct(m.conversion.bookingToVisit)} />
        <StatCard label={t('growth.cmo.m.revenue')} value={money(m.money.revenue)} tone="success" />
        <StatCard label={t('growth.cmo.m.aiCost')} value={usd(m.money.aiCostTotalUsd)} tone="warning" />
      </div>
      <Card>
        <CardHeader title={t('growth.home.bySource')} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="text-xs text-ink-muted">{['source', 'leads', 'requested', 'confirmed', 'visited', 'conversion', 'adSpend', 'costPerLead', 'costPerVisit', 'revenue'].map((k) => <th key={k} className="px-2 py-2 text-start font-semibold">{t(`growth.cmo.m.${k}`)}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {m.byChannel.map((c) => (
                <tr key={c.channel}>
                  <td className="px-2 py-2 font-semibold">{t(`growth.channel.${c.channel}`)}</td>
                  <td className="px-2 py-2">{c.leads}</td><td className="px-2 py-2">{c.requested}</td><td className="px-2 py-2">{c.confirmed}</td><td className="px-2 py-2">{c.visited}</td>
                  <td className="px-2 py-2">{pct(c.conversion)}</td><td className="px-2 py-2">{c.adSpend ? money(c.adSpend) : '—'}</td>
                  <td className="px-2 py-2">{c.costPerLead == null ? '—' : money(c.costPerLead)}</td><td className="px-2 py-2">{c.costPerVisit == null ? '—' : money(c.costPerVisit)}</td>
                  <td className="px-2 py-2">{money(c.revenue)}</td>
                </tr>
              ))}
              {!m.byChannel.length && <tr><td colSpan={10} className="py-6 text-center text-ink-muted">—</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title={t('growth.home.byService')} />
          {m.byService.map((s) => <Row key={s.service} label={s.service} value={`${s.leads} · ${t('growth.home.visited')} ${s.visited} (${pct(s.conversion)})`} />)}
        </Card>
        <Card>
          <CardHeader title={t('growth.cmo.m.agentWork')} />
          <Row label={t('growth.cmo.m.bySocial')} value={m.leads.byAgent.social} />
          <Row label={t('growth.cmo.m.byVoice')} value={m.leads.byAgent.voice} />
          <Row label={t('growth.cmo.m.byStaff')} value={m.leads.byAgent.staff} />
          <Row label={t('growth.cmo.m.agentReplies')} value={m.conversations.agentReplies} />
          <Row label={t('growth.cmo.m.staffReplies')} value={m.conversations.staffReplies} />
          <Row label={t('growth.cmo.m.handoffs')} value={m.conversations.handoffs} />
          <Row label={t('growth.cmo.m.firstResponse')} value={m.conversations.medianFirstResponseSec == null ? '—' : `${m.conversations.medianFirstResponseSec} ${t('growth.cmo.m.sec')}`} />
          <Row label={t('growth.cmo.m.calls')} value={`${m.calls.count} · ${m.calls.minutes} ${t('growth.voice.minutes')}`} />
          <Row label={t('growth.cmo.m.followUps')} value={`${m.followUps.sent} → ${m.followUps.laterBooked} ${t('growth.home.confirmed')}`} />
        </Card>
        <Card>
          <CardHeader title={t('growth.cmo.m.lost')} />
          {m.lostReasons.length ? m.lostReasons.map((r) => <Row key={r.reason} label={r.reason} value={r.count} />) : <p className="text-sm text-ink-muted">—</p>}
          <CardHeader className="mt-4" title={t('growth.home.openQuestions')} />
          {m.questions.topOpen.length ? m.questions.topOpen.map((q) => <Row key={q.question} label={q.question} value={`×${q.askedCount}`} />) : <p className="text-sm text-ink-muted">—</p>}
        </Card>
      </div>
    </div>
  );
}

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex justify-between gap-3 border-b border-line/60 py-1.5 text-sm last:border-0"><span className="text-ink-muted">{label}</span><span className="text-end font-medium">{value}</span></div>
);

function ReportsTab() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [range, setRange] = useState<Range>({ from: ymd(addDays(new Date(), -6)), to: ymd() });
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['growth', 'reports'], queryFn: () => api.get<ReportRow[]>('/growth/reports') });
  const gen = useApiMutation(() => api.post<Report>('/growth/reports', range), { invalidate: [['growth', 'reports'], ['growth', 'proposals']], success: t('growth.cmo.generated'), onSuccess: (r) => setOpen(r.id) });
  return (
    <div className="space-y-4">
      {can('growth.agents.manage') && (
        <Card>
          <CardHeader title={t('growth.cmo.newReport')} subtitle={t('growth.cmo.newReportHint')} />
          <div className="flex flex-wrap items-center gap-3">
            <DateRangePicker value={range} onChange={setRange} />
            <Button icon={<FileBarChart2 className="h-4 w-4" />} loading={gen.isPending} onClick={() => gen.mutate(undefined)}>{t('growth.cmo.generate')}</Button>
          </div>
        </Card>
      )}
      <Card>
        {q.isLoading ? <Skeleton className="h-40" /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState title={t('growth.cmo.noReports')} description={t('growth.cmo.noReportsHint')} /> : (
          <ul className="divide-y divide-line">
            {q.data.map((r) => (
              <li key={r.id}>
                <button className="w-full py-3 text-start hover:bg-surface-subtle" onClick={() => setOpen(r.id)}>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    {t(`growth.cmo.kind.${r.kind}`)} · {fmtDate(r.periodFrom)} – {fmtDate(r.periodTo)}
                    <Badge tone={r.status === 'READY' ? 'success' : r.status === 'FAILED' ? 'danger' : 'neutral'}>{t(`growth.cmo.rstatus.${r.status}`)}</Badge>
                    {r._count.proposals > 0 && <Badge tone="violet">{t('growth.cmo.proposalsN', { n: r._count.proposals })}</Badge>}
                  </p>
                  <p className="mt-1 line-clamp-2 text-xs text-ink-soft">{r.summary ?? r.error ?? ''}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {open && <ReportDialog id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ReportDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['growth', 'report', id], queryFn: () => api.get<Report>(`/growth/reports/${id}`) });
  return (
    <Dialog open size="xl" onClose={onClose} title={q.data ? `${t(`growth.cmo.kind.${q.data.kind}`)} · ${fmtDate(q.data.periodFrom)} – ${fmtDate(q.data.periodTo)}` : t('growth.cmo.report')}>
      {q.isLoading ? <Skeleton className="h-60" /> : q.error || !q.data ? <ErrorState error={q.error} /> : (
        <div className="space-y-4">
          {q.data.status === 'METRICS_ONLY' && <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">{q.data.error ?? t('growth.cmo.metricsOnly')}</p>}
          {q.data.status === 'FAILED' && <p className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700">{q.data.error}</p>}
          {q.data.summary && <p className="whitespace-pre-wrap rounded-xl bg-primary-50 p-3 text-sm leading-relaxed">{q.data.summary}</p>}
          {!!q.data.insights?.length && (
            <Card>
              <CardHeader title={t('growth.cmo.insights')} />
              <ul className="space-y-2">{q.data.insights.map((i, n) => <li key={n} className="text-sm"><p className="font-semibold">{i.title}</p><p className="text-ink-soft">{i.detail}</p></li>)}</ul>
            </Card>
          )}
          {!!q.data.proposals.length && (
            <Card>
              <CardHeader title={t('growth.cmo.tabs.proposals')} />
              <ul className="divide-y divide-line">{q.data.proposals.map((p) => <ProposalItem key={p.id} p={p} />)}</ul>
            </Card>
          )}
          {q.data.metrics?.current && <MetricsView m={q.data.metrics.current} />}
          {q.data.costUsd != null && <p className="text-xs text-ink-muted">{t('growth.cmo.cost')}: {usd(q.data.costUsd)}</p>}
        </div>
      )}
    </Dialog>
  );
}

function ProposalsTab() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Proposal['status']>('PENDING');
  const q = useQuery({ queryKey: ['growth', 'proposals', status], queryFn: () => api.get<Proposal[]>('/growth/proposals', { status }) });
  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-primary-50 p-3 text-sm text-primary-800">{t('growth.cmo.proposalsHint')}</p>
      <Segmented value={status} onChange={setStatus} items={(['PENDING', 'APPROVED', 'REJECTED'] as const).map((s) => ({ key: s, label: t(`growth.cmo.pstatus.${s}`) }))} />
      <Card>
        {q.isLoading ? <Skeleton className="h-40" /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState title={t('growth.cmo.noProposals')} /> : (
          <ul className="divide-y divide-line">{q.data.map((p) => <ProposalItem key={p.id} p={p} />)}</ul>
        )}
      </Card>
    </div>
  );
}

function ProposalItem({ p }: { p: Proposal }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const confirm = useConfirm();
  const decide = useApiMutation((v: { d: 'approve' | 'reject'; note?: string }) => api.post(`/growth/proposals/${p.id}/${v.d}`, { note: v.note }), { invalidate: [['growth', 'proposals'], ['growth', 'report'], ['growth', 'knowledge']] });
  const toKb = ['KNOWLEDGE', 'OBJECTION', 'AGENT_INSTRUCTION'].includes(p.type) && p.content;
  return (
    <li className="py-3">
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">{p.title}<Badge tone="violet">{t(`growth.cmo.ptype.${p.type}`, { defaultValue: p.type })}</Badge>{p.status !== 'PENDING' && <Badge tone={p.status === 'APPROVED' ? 'success' : 'neutral'}>{t(`growth.cmo.pstatus.${p.status}`)}</Badge>}</p>
      <p className="mt-1 text-sm text-ink-soft">{p.rationale}</p>
      {p.expectedImpact && <p className="mt-1 text-xs text-success-700">{t('growth.cmo.impact')}: {p.expectedImpact}</p>}
      {p.content && <p className="mt-2 whitespace-pre-wrap rounded-xl bg-surface-sunken p-2 text-sm">{p.content}</p>}
      {p.decisionNote && <p className="mt-1 text-xs text-ink-muted">{p.decisionNote}</p>}
      {p.status === 'APPROVED' && p.knowledgeId && <p className="mt-1 text-xs text-primary-700">{t('growth.cmo.becameDraft')}</p>}
      {p.status === 'PENDING' && can('growth.agents.manage') && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" icon={<CheckCircle2 className="h-4 w-4" />} loading={decide.isPending} onClick={async () => { const r = await confirm({ message: toKb ? t('growth.cmo.approveKb') : t('growth.cmo.approveNote'), reason: { label: t('growth.cmo.note') } }); if (r) decide.mutate({ d: 'approve', note: r === 'ok' ? undefined : r }); }}>{t('growth.cmo.approve')}</Button>
          <Button size="sm" variant="ghost" icon={<XCircle className="h-4 w-4" />} onClick={async () => { const r = await confirm({ message: p.title, reason: { label: t('growth.cmo.note') } }); if (r) decide.mutate({ d: 'reject', note: r === 'ok' ? undefined : r }); }}>{t('growth.cmo.reject')}</Button>
        </div>
      )}
    </li>
  );
}

function ChatTab() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['growth', 'cmo-chat'], queryFn: () => api.get<{ id: string; role: string; content: string; createdAt: string }[]>('/growth/cmo/chat') });
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const send = useApiMutation((message: string) => api.post('/growth/cmo/chat', { message }), { invalidate: [['growth', 'cmo-chat']], success: false, onSuccess: () => setText('') });
  const clear = useApiMutation(() => api.del('/growth/cmo/chat'), { invalidate: [['growth', 'cmo-chat']], success: false });
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [q.data?.length]);
  return (
    <Card padded={false} className="mx-auto flex h-[calc(100vh-15rem)] min-h-[420px] max-w-4xl flex-col">
      <CardHeader className="border-b border-line px-4 py-3" title={t('growth.cmo.chatTitle')} subtitle={t('growth.cmo.chatHint')} actions={<Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4" />} loading={clear.isPending} onClick={() => clear.mutate(undefined)}>{t('growth.cmo.clear')}</Button>} />
      <div className="flex-1 space-y-2 overflow-y-auto bg-surface-subtle p-3">
        {q.isLoading ? <Skeleton className="h-20" /> : !q.data?.length ? <EmptyState title={t('growth.cmo.chatEmpty')} description={t('growth.cmo.chatExamples')} /> : q.data.map((m) => (
          <div key={m.id} className={m.role === 'user' ? 'flex justify-start' : 'flex justify-end'}>
            <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm shadow-sm ${m.role === 'user' ? 'bg-white' : 'bg-primary-50'}`}>{m.content}<p className="mt-1 text-[10px] text-ink-muted">{fmtDateTime(m.createdAt)}</p></div>
          </div>
        ))}
        {send.isPending && <p className="text-end text-xs text-ink-muted">{t('growth.test.typing')}</p>}
        <div ref={end} />
      </div>
      <div className="flex items-end gap-2 border-t border-line p-3">
        <Field className="flex-1"><Textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('growth.cmo.ask')} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && text.trim().length > 1) { e.preventDefault(); send.mutate(text.trim()); } }} /></Field>
        <Button icon={<Send className="h-4 w-4" />} loading={send.isPending} disabled={text.trim().length < 2} onClick={() => send.mutate(text.trim())}>{t('growth.inbox.send')}</Button>
      </div>
    </Card>
  );
}
