import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { Button, Card, CardHeader, ErrorState, Field, Input, PageHeader, PageLoader, Select, Switch, Textarea } from '@/components/ui';

interface AgentCfg { enabled: boolean; model: string; dailyCapUsd: number }
interface Config {
  agents: { voice: AgentCfg & { mode: 'AFTER_HOURS' | 'NO_ANSWER' | 'ALWAYS' }; social: AgentCfg & { whatsapp: boolean; messenger: boolean; instagram: boolean }; cmo: AgentCfg };
  disclosure: string; handoffMessage: string; unknownAnswerMessage: string; emergencyMessage: string; emergencyKeywords: string[];
  followUp: { enabled: boolean; delaysHours: number[]; maxAttempts: number; quietStart: string; quietEnd: string; requireConsent: boolean };
  privacy: { cloudRetentionDays: number };
}

export default function Agents() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['growth', 'config'], queryFn: () => api.get<Config>('/growth/config') });
  const [c, setC] = useState<Config | null>(null);
  const [keywords, setKeywords] = useState('');
  const [delays, setDelays] = useState('');
  useEffect(() => {
    if (!q.data) return;
    setC(q.data);
    setKeywords(q.data.emergencyKeywords.join('\n'));
    setDelays(q.data.followUp.delaysHours.join(', '));
  }, [q.data]);
  const save = useApiMutation(() => api.put<Config>('/growth/config', {
    ...c,
    emergencyKeywords: keywords.split('\n').map((s) => s.trim()).filter(Boolean),
    followUp: { ...c!.followUp, delaysHours: delays.split(/[,،\s]+/).map(Number).filter((n) => n > 0) },
  }), { invalidate: [['growth', 'config'], ['growth', 'overview']] });
  if (q.isLoading || (!c && !q.error)) return <PageLoader />;
  if (q.error || !c) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const ro = !can('growth.agents.manage');
  const agent = <K extends keyof Config['agents']>(k: K, patch: Partial<Config['agents'][K]>) => setC({ ...c, agents: { ...c.agents, [k]: { ...c.agents[k], ...patch } } });
  const common = (k: keyof Config['agents']) => (
    <>
      <Switch label={t('growth.agents.enabled')} checked={c.agents[k].enabled} disabled={ro} onChange={(v) => agent(k, { enabled: v })} />
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label={t('growth.agents.model')}><Input dir="ltr" value={c.agents[k].model} disabled={ro} onChange={(e) => agent(k, { model: e.target.value })} /></Field>
        <Field label={t('growth.agents.cap')} hint={t('growth.agents.capHint')}><Input type="number" min={0} step="0.5" value={c.agents[k].dailyCapUsd} disabled={ro} onChange={(e) => agent(k, { dailyCapUsd: Number(e.target.value) })} /></Field>
      </div>
    </>
  );
  return (
    <div>
      <PageHeader title={t('growth.agents.title')} subtitle={t('growth.agents.subtitle')} actions={!ro && <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>{t('common.saveChanges')}</Button>} />
      <p className="mb-4 rounded-xl bg-warning-50 p-3 text-sm text-warning-700">{t('growth.agents.notConnected')}</p>
      <div className="grid gap-5 xl:grid-cols-3">
        <Card>
          <CardHeader title={t('growth.home.social')} />
          {common('social')}
          <p className="mb-2 mt-4 text-sm font-semibold">{t('growth.agents.channels')}</p>
          <div className="space-y-2">
            {(['whatsapp', 'messenger', 'instagram'] as const).map((ch) => <Switch key={ch} label={t(`growth.agents.${ch}`)} checked={c.agents.social[ch]} disabled={ro} onChange={(v) => agent('social', { [ch]: v })} />)}
          </div>
        </Card>
        <Card>
          <CardHeader title={t('growth.home.voice')} />
          {common('voice')}
          <Field label={t('growth.agents.voiceMode')} className="mt-3">
            <Select value={c.agents.voice.mode} disabled={ro} onChange={(e) => agent('voice', { mode: e.target.value as Config['agents']['voice']['mode'] })}>
              {(['NO_ANSWER', 'AFTER_HOURS', 'ALWAYS'] as const).map((m) => <option key={m} value={m}>{t(`growth.agents.modes.${m}`)}</option>)}
            </Select>
          </Field>
        </Card>
        <Card>
          <CardHeader title={t('growth.home.cmo')} />
          {common('cmo')}
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title={t('growth.agents.messages')} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('growth.agents.disclosure')}><Textarea rows={3} value={c.disclosure} disabled={ro} onChange={(e) => setC({ ...c, disclosure: e.target.value })} /></Field>
            <Field label={t('growth.agents.handoff')}><Textarea rows={3} value={c.handoffMessage} disabled={ro} onChange={(e) => setC({ ...c, handoffMessage: e.target.value })} /></Field>
            <Field label={t('growth.agents.unknown')}><Textarea rows={3} value={c.unknownAnswerMessage} disabled={ro} onChange={(e) => setC({ ...c, unknownAnswerMessage: e.target.value })} /></Field>
            <Field label={t('growth.agents.emergency')}><Textarea rows={3} value={c.emergencyMessage} disabled={ro} onChange={(e) => setC({ ...c, emergencyMessage: e.target.value })} /></Field>
          </div>
        </Card>
        <Card>
          <CardHeader title={t('growth.agents.keywords')} />
          <Field hint={t('growth.agents.keywordsHint')}><Textarea rows={9} value={keywords} disabled={ro} onChange={(e) => setKeywords(e.target.value)} /></Field>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title={t('growth.agents.followUp')} />
          <Switch label={t('growth.agents.followEnabled')} checked={c.followUp.enabled} disabled={ro} onChange={(v) => setC({ ...c, followUp: { ...c.followUp, enabled: v } })} />
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label={t('growth.agents.delays')}><Input dir="ltr" value={delays} disabled={ro} onChange={(e) => setDelays(e.target.value)} /></Field>
            <Field label={t('growth.agents.maxAttempts')}><Input type="number" min={0} max={5} value={c.followUp.maxAttempts} disabled={ro} onChange={(e) => setC({ ...c, followUp: { ...c.followUp, maxAttempts: Number(e.target.value) } })} /></Field>
            <Field label={`${t('growth.agents.quiet')} — ${t('growth.agents.quietFrom')}`}><Input type="time" value={c.followUp.quietStart} disabled={ro} onChange={(e) => setC({ ...c, followUp: { ...c.followUp, quietStart: e.target.value } })} /></Field>
            <Field label={`${t('growth.agents.quiet')} — ${t('growth.agents.quietTo')}`}><Input type="time" value={c.followUp.quietEnd} disabled={ro} onChange={(e) => setC({ ...c, followUp: { ...c.followUp, quietEnd: e.target.value } })} /></Field>
          </div>
          <Switch className="mt-3" label={t('growth.agents.requireConsent')} checked={c.followUp.requireConsent} disabled={ro} onChange={(v) => setC({ ...c, followUp: { ...c.followUp, requireConsent: v } })} />
        </Card>
        <Card>
          <CardHeader title={t('growth.agents.privacy')} />
          <Field label={t('growth.agents.retention')}><Input type="number" min={1} max={365} value={c.privacy.cloudRetentionDays} disabled={ro} onChange={(e) => setC({ ...c, privacy: { cloudRetentionDays: Number(e.target.value) } })} /></Field>
        </Card>
      </div>
    </div>
  );
}
