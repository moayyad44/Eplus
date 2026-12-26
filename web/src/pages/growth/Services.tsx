import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Plus, Trash2 } from 'lucide-react';
import { AvailabilityDialog } from './Availability';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation, useDebounced } from '@/lib/hooks';
import { money } from '@/lib/format';
import { useGrowthServices, type GrowthService } from '@/lib/growth';
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, ErrorState, Field, IconButton, Input, PageHeader, Skeleton, Textarea } from '@/components/ui';

export default function Services() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const list = useGrowthServices();
  const [edit, setEdit] = useState<Partial<GrowthService> | null>(null);
  const [hours, setHours] = useState<GrowthService | null>(null);
  const canEdit = can('growth.knowledge.approve');
  return (
    <div>
      <PageHeader title={t('growth.services.title')} subtitle={t('growth.services.subtitle')} actions={canEdit && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ isActive: true, items: [] })}>{t('growth.services.new')}</Button>} />
      {list.isLoading ? <Skeleton className="h-40" /> : list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.length ? (
        <Card><EmptyState title={t('growth.services.suggestions')} /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {list.data.map((s) => (
            <Card key={s.id}>
              <button className="w-full text-start" disabled={!canEdit} onClick={() => setEdit(s)}>
                <div className="flex flex-wrap items-center gap-2">
                  <b>{s.name}</b>{!s.isActive && <Badge>{t('common.inactive')}</Badge>}
                  <Badge tone="success">{t('growth.services.knowledge')}: {s._count.knowledge}</Badge><Badge tone="primary">{t('growth.services.leads')}: {s._count.leads}</Badge>
                </div>
                {s.description && <p className="mt-2 text-sm text-ink-soft">{s.description}</p>}
                {s.audience && <p className="mt-1 text-xs text-ink-muted"><b>{t('growth.services.audience')}:</b> {s.audience}</p>}
                <ul className="mt-3 space-y-1 text-sm">
                  {s.items.length === 0 && <li className="text-xs text-ink-muted">{t('growth.services.noItems')}</li>}
                  {s.items.map((i) => (
                    <li key={i.serviceId} className="flex justify-between gap-2">
                      <span className={i.service.isActive && !i.service.deletedAt ? '' : 'line-through opacity-60'}>{i.service.name}</span>
                      <span className="tabular-nums">{money(i.service.price)} {i.publishPrice ? <Badge tone="success">{t('growth.services.publish')}</Badge> : <Badge>{t('growth.kb.priceHidden')}</Badge>}</span>
                    </li>
                  ))}
                </ul>
              </button>
              <Button size="sm" variant="outline" className="mt-3" icon={<CalendarClock className="h-4 w-4" />} onClick={() => setHours(s)}>{t('growth.hours.button')}</Button>
            </Card>
          ))}
        </div>
      )}
      {edit && <ServiceForm value={edit} onClose={() => setEdit(null)} />}
      {hours && <AvailabilityDialog service={hours} canEdit={canEdit} onClose={() => setHours(null)} />}
    </div>
  );
}

type Item = { serviceId: string; publishPrice: boolean; note: string; name: string; price: number };

function ServiceForm({ value, onClose }: { value: Partial<GrowthService>; onClose: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState({
    name: value.name ?? '', description: value.description ?? '', audience: value.audience ?? '', valueProposition: value.valueProposition ?? '', approach: value.approach ?? '',
    isActive: value.isActive ?? true, sortOrder: String(value.sortOrder ?? 0),
  });
  const [items, setItems] = useState<Item[]>((value.items ?? []).map((i) => ({ serviceId: i.serviceId, publishPrice: i.publishPrice, note: i.note ?? '', name: i.service.name, price: i.service.price })));
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const catalog = useQuery({ queryKey: ['growth', 'catalog', dq], queryFn: () => api.get<{ id: string; code: string; name: string; price: number }[]>('/growth/catalog', { q: dq }), enabled: dq.length >= 1 });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const save = useApiMutation(() => {
    const body = { ...v, sortOrder: Number(v.sortOrder) || 0, items: items.map(({ serviceId, publishPrice, note }) => ({ serviceId, publishPrice, note })) };
    return value.id ? api.put(`/growth/services/${value.id}`, body) : api.post('/growth/services', body);
  }, { invalidate: [['growth', 'services'], ['growth', 'knowledge']], onSuccess: onClose });
  return (
    <Dialog open onClose={onClose} size="xl" title={value.id ? t('growth.services.edit') : t('growth.services.new')}
      footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={save.isPending} disabled={v.name.trim().length < 2} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('growth.services.name')} required hint={!value.id ? t('growth.services.suggestions') : undefined}><Input value={v.name} onChange={set('name')} /></Field>
        <div className="flex items-end gap-4 pb-2">
          <Checkbox label={t('growth.services.active')} checked={v.isActive} onChange={(e) => setV((p) => ({ ...p, isActive: e.target.checked }))} />
          <Field label={t('growth.services.order')} className="w-24"><Input type="number" value={v.sortOrder} onChange={set('sortOrder')} /></Field>
        </div>
        <Field label={t('growth.services.description')} className="sm:col-span-2"><Textarea value={v.description} onChange={set('description')} rows={2} /></Field>
        <Field label={t('growth.services.audience')}><Textarea value={v.audience} onChange={set('audience')} rows={3} /></Field>
        <Field label={t('growth.services.value')}><Textarea value={v.valueProposition} onChange={set('valueProposition')} rows={3} /></Field>
        <Field label={t('growth.services.approach')} className="sm:col-span-2"><Textarea value={v.approach} onChange={set('approach')} rows={3} /></Field>
      </div>
      <p className="mb-2 mt-5 text-sm font-bold">{t('growth.services.items')}</p>
      <ul className="space-y-2">
        {items.map((i, idx) => (
          <li key={i.serviceId} className="grid items-center gap-2 rounded-xl border border-line p-2 sm:grid-cols-[1fr_auto_1fr_auto]">
            <span className="text-sm">{i.name} <b className="tabular-nums">{money(i.price)}</b></span>
            <Checkbox label={t('growth.services.publish')} checked={i.publishPrice} onChange={(e) => setItems((p) => p.map((x, j) => (j === idx ? { ...x, publishPrice: e.target.checked } : x)))} />
            <Input value={i.note} placeholder={t('growth.services.itemNote')} onChange={(e) => setItems((p) => p.map((x, j) => (j === idx ? { ...x, note: e.target.value } : x)))} />
            <IconButton size="sm" label={t('common.remove')} onClick={() => setItems((p) => p.filter((_, j) => j !== idx))}><Trash2 className="h-4 w-4 text-danger-600" /></IconButton>
          </li>
        ))}
      </ul>
      <Field label={t('growth.services.addItem')} className="mt-3"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('growth.services.searchCatalog')} /></Field>
      {catalog.data && (
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
          {catalog.data.filter((c) => !items.some((i) => i.serviceId === c.id)).map((c) => (
            <li key={c.id}>
              <button className="flex w-full justify-between rounded-lg px-3 py-1.5 text-sm hover:bg-primary-50" onClick={() => { setItems((p) => [...p, { serviceId: c.id, publishPrice: false, note: '', name: c.name, price: c.price }]); setQ(''); }}>
                <span>{c.name} <span className="text-xs text-ink-muted">{c.code}</span></span><b className="tabular-nums">{money(c.price)}</b>
              </button>
            </li>
          ))}
          {catalog.data.length === 0 && <li className="px-3 text-xs text-ink-muted">{t('common.noResults')}</li>}
        </ul>
      )}
    </Dialog>
  );
}
