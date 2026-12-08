import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { fmtDateTime } from '@/lib/format';
import { useQuery } from '@tanstack/react-query';
import { BellRing, CalendarCheck, HelpCircle, Phone, MessageCircle, BarChart3, UserPlus, Users, Headset } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { LEAD_STATUSES, statusTone, type Channel, type LeadStatus } from '@/lib/growth';
import { Badge, Card, CardHeader, DateRangePicker, ErrorState, PageHeader, PageLoader, StatCard, presetRange } from '@/components/ui';

interface Overview {
  newLeads: number; contacted: number; confirmed: number; visited: number; openQuestions: number; needHuman: number; followDue: number;
  funnel: { leads: number; confirmed: number; visited: number; toBooking: number; toVisit: number; overall: number };
  byStatus: Record<LeadStatus, number>;
  bySource: { source: Channel; leads: number; confirmed: number; visited: number }[];
  byService: { id: string | null; name: string | null; leads: number }[];
  agents: { voice: boolean; social: boolean; cmo: boolean; connected: boolean; lastSyncAt: string | null; syncError: string | null };
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

export default function GrowthHome() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { canAny } = useAuth();
  const [range, setRange] = useState(presetRange('month'));
  const q = useQuery({ queryKey: ['growth', 'overview', range], queryFn: () => api.get<Overview>('/growth/overview', { from: range.from, to: range.to }) });
  if (q.isLoading) return <PageLoader />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const maxSvc = Math.max(1, ...d.byService.map((s) => s.leads));
  return (
    <div>
      <PageHeader title={t('growth.home.title')} subtitle={t('growth.home.subtitle')} actions={<DateRangePicker value={range} onChange={setRange} />} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t('growth.home.newLeads')} value={d.newLeads} icon={<UserPlus className="h-5 w-5" />} onClick={() => nav(`/growth/leads?from=${range.from}&to=${range.to}`)} />
        <StatCard label={t('growth.home.confirmed')} value={d.confirmed} icon={<CalendarCheck className="h-5 w-5" />} tone="violet" />
        <StatCard label={t('growth.home.visited')} value={d.visited} icon={<Users className="h-5 w-5" />} tone="success" />
        <StatCard label={t('growth.home.overall')} value={`${d.funnel.overall}%`} icon={<BarChart3 className="h-5 w-5" />} tone="neutral" hint={`${t('growth.home.toBooking')} ${d.funnel.toBooking}% · ${t('growth.home.toVisit')} ${d.funnel.toVisit}%`} />
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <StatCard label={t('growth.home.needHuman')} value={d.needHuman} icon={<Headset className="h-5 w-5" />} tone={d.needHuman ? 'danger' : 'neutral'} onClick={() => nav('/growth/leads?status=HUMAN_SUPPORT')} />
        <StatCard label={t('growth.home.followDue')} value={d.followDue} icon={<BellRing className="h-5 w-5" />} tone={d.followDue ? 'warning' : 'neutral'} onClick={() => nav('/growth/leads?followDue=true')} />
        {canAny('growth.knowledge.edit', 'growth.knowledge.approve') && (
          <StatCard label={t('growth.home.openQuestions')} value={d.openQuestions} icon={<HelpCircle className="h-5 w-5" />} tone={d.openQuestions ? 'warning' : 'neutral'} onClick={() => nav('/growth/questions')} />
        )}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title={t('growth.home.bySource')} />
          {d.bySource.length === 0 ? <p className="py-6 text-center text-sm text-ink-muted">{t('common.noData')}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-line text-start text-xs text-ink-muted">
                  <th className="py-2 text-start">{t('growth.home.source')}</th><th className="text-center">{t('growth.home.leads')}</th><th className="text-center">{t('growth.home.confirmed')}</th>
                  <th className="text-center">{t('growth.home.visited')}</th><th className="text-center">{t('growth.home.overall')}</th>
                </tr></thead>
                <tbody>
                  {d.bySource.map((s) => (
                    <tr key={s.source} className="border-b border-line/60 last:border-0">
                      <td className="py-2 font-semibold">{s.source === 'PHONE' ? <Phone className="me-1 inline h-4 w-4 text-primary-500" /> : <MessageCircle className="me-1 inline h-4 w-4 text-primary-500" />}{t(`growth.channel.${s.source}`)}</td>
                      <td className="text-center tabular-nums">{s.leads}</td><td className="text-center tabular-nums">{s.confirmed}</td><td className="text-center tabular-nums">{s.visited}</td>
                      <td className="text-center tabular-nums font-semibold">{pct(s.visited, s.leads)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title={t('growth.home.agents')} />
          <ul className="space-y-3 text-sm">
            {(['voice', 'social', 'cmo'] as const).map((k) => (
              <li key={k} className="flex items-center justify-between gap-2">
                <span className="font-semibold">{t(`growth.home.${k}`)}</span>
                <Badge tone={d.agents[k] ? 'success' : 'neutral'} dot>{t(d.agents[k] ? 'growth.home.on' : 'growth.home.off')}</Badge>
              </li>
            ))}
          </ul>
          {d.agents.connected
            ? <p className="mt-4 rounded-xl bg-success-50 p-3 text-xs text-success-700">{t('growth.home.connected')} · {fmtDateTime(d.agents.lastSyncAt)}</p>
            : <p className="mt-4 rounded-xl bg-warning-50 p-3 text-xs text-warning-700">{d.agents.lastSyncAt ? t('growth.home.syncDown', { at: fmtDateTime(d.agents.lastSyncAt) }) : t('growth.home.notConnected')}{d.agents.syncError ? ` — ${d.agents.syncError}` : ''}</p>}
        </Card>

        <Card>
          <CardHeader title={t('growth.home.byService')} />
          {d.byService.length === 0 ? <p className="py-6 text-center text-sm text-ink-muted">{t('common.noData')}</p> : (
            <ul className="space-y-2.5">
              {d.byService.map((s) => (
                <li key={s.id ?? 'none'}>
                  <div className="mb-1 flex justify-between text-sm"><span>{s.name ?? t('growth.home.noService')}</span><b className="tabular-nums">{s.leads}</b></div>
                  <div className="h-2 rounded-full bg-surface-sunken"><div className="h-2 rounded-full bg-primary-500" style={{ width: `${(s.leads / maxSvc) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t('growth.home.byStatus')} />
          <ul className="space-y-2">
            {LEAD_STATUSES.map((s) => (
              <li key={s}>
                <button className="flex w-full items-center justify-between rounded-lg px-1 py-0.5 text-sm hover:bg-surface-subtle" onClick={() => nav(`/growth/leads?status=${s}`)}>
                  <Badge tone={statusTone[s]}>{t(`growth.status.${s}`)}</Badge><b className="tabular-nums">{d.byStatus[s]}</b>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title={t('growth.home.roadmap')} />
          <p className="text-sm leading-relaxed text-ink-soft">{t('growth.home.roadmapDone')}</p>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">{t('growth.home.roadmapNext')}</p>
        </Card>
      </div>
    </div>
  );
}
