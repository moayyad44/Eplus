import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { addDays, fmtDay, money, ymd } from '@/lib/format';
import { CHANNELS, usd } from '@/lib/growth';
import { Button, Card, CardHeader, DateRangePicker, Dialog, EmptyState, ErrorState, Field, IconButton, Input, PageHeader, Select, Skeleton, StatCard, useConfirm, type Range } from '@/components/ui';

interface AdSpend { id: string; date: string; channel: string | null; platform: string; campaign: string | null; amount: string; notes: string | null }
interface Usage { day: string; agent: string; costUsd: number; inputTokens: number; outputTokens: number; cacheRead: number; calls: number }

/** What the growth system costs: ad spend (entered by the clinic) and the AI agents' spending (recorded by the system). */
export default function Spend() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const confirm = useConfirm();
  const [range, setRange] = useState<Range>({ from: ymd(addDays(new Date(), -29)), to: ymd() });
  const [adding, setAdding] = useState(false);
  const ads = useQuery({ queryKey: ['growth', 'ad-spend', range], queryFn: () => api.get<AdSpend[]>('/growth/ad-spend', { ...range }) });
  const usage = useQuery({ queryKey: ['growth', 'usage', range], queryFn: () => api.get<Usage[]>('/growth/usage', { ...range }) });
  const del = useApiMutation((id: string) => api.del(`/growth/ad-spend/${id}`), { invalidate: [['growth', 'ad-spend'], ['growth', 'metrics']] });
  const adTotal = (ads.data ?? []).reduce((a, r) => a + Number(r.amount), 0);
  const aiBy = (usage.data ?? []).reduce<Record<string, number>>((a, u) => ({ ...a, [u.agent]: (a[u.agent] ?? 0) + u.costUsd }), {});
  const manage = can('growth.agents.manage');
  return (
    <div>
      <PageHeader title={t('growth.spend.title')} subtitle={t('growth.spend.subtitle')} actions={manage && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>{t('growth.spend.add')}</Button>} />
      <div className="mb-4"><DateRangePicker value={range} onChange={setRange} /></div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label={t('growth.spend.ads')} value={money(adTotal)} />
        <StatCard label={t('growth.home.social')} value={usd(aiBy.social ?? 0)} tone="violet" />
        <StatCard label={t('growth.home.voice')} value={usd(aiBy.voice ?? 0)} tone="violet" />
        <StatCard label={t('growth.home.cmo')} value={usd(aiBy.cmo ?? 0)} tone="violet" />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title={t('growth.spend.ads')} subtitle={t('growth.spend.adsHint')} />
          {ads.isLoading ? <Skeleton className="h-32" /> : ads.error ? <ErrorState error={ads.error} onRetry={() => ads.refetch()} /> : !ads.data?.length ? <EmptyState title={t('growth.spend.noAds')} /> : (
            <ul className="divide-y divide-line">
              {ads.data.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{r.platform}{r.campaign ? ` — ${r.campaign}` : ''}</p>
                    <p className="text-xs text-ink-muted">{fmtDay(r.date)} · {r.channel ? t(`growth.channel.${r.channel}`) : t('growth.spend.allChannels')}{r.notes ? ` · ${r.notes}` : ''}</p>
                  </div>
                  <span className="font-bold">{money(r.amount)}</span>
                  {manage && <IconButton label={t('common.delete')} variant="ghost" size="sm" onClick={async () => { if (await confirm({ message: `${r.platform} — ${money(r.amount)}`, danger: true })) del.mutate(r.id); }}><Trash2 className="h-4 w-4" /></IconButton>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title={t('growth.spend.ai')} subtitle={t('growth.spend.aiHint')} />
          {usage.isLoading ? <Skeleton className="h-32" /> : usage.error ? <ErrorState error={usage.error} onRetry={() => usage.refetch()} /> : !usage.data?.length ? <EmptyState title={t('growth.spend.noUsage')} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-xs text-ink-muted"><th className="py-2 text-start">{t('growth.spend.day')}</th><th className="text-start">{t('growth.spend.agent')}</th><th className="text-start">{t('growth.spend.calls')}</th><th className="text-start">{t('growth.spend.cost')}</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {usage.data.map((u) => <tr key={`${u.day}-${u.agent}`}><td className="py-1.5">{fmtDay(u.day)}</td><td>{t(`growth.spend.agents.${u.agent}`, { defaultValue: u.agent })}</td><td>{u.calls}</td><td>{usd(u.costUsd)}</td></tr>)}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
      {adding && <AddSpend onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddSpend({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState({ date: ymd(), channel: '', platform: 'Meta', campaign: '', amount: '', notes: '' });
  const save = useApiMutation(() => api.post('/growth/ad-spend', { ...v, channel: v.channel || null, amount: Number(v.amount) }), { invalidate: [['growth', 'ad-spend'], ['growth', 'metrics']], onSuccess: onClose });
  const fe = save.fieldErrors;
  return (
    <Dialog open onClose={onClose} title={t('growth.spend.add')}
      footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={save.isPending} disabled={!(Number(v.amount) > 0) || v.platform.trim().length < 2} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('growth.spend.day')} required error={fe.date}><Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        <Field label={t('growth.spend.amount')} required error={fe.amount}><Input type="number" min={0} step="0.001" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
        <Field label={t('growth.spend.platform')} required error={fe.platform}><Input value={v.platform} onChange={(e) => setV({ ...v, platform: e.target.value })} /></Field>
        <Field label={t('growth.leads.source')}><Select value={v.channel} onChange={(e) => setV({ ...v, channel: e.target.value })}><option value="">{t('growth.spend.allChannels')}</option>{CHANNELS.map((c) => <option key={c} value={c}>{t(`growth.channel.${c}`)}</option>)}</Select></Field>
        <Field label={t('growth.spend.campaign')}><Input value={v.campaign} onChange={(e) => setV({ ...v, campaign: e.target.value })} /></Field>
        <Field label={t('common.notes')}><Input value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}
