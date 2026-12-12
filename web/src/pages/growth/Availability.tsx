import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiMutation } from '@/lib/hooks';
import { fmtDateTime, fmtWeekday } from '@/lib/format';
import { WEEKDAYS, useDoctors, type GrowthService } from '@/lib/growth';
import { Button, Dialog, EmptyState, ErrorState, IconButton, Input, Select, Skeleton } from '@/components/ui';

interface Rule { doctorId: string; weekday: number; startTime: string; endTime: string; slotMinutes: number }
interface Resp { rules: (Rule & { id: string; doctor: { id: string; fullName: string } })[]; slots: { at: string; doctorId: string }[] }

/** Weekly booking hours of a service line (per doctor). The agents offer only these times, minus booked appointments. */
export function AvailabilityDialog({ service, canEdit, onClose }: { service: GrowthService; canEdit: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const doctors = useDoctors();
  const q = useQuery({ queryKey: ['growth', 'availability', service.id], queryFn: () => api.get<Resp>(`/growth/services/${service.id}/availability`) });
  const [rules, setRules] = useState<Rule[]>([]);
  useEffect(() => { if (q.data) setRules(q.data.rules.map(({ doctorId, weekday, startTime, endTime, slotMinutes }) => ({ doctorId, weekday, startTime, endTime, slotMinutes }))); }, [q.data]);
  const save = useApiMutation(() => api.put<Resp>(`/growth/services/${service.id}/availability`, rules), { invalidate: [['growth', 'availability', service.id]] });
  const set = (i: number, p: Partial<Rule>) => setRules(rules.map((r, n) => (n === i ? { ...r, ...p } : r)));
  // A Sunday-based week (0 = Sunday), shown with the locale's weekday names.
  const dayName = (d: number) => fmtWeekday(new Date(2026, 0, 4 + d));
  const valid = rules.every((r) => r.doctorId && r.startTime < r.endTime && r.slotMinutes >= 10);
  return (
    <Dialog open size="xl" onClose={onClose} title={`${t('growth.hours.title')} — ${service.name}`} subtitle={t('growth.hours.hint')}
      footer={canEdit && <><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
      {q.isLoading ? <Skeleton className="h-40" /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-4">
          {!rules.length && <EmptyState title={t('growth.hours.empty')} />}
          {rules.map((r, i) => (
            <div key={i} className="grid grid-cols-2 items-end gap-2 rounded-xl border border-line p-2 sm:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_0.7fr_auto]">
              <Select aria-label={t('growth.hours.doctor')} value={r.doctorId} disabled={!canEdit} onChange={(e) => set(i, { doctorId: e.target.value })} placeholder={t('growth.hours.doctor')}>
                {doctors.data?.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
              </Select>
              <Select aria-label={t('growth.hours.day')} value={r.weekday} disabled={!canEdit} onChange={(e) => set(i, { weekday: Number(e.target.value) })}>
                {WEEKDAYS.map((d) => <option key={d} value={d}>{dayName(d)}</option>)}
              </Select>
              <Input aria-label={t('growth.hours.from')} type="time" value={r.startTime} disabled={!canEdit} onChange={(e) => set(i, { startTime: e.target.value })} />
              <Input aria-label={t('growth.hours.to')} type="time" value={r.endTime} disabled={!canEdit} onChange={(e) => set(i, { endTime: e.target.value })} />
              <Input aria-label={t('growth.hours.slot')} type="number" min={10} max={240} step={5} value={r.slotMinutes} disabled={!canEdit} onChange={(e) => set(i, { slotMinutes: Number(e.target.value) })} />
              {canEdit && <IconButton label={t('common.delete')} onClick={() => setRules(rules.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></IconButton>}
            </div>
          ))}
          {canEdit && <Button size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setRules([...rules, { doctorId: rules.at(-1)?.doctorId ?? '', weekday: ((rules.at(-1)?.weekday ?? -1) + 1) % 7, startTime: rules.at(-1)?.startTime ?? '16:00', endTime: rules.at(-1)?.endTime ?? '20:00', slotMinutes: rules.at(-1)?.slotMinutes ?? 30 }])}>{t('growth.hours.add')}</Button>}
          <p className="text-xs text-ink-muted">{t('growth.hours.columns')}</p>
          <div>
            <p className="mb-1 text-sm font-semibold">{t('growth.hours.next')}</p>
            {q.data?.slots.length ? (
              <div className="flex flex-wrap gap-1.5">{q.data.slots.slice(0, 30).map((s) => <span key={s.at + s.doctorId} className="rounded-lg bg-surface-sunken px-2 py-1 text-xs">{fmtDateTime(s.at)}</span>)}</div>
            ) : <p className="text-xs text-ink-muted">{t('growth.hours.noSlots')}</p>}
          </div>
        </div>
      )}
    </Dialog>
  );
}
