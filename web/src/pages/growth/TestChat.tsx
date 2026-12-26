import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCcw, Send } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { usd } from '@/lib/growth';
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Textarea } from '@/components/ui';

interface Line { from: 'me' | 'agent' | 'note'; text: string }
interface SimResult { replies: string[]; actions: { name: string; input?: unknown }[]; costUsd: number; mode: 'AGENT' | 'HUMAN'; skipped?: string }

/** Talk to the real social agent (real knowledge, real AI) without sending anything to a customer or creating a lead. */
export default function TestChat() {
  const { t } = useTranslation();
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState('');
  const [cost, setCost] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [lines.length]);
  const send = useApiMutation((msg: string) => api.post<SimResult>('/growth/simulate', { text: msg }), {
    success: false,
    onSuccess: (r) => {
      setCost((c) => c + (r.costUsd ?? 0));
      const add: Line[] = r.replies.map((x) => ({ from: 'agent', text: x }));
      for (const a of r.actions ?? []) add.push({ from: 'note', text: `${t('growth.test.action')}: ${t(`growth.test.tools.${a.name}`, { defaultValue: a.name })}` });
      if (r.mode === 'HUMAN') add.push({ from: 'note', text: t('growth.test.handedOff') });
      if (r.skipped && !r.replies.length) add.push({ from: 'note', text: t('growth.test.skipped', { r: r.skipped }) });
      setLines((l) => [...l, ...add]);
    },
  });
  const reset = useApiMutation(() => api.post('/growth/simulate', { reset: true }), { success: false, onSuccess: () => { setLines([]); setCost(0); } });
  const go = () => {
    const msg = text.trim();
    if (!msg || send.isPending) return;
    setLines((l) => [...l, { from: 'me', text: msg }]);
    setText('');
    send.mutate(msg);
  };
  return (
    <div>
      <PageHeader title={t('growth.test.title')} subtitle={t('growth.test.subtitle')}
        actions={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} loading={reset.isPending} onClick={() => reset.mutate(undefined)}>{t('growth.test.reset')}</Button>} />
      <Card padded={false} className="mx-auto flex h-[calc(100vh-13rem)] min-h-[420px] max-w-3xl flex-col">
        <CardHeader className="border-b border-line px-4 py-3" title={t('growth.test.chat')} actions={<Badge>{t('growth.test.cost')}: {usd(cost)}</Badge>} />
        <div className="flex-1 space-y-2 overflow-y-auto bg-surface-subtle p-3">
          {!lines.length && <EmptyState title={t('growth.test.empty')} description={t('growth.test.emptyHint')} />}
          {lines.map((l, i) => l.from === 'note'
            ? <p key={i} className="text-center text-xs text-violet-700">{l.text}</p>
            : <div key={i} className={l.from === 'me' ? 'flex justify-start' : 'flex justify-end'}><p className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm shadow-sm ${l.from === 'me' ? 'bg-white' : 'bg-primary-50'}`}>{l.text}</p></div>)}
          {send.isPending && <p className="text-end text-xs text-ink-muted">{t('growth.test.typing')}</p>}
          <div ref={end} />
        </div>
        <div className="flex items-end gap-2 border-t border-line p-3">
          <Textarea rows={2} className="flex-1" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('growth.test.placeholder')} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }} />
          <Button icon={<Send className="h-4 w-4" />} loading={send.isPending} disabled={!text.trim()} onClick={go}>{t('growth.inbox.send')}</Button>
        </div>
      </Card>
    </div>
  );
}
