import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Copy, KeyRound } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { fmtDateTime, ymd, addDays } from '@/lib/format';
import { statusTone, usd, type Call } from '@/lib/growth';
import { Badge, Button, Card, CardHeader, DateRangePicker, Dialog, EmptyState, ErrorState, PageHeader, Skeleton, Tabs, type Range } from '@/components/ui';
import { copy } from './Connections';

interface Setup { systemPrompt: string; firstMessage: string; language: string; tools: { name: string; description: string; method: string; url: string; bodySchema: unknown; dynamicVariables: Record<string, string> }[]; postCallWebhookUrl: string; initiationWebhookUrl: string }

/** Phone agent: its calls (summaries, transcripts) and the exact settings to paste into the voice platform. */
export default function Voice() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [tab, setTab] = useState<'calls' | 'setup'>('calls');
  const items = [{ key: 'calls' as const, label: t('growth.voice.calls') }, ...(can('growth.agents.manage') ? [{ key: 'setup' as const, label: t('growth.voice.setup') }] : [])];
  return (
    <div>
      <PageHeader title={t('growth.voice.title')} subtitle={t('growth.voice.subtitle')} />
      <Tabs className="mb-4" items={items} value={tab} onChange={setTab} />
      {tab === 'calls' ? <Calls /> : <SetupView />}
    </div>
  );
}

function Calls() {
  const { t } = useTranslation();
  const [range, setRange] = useState<Range>({ from: ymd(addDays(new Date(), -6)), to: ymd() });
  const [open, setOpen] = useState<Call | null>(null);
  const q = useQuery({ queryKey: ['growth', 'calls', range], queryFn: () => api.get<Call[]>('/growth/calls', { ...range }) });
  return (
    <Card>
      <div className="mb-3"><DateRangePicker value={range} onChange={setRange} /></div>
      {q.isLoading ? <Skeleton className="h-40" /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState title={t('growth.voice.noCalls')} /> : (
        <ul className="divide-y divide-line">
          {q.data.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <span dir="ltr">{c.caller ?? '—'}</span>
                  {c.lead && <Link className="text-primary-700 hover:underline" to={`/growth/leads/${c.lead.id}`}>{c.lead.fullName ?? c.lead.phone}</Link>}
                  {c.lead && <Badge tone={statusTone[c.lead.status]}>{t(`growth.status.${c.lead.status}`)}</Badge>}
                  <Badge tone={c.successful === 'success' ? 'success' : c.successful === 'failure' ? 'danger' : 'neutral'}>{t(`growth.voice.result.${c.successful === 'success' || c.successful === 'failure' ? c.successful : 'unknown'}`)}</Badge>
                </p>
                <p className="mt-1 text-sm text-ink-soft">{c.summary ?? '—'}</p>
                <p className="mt-1 text-xs text-ink-muted">{fmtDateTime(c.startedAt)} · {Math.round(c.durationSec / 60 * 10) / 10} {t('growth.voice.minutes')} · {usd(c.costUsd)}</p>
              </div>
              {Array.isArray(c.transcript) && c.transcript.length > 0 && <Button size="sm" variant="outline" onClick={() => setOpen(c)}>{t('growth.voice.transcript')}</Button>}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <Dialog open size="lg" onClose={() => setOpen(null)} title={t('growth.voice.transcript')} subtitle={fmtDateTime(open.startedAt)}>
          <div className="space-y-2">
            {open.transcript!.map((l, i) => <p key={i} className={`rounded-xl px-3 py-2 text-sm ${l.role === 'user' ? 'bg-surface-sunken' : 'bg-primary-50'}`}><span className="text-xs font-semibold text-ink-muted">{l.role === 'user' ? t('growth.inbox.author.CUSTOMER') : t('growth.inbox.author.AGENT')}: </span>{l.text}</p>)}
          </div>
        </Dialog>
      )}
    </Card>
  );
}

function SetupView() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['growth', 'voice-setup'], queryFn: () => api.get<Setup>('/growth/voice/setup'), retry: false });
  const reveal = useApiMutation(() => api.post<{ key: string }>('/growth/connections/reveal-voice-key'), { success: false, onSuccess: (r) => copy(r.key, t('growth.conn.copied')) });
  if (q.isLoading) return <Skeleton className="h-60" />;
  if (q.error || !q.data) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /><p className="mt-2 text-center text-sm"><Link className="text-primary-700 underline" to="/growth/connections">{t('growth.nav.connections')}</Link></p></Card>;
  const s = q.data;
  const block = (title: string, value: string, mono = false) => (
    <Card>
      <CardHeader title={title} actions={<Button size="sm" variant="ghost" icon={<Copy className="h-4 w-4" />} onClick={() => copy(value, t('growth.conn.copied'))}>{t('growth.conn.copy')}</Button>} />
      <pre dir={mono ? 'ltr' : 'auto'} className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-surface-sunken p-3 text-xs">{value}</pre>
    </Card>
  );
  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-primary-50 p-3 text-sm text-primary-800">{t('growth.voice.setupHint')}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" icon={<KeyRound className="h-4 w-4" />} loading={reveal.isPending} onClick={() => reveal.mutate(undefined)}>{t('growth.conn.copyKey')}</Button>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {block(t('growth.voice.prompt'), s.systemPrompt)}
        {block(t('growth.voice.firstMessage'), s.firstMessage)}
        {block(t('growth.conn.hooks.voiceInitiation'), s.initiationWebhookUrl, true)}
        {block(t('growth.conn.hooks.voicePostCall'), s.postCallWebhookUrl, true)}
      </div>
      <Card>
        <CardHeader title={t('growth.voice.tools')} subtitle={t('growth.voice.toolsHint')} />
        <ul className="divide-y divide-line">
          {s.tools.map((tool) => (
            <li key={tool.name} className="py-3">
              <p className="flex items-center gap-2 font-mono text-sm font-semibold" dir="ltr">{tool.name}<Button size="sm" variant="ghost" icon={<Copy className="h-4 w-4" />} onClick={() => copy(JSON.stringify({ name: tool.name, description: tool.description, method: tool.method, url: tool.url, body: tool.bodySchema, dynamic_variables: tool.dynamicVariables }, null, 2), t('growth.conn.copied'))}>{t('growth.conn.copy')}</Button></p>
              <p className="text-xs text-ink-soft">{tool.description}</p>
              <code dir="ltr" className="mt-1 block truncate text-[11px] text-ink-muted">{tool.method} {tool.url}</code>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
