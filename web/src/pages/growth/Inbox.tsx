import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, ArrowRight, Bot, CheckCheck, FileText, Hand, Inbox as InboxIcon, Send, UserRound } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { fmtDateTime, fmtTime } from '@/lib/format';
import { statusTone, type Conversation, type ConversationDetail, type ConvMessage } from '@/lib/growth';
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, SearchInput, Segmented, Select, Skeleton, Textarea } from '@/components/ui';

type Filter = 'all' | 'attention' | 'human' | 'unread';

/** Unified inbox: WhatsApp, Messenger and Instagram in one list. Staff can answer, take a chat over, or hand it back. */
export default function Inbox() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const selected = params.get('c');
  const [filter, setFilter] = useState<Filter>('all');
  const [channel, setChannel] = useState('');
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: ['growth', 'inbox', filter, channel, q],
    queryFn: () => api.get<{ items: Conversation[]; attention: number }>('/growth/inbox', { filter, channel: channel || undefined, q: q || undefined }),
    refetchInterval: 10_000,
  });
  const open = (id: string | null) => setParams(id ? { c: id } : {});
  return (
    <div>
      <PageHeader title={t('growth.inbox.title')} subtitle={t('growth.inbox.subtitle')} />
      <div className="grid gap-4 lg:grid-cols-[minmax(280px,380px)_1fr]">
        <Card padded={false} className={clsx('flex min-h-[60vh] flex-col', selected && 'hidden lg:flex')}>
          <div className="space-y-2 border-b border-line p-3">
            <Segmented value={filter} onChange={setFilter} items={(['all', 'attention', 'human', 'unread'] as const).map((f) => ({ key: f, label: f === 'attention' && list.data?.attention ? `${t(`growth.inbox.filter.${f}`)} (${list.data.attention})` : t(`growth.inbox.filter.${f}`) }))} />
            <div className="flex gap-2">
              <SearchInput value={q} onChange={setQ} placeholder={t('growth.leads.search')} className="flex-1" />
              <Select value={channel} onChange={(e) => setChannel(e.target.value)} className="w-32" aria-label={t('growth.leads.source')}>
                <option value="">{t('growth.leads.any')}</option>
                {(['WHATSAPP', 'MESSENGER', 'INSTAGRAM'] as const).map((c) => <option key={c} value={c}>{t(`growth.channel.${c}`)}</option>)}
              </Select>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {list.isLoading ? <Skeleton className="m-3 h-40" /> : list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? <EmptyState icon={<InboxIcon className="h-8 w-8" />} title={t('growth.inbox.empty')} description={t('growth.inbox.emptyHint')} /> : (
              <ul className="divide-y divide-line">
                {list.data.items.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => open(c.id)} className={clsx('w-full px-3 py-3 text-start hover:bg-surface-subtle', selected === c.id && 'bg-primary-50')}>
                      <div className="flex items-center gap-2">
                        {c.urgent ? <AlertTriangle className="h-4 w-4 shrink-0 text-danger-600" /> : null}
                        <span className={clsx('truncate text-sm', c.unread ? 'font-bold' : 'font-semibold')}>{c.lead?.fullName ?? c.displayName ?? c.externalId}</span>
                        <span className="ms-auto shrink-0 text-[11px] text-ink-muted">{fmtTime(c.lastMessageAt)}</span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-ink-soft">{c.preview ?? '—'}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge>{t(`growth.channel.${c.channel}`)}</Badge>
                        <Badge tone={c.mode === 'HUMAN' ? 'warning' : 'primary'}>{t(`growth.inbox.mode.${c.mode}`)}</Badge>
                        {c.needsAttention && <Badge tone="danger">{t('growth.inbox.needsAttention')}</Badge>}
                        {c.unread > 0 && <Badge tone="info">{c.unread}</Badge>}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
        <div className={clsx(!selected && 'hidden lg:block')}>
          {selected ? <ConversationPane id={selected} onBack={() => open(null)} /> : <Card className="flex min-h-[60vh] items-center justify-center"><EmptyState title={t('growth.inbox.pick')} /></Card>}
        </div>
      </div>
    </div>
  );
}

function ConversationPane({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['growth', 'conversation', id], queryFn: () => api.get<ConversationDetail>(`/growth/inbox/${id}`), refetchInterval: 5_000 });
  const [text, setText] = useState('');
  const [templateOpen, setTemplateOpen] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const inv = [['growth', 'conversation', id], ['growth', 'inbox']];
  const reply = useApiMutation((body: { text?: string; template?: { name: string; language: string; params?: string[] } }) => api.post(`/growth/inbox/${id}/reply`, body), { invalidate: inv, success: t('growth.inbox.sent'), onSuccess: () => { setText(''); setTemplateOpen(false); } });
  const mode = useApiMutation((m: 'AGENT' | 'HUMAN') => api.post(`/growth/inbox/${id}/mode`, { mode: m }), { invalidate: inv });
  const resolve = useApiMutation(() => api.post(`/growth/inbox/${id}/resolve`), { invalidate: inv });
  const count = q.data?.messages.length ?? 0;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [count, id]);
  if (q.isLoading) return <Card><Skeleton className="h-96" /></Card>;
  if (q.error || !q.data) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  const c = q.data;
  const manage = can('growth.leads.manage');
  const isWa = c.channel === 'WHATSAPP';
  return (
    <Card padded={false} className="flex h-[calc(100vh-11rem)] min-h-[480px] flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <button className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-sunken lg:hidden" onClick={onBack} aria-label={t('common.back')}><ArrowRight className="h-5 w-5 ltr:rotate-180" /></button>
        <div className="min-w-0">
          <p className="truncate font-bold">{c.lead?.fullName ?? c.displayName ?? c.externalId}</p>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
            <span>{t(`growth.channel.${c.channel}`)}</span>
            {isWa && <span dir="ltr">+{c.externalId}</span>}
            {c.lead && <><Badge tone={statusTone[c.lead.status]}>{t(`growth.status.${c.lead.status}`)}</Badge><Link className="text-primary-700 hover:underline" to={`/growth/leads/${c.lead.id}`}>{t('growth.inbox.openLead')}</Link></>}
          </p>
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <Badge tone={c.mode === 'HUMAN' ? 'warning' : 'primary'}>{c.mode === 'HUMAN' ? <UserRound className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}{t(`growth.inbox.mode.${c.mode}`)}</Badge>
          {manage && (c.mode === 'AGENT'
            ? <Button size="sm" variant="outline" icon={<Hand className="h-4 w-4" />} loading={mode.isPending} onClick={() => mode.mutate('HUMAN')}>{t('growth.inbox.takeOver')}</Button>
            : <Button size="sm" variant="outline" icon={<Bot className="h-4 w-4" />} loading={mode.isPending} onClick={() => mode.mutate('AGENT')}>{t('growth.inbox.handBack')}</Button>)}
          {manage && c.needsAttention && <Button size="sm" variant="ghost" icon={<CheckCheck className="h-4 w-4" />} loading={resolve.isPending} onClick={() => resolve.mutate(undefined)}>{t('growth.inbox.resolve')}</Button>}
        </div>
      </div>
      {c.needsAttention && c.attentionReason && <p className={clsx('px-3 py-2 text-xs', c.urgent ? 'bg-danger-50 text-danger-700' : 'bg-warning-50 text-warning-700')}>{c.attentionReason}</p>}
      <div className="flex-1 space-y-2 overflow-y-auto bg-surface-subtle p-3">
        {c.messages.map((m) => <Bubble key={m.id} m={m} />)}
        <div ref={end} />
      </div>
      {manage && (
        <div className="border-t border-line p-3">
          {!c.windowOpen && (
            <p className="mb-2 rounded-lg bg-warning-50 p-2 text-xs text-warning-700">{isWa ? t('growth.inbox.windowClosedWa') : t('growth.inbox.windowClosedMeta')}</p>
          )}
          <div className="flex items-end gap-2">
            <Textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('growth.inbox.placeholder')} className="flex-1"
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) reply.mutate({ text: text.trim() }); }} />
            <div className="flex flex-col gap-2">
              <Button icon={<Send className="h-4 w-4" />} loading={reply.isPending} disabled={!text.trim()} onClick={() => reply.mutate({ text: text.trim() })}>{t('growth.inbox.send')}</Button>
              {isWa && <Button size="sm" variant="ghost" icon={<FileText className="h-4 w-4" />} onClick={() => setTemplateOpen(true)}>{t('growth.inbox.template')}</Button>}
            </div>
          </div>
          <p className="mt-1 text-[11px] text-ink-muted">{c.mode === 'AGENT' ? t('growth.inbox.replyTakesOver') : t('growth.inbox.humanHint')}</p>
        </div>
      )}
      {templateOpen && <TemplateDialog initial={c.template} pending={reply.isPending} onClose={() => setTemplateOpen(false)} onSend={(tpl) => reply.mutate({ template: tpl })} />}
    </Card>
  );
}

function Bubble({ m }: { m: ConvMessage }) {
  const { t } = useTranslation();
  const out = m.direction === 'OUT';
  const by = typeof m.meta?.by === 'string' ? m.meta.by : null;
  return (
    <div className={clsx('flex', out ? 'justify-end' : 'justify-start')}>
      <div className={clsx('max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm', !out ? 'bg-white' : m.author === 'AGENT' ? 'bg-primary-50' : m.author === 'SYSTEM' ? 'bg-violet-50' : 'bg-success-50')}>
        {m.type !== 'text' && <p className="mb-0.5 text-[11px] font-semibold text-ink-muted">{t(`growth.inbox.type.${['image', 'audio', 'template'].includes(m.type) ? m.type : 'other'}`)}</p>}
        <p className="whitespace-pre-wrap break-words">{m.body ?? '—'}</p>
        <p className="mt-1 flex items-center gap-1.5 text-[10px] text-ink-muted">
          <span>{t(`growth.inbox.author.${m.author}`)}{by ? ` — ${by}` : ''}</span>
          <span>{fmtDateTime(m.at)}</span>
          {m.status && out && <span>· {t(`growth.inbox.status.${['sent', 'delivered', 'read', 'failed'].includes(m.status) ? m.status : 'sent'}`)}</span>}
        </p>
      </div>
    </div>
  );
}

function TemplateDialog({ initial, pending, onClose, onSend }: { initial: { name: string; language: string }; pending: boolean; onClose: () => void; onSend: (t: { name: string; language: string; params?: string[] }) => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState({ name: initial.name, language: initial.language || 'ar', params: '' });
  const params = v.params.split('\n').map((s) => s.trim()).filter(Boolean);
  return (
    <Dialog open onClose={onClose} title={t('growth.inbox.template')} subtitle={t('growth.inbox.templateHint')}
      footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={pending} disabled={!v.name.trim()} onClick={() => onSend({ name: v.name.trim(), language: v.language.trim(), ...(params.length && { params }) })}>{t('growth.inbox.send')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('growth.inbox.templateName')} required><Input dir="ltr" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label={t('growth.inbox.templateLang')}><Input dir="ltr" value={v.language} onChange={(e) => setV({ ...v, language: e.target.value })} /></Field>
        <Field label={t('growth.inbox.templateParams')} className="sm:col-span-2"><Textarea rows={3} value={v.params} onChange={(e) => setV({ ...v, params: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}
