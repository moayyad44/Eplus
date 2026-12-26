import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Copy, KeyRound, RefreshCcw, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { fmtDateTime } from '@/lib/format';
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, PageHeader, PageLoader, useConfirm } from '@/components/ui';

const KEYS = ['syncSecret', 'anthropicKey', 'metaAppSecret', 'metaVerifyToken', 'waToken', 'pageToken', 'elevenlabsKey', 'voiceWebhookSecret'] as const;
type KeyName = (typeof KEYS)[number] | 'voiceToolSecret';
const IDS = ['metaAppId', 'waPhoneNumberId', 'pageId', 'igAccountId', 'graphVersion'] as const;

interface Conn {
  engineUrl: string; metaAppId: string; waPhoneNumberId: string; pageId: string; igAccountId: string; graphVersion: string; updatedAt: string | null;
  keys: Record<KeyName, { set: boolean; hint: string | null; readable: boolean | null }>;
  webhooks: { meta: string; voicePostCall: string; voiceInitiation: string; voiceTools: string } | null;
  engine: { connected: boolean; reason?: string; error?: string; keys?: Record<string, boolean>; lastWebhook?: Record<string, number | null>; snapshotAt?: string | null; pendingEvents?: number };
  sync: { lastOkAt: string | null; lastError: string | null; lastErrorAt: string | null; snapshotAt: string | null; cursor: number };
}

export const copy = async (text: string, done: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    window.prompt('', text);
  }
};

/** Where the clinic enters the accounts' keys. Keys are stored encrypted and never shown again (only their last 4 characters). */
export default function Connections() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['growth', 'connections'], queryFn: () => api.get<Conn>('/growth/connections') });
  const [ids, setIds] = useState<Record<string, string>>({});
  const [keys, setKeys] = useState<Partial<Record<KeyName, string>>>({});
  useEffect(() => {
    if (q.data) setIds({ engineUrl: q.data.engineUrl, ...Object.fromEntries(IDS.map((k) => [k, q.data[k]])) });
  }, [q.data]);
  const save = useApiMutation((body: object) => api.put<Conn>('/growth/connections', body), { invalidate: [['growth', 'connections'], ['growth', 'overview']], onSuccess: () => setKeys({}) });
  const sync = useApiMutation(() => api.post('/growth/sync/run'), { invalidate: [['growth', 'connections'], ['growth', 'overview']], success: t('growth.conn.synced') });
  const confirm = useConfirm();
  const rotate = useApiMutation(() => api.put<Conn>('/growth/connections', { keys: { voiceToolSecret: null } }), { invalidate: [['growth', 'connections']], success: t('growth.conn.newKeyDone') });
  const reveal = useApiMutation(() => api.post<{ key: string }>('/growth/connections/reveal-voice-key'), { success: false, onSuccess: (r) => copy(r.key, t('growth.conn.copied')) });
  if (q.isLoading) return <PageLoader />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const c = q.data;
  const entered = Object.fromEntries(Object.entries(keys).filter(([, v]) => v?.trim()).map(([k, v]) => [k, v!.trim()]));
  const changed = Object.keys(entered).length > 0 || ['engineUrl', ...IDS].some((k) => (ids[k] ?? '') !== (c[k as keyof Conn] ?? ''));
  const status = (ok: boolean | undefined, label: string) => (
    <div className="flex items-center justify-between gap-2 py-1.5 text-sm">
      <span>{label}</span>
      {ok ? <Badge tone="success"><CheckCircle2 className="h-3.5 w-3.5" />{t('growth.conn.ok')}</Badge> : <Badge><XCircle className="h-3.5 w-3.5" />{t('growth.conn.missing')}</Badge>}
    </div>
  );
  const ek = c.engine.keys ?? {};
  return (
    <div>
      <PageHeader title={t('growth.conn.title')} subtitle={t('growth.conn.subtitle')}
        actions={<>
          <Button variant="outline" icon={<RefreshCcw className="h-4 w-4" />} loading={sync.isPending} disabled={!c.engineUrl} onClick={() => sync.mutate(undefined)}>{t('growth.conn.syncNow')}</Button>
          <Button loading={save.isPending} disabled={!changed} onClick={() => save.mutate({ ...ids, ...(Object.keys(entered).length && { keys: entered }) })}>{t('common.saveChanges')}</Button>
        </>} />
      <p className="mb-4 rounded-xl bg-primary-50 p-3 text-sm text-primary-800">{t('growth.conn.safety')}</p>
      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title={t('growth.conn.engine')} subtitle={t('growth.conn.engineHint')} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('growth.conn.engineUrl')} className="sm:col-span-2"><Input dir="ltr" placeholder="https://eplus-growth-engine.xxxx.workers.dev" value={ids.engineUrl ?? ''} onChange={(e) => setIds({ ...ids, engineUrl: e.target.value })} /></Field>
            <KeyField name="syncSecret" c={c} keys={keys} setKeys={setKeys} />
          </div>
          <CardHeader className="mt-6" title={t('growth.conn.meta')} subtitle={t('growth.conn.metaHint')} />
          <div className="grid gap-4 sm:grid-cols-2">
            {IDS.map((k) => <Field key={k} label={t(`growth.conn.fields.${k}`)}><Input dir="ltr" value={ids[k] ?? ''} onChange={(e) => setIds({ ...ids, [k]: e.target.value })} /></Field>)}
            {(['metaAppSecret', 'metaVerifyToken', 'waToken', 'pageToken'] as const).map((k) => <KeyField key={k} name={k} c={c} keys={keys} setKeys={setKeys} />)}
          </div>
          <CardHeader className="mt-6" title={t('growth.conn.ai')} />
          <div className="grid gap-4 sm:grid-cols-2">
            {(['anthropicKey', 'elevenlabsKey', 'voiceWebhookSecret'] as const).map((k) => <KeyField key={k} name={k} c={c} keys={keys} setKeys={setKeys} />)}
            <Field label={t('growth.conn.fields.voiceToolSecret')} hint={t('growth.conn.voiceToolHint')}>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" icon={<KeyRound className="h-4 w-4" />} disabled={!c.keys.voiceToolSecret?.set} loading={reveal.isPending} onClick={() => reveal.mutate(undefined)}>{t('growth.conn.copyKey')}</Button>
                <Button variant="ghost" icon={<RefreshCcw className="h-4 w-4" />} disabled={!c.keys.voiceToolSecret?.set} loading={rotate.isPending} onClick={async () => { if (await confirm({ message: t('growth.conn.newKeyConfirm') })) rotate.mutate(undefined); }}>{t('growth.conn.newKey')}</Button>
              </div>
            </Field>
          </div>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title={t('growth.conn.status')} />
            {c.engine.connected ? <Badge tone="success">{t('growth.conn.engineOk')}</Badge> : <Badge tone="danger">{c.engine.reason === 'NOT_CONFIGURED' ? t('growth.conn.notConfigured') : c.engine.error ?? t('growth.conn.engineDown')}</Badge>}
            <div className="mt-3 space-y-0.5 text-xs text-ink-muted">
              <p>{t('growth.conn.lastSync')}: {fmtDateTime(c.sync.lastOkAt)}</p>
              {c.sync.lastError && <p className="text-danger-700">{t('growth.conn.lastError')}: {c.sync.lastError} ({fmtDateTime(c.sync.lastErrorAt)})</p>}
              <p>{t('growth.conn.snapshotAt')}: {fmtDateTime(c.sync.snapshotAt)}</p>
              {c.engine.connected && <p>{t('growth.conn.pending')}: {c.engine.pendingEvents ?? 0}</p>}
            </div>
            {c.engine.connected && (
              <div className="mt-3 divide-y divide-line/60 border-t border-line pt-2">
                {status(ek.anthropicKey, t('growth.conn.fields.anthropicKey'))}
                {status(ek.metaAppSecret, t('growth.conn.fields.metaAppSecret'))}
                {status(ek.waToken && ek.waPhoneNumberId, t('growth.channel.WHATSAPP'))}
                {status(ek.pageToken, `${t('growth.channel.MESSENGER')} / ${t('growth.channel.INSTAGRAM')}`)}
                {status(ek.elevenlabsKey, t('growth.conn.fields.elevenlabsKey'))}
                {status(Boolean(c.engine.lastWebhook && Object.values(c.engine.lastWebhook).some(Boolean)), t('growth.conn.webhookSeen'))}
              </div>
            )}
          </Card>
          {c.webhooks && (
            <Card>
              <CardHeader title={t('growth.conn.webhooks')} subtitle={t('growth.conn.webhooksHint')} />
              {(['meta', 'voicePostCall', 'voiceInitiation'] as const).map((k) => (
                <div key={k} className="mb-3">
                  <p className="text-xs font-semibold text-ink-muted">{t(`growth.conn.hooks.${k}`)}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <code dir="ltr" className="flex-1 truncate rounded-lg bg-surface-sunken px-2 py-1 text-xs">{c.webhooks![k]}</code>
                    <Button size="sm" variant="ghost" icon={<Copy className="h-4 w-4" />} onClick={() => copy(c.webhooks![k], t('growth.conn.copied'))}>{t('growth.conn.copy')}</Button>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function KeyField({ name, c, keys, setKeys }: { name: KeyName; c: Conn; keys: Partial<Record<KeyName, string>>; setKeys: (k: Partial<Record<KeyName, string>>) => void }) {
  const { t } = useTranslation();
  const k = c.keys[name];
  return (
    <Field label={t(`growth.conn.fields.${name}`)} hint={k?.set ? `${t('growth.conn.stored')} ${k.hint ?? ''}${k.readable === false ? ` — ${t('growth.conn.unreadable')}` : ''}` : t('growth.conn.notStored')}>
      <Input dir="ltr" type="password" autoComplete="new-password" placeholder={k?.set ? '••••••••' : ''} value={keys[name] ?? ''} onChange={(e) => setKeys({ ...keys, [name]: e.target.value })} />
    </Field>
  );
}
