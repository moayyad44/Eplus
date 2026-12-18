import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation } from '@/lib/hooks';
import { fmtDateTime } from '@/lib/format';
import { fromInput, toInput, useDoctors, type LeadDetail } from '@/lib/growth';
import { Button, Checkbox, Dialog, Field, Input, Select } from '@/components/ui';

/**
 * Books the lead using the program's own patient and appointment APIs (same checks as the appointments screen:
 * conflicts, permissions), then links the appointment to the lead → «appointment confirmed».
 */
export function BookDialog({ lead, onClose }: { lead: LeadDetail; onClose: () => void }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const doctors = useDoctors();
  const slots = useQuery({
    queryKey: ['growth', 'availability', lead.growthServiceId],
    queryFn: () => api.get<{ slots: { at: string; doctorId: string }[] }>(`/growth/services/${lead.growthServiceId}/availability`),
    enabled: Boolean(lead.growthServiceId),
  });
  const [patientId, setPatientId] = useState(lead.patient?.id ?? lead.patientMatches[0]?.id ?? 'new');
  const [np, setNp] = useState({ fullName: lead.fullName ?? '', phone: lead.phone ?? '', gender: '' });
  const [v, setV] = useState({ doctorId: '', startAt: toInput(lead.requestedAt), durationMin: 30, reason: lead.growthService?.name ?? '' });
  const [notify, setNotify] = useState(lead.conversations?.length > 0);
  const [createdPatient, setCreatedPatient] = useState<string | null>(null);
  const book = useApiMutation(async () => {
    let pid = patientId === 'new' ? createdPatient : patientId;
    if (!pid) {
      const p = await api.post<{ id: string }>('/patients', { fullName: np.fullName, phone: np.phone, gender: np.gender });
      pid = p.id;
      setCreatedPatient(p.id); // a retry after an appointment error reuses the new file instead of creating another
    }
    const a = await api.post<{ id: string }>('/appointments', { patientId: pid, doctorId: v.doctorId, startAt: fromInput(v.startAt), durationMin: v.durationMin, reason: v.reason || null });
    return api.post<{ notified: { ok: boolean; error?: string } | null }>(`/growth/leads/${lead.id}/appointment`, { appointmentId: a.id, notify });
  }, {
    invalidate: [['growth', 'lead', lead.id], ['growth-leads'], ['growth', 'overview'], ['growth', 'availability']],
    success: t('growth.book.done'),
    onSuccess: (r) => {
      if (r.notified && !r.notified.ok) toast.warning(r.notified.error ?? t('growth.book.notNotified'));
      onClose();
    },
  });
  const fe = book.fieldErrors;
  const needNew = patientId === 'new' && !createdPatient;
  const ready = v.doctorId && v.startAt && (!needNew || (np.fullName.trim().length >= 3 && np.phone.trim() && np.gender));
  const allowed = can('appointments.manage') && (!needNew || can('patients.create'));
  return (
    <Dialog open size="lg" onClose={onClose} title={t('growth.book.title')} subtitle={t('growth.book.hint')}
      footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={book.isPending} disabled={!ready || !allowed} onClick={() => book.mutate(undefined)}>{t('growth.book.confirm')}</Button></>}>
      <div className="space-y-4">
        {!allowed && <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">{t('growth.book.noPerm')}</p>}
        <Field label={t('growth.book.patient')}>
          <Select value={patientId} onChange={(e) => setPatientId(e.target.value)}>
            {lead.patient && <option value={lead.patient.id}>{lead.patient.fullName} ({lead.patient.fileNumber})</option>}
            {!lead.patient && lead.patientMatches.map((p) => <option key={p.id} value={p.id}>{p.fullName} ({p.fileNumber})</option>)}
            <option value="new">{createdPatient ? t('growth.book.created') : t('growth.book.newPatient')}</option>
          </Select>
        </Field>
        {needNew && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('growth.leads.name')} required error={fe.fullName}><Input value={np.fullName} onChange={(e) => setNp({ ...np, fullName: e.target.value })} /></Field>
            <Field label={t('growth.leads.phone')} required error={fe.phone}><Input dir="ltr" value={np.phone} onChange={(e) => setNp({ ...np, phone: e.target.value })} /></Field>
            <Field label={t('growth.book.gender')} required error={fe.gender}>
              <Select value={np.gender} onChange={(e) => setNp({ ...np, gender: e.target.value })} placeholder="—">
                <option value="MALE">{t('growth.book.male')}</option><option value="FEMALE">{t('growth.book.female')}</option>
              </Select>
            </Field>
          </div>
        )}
        {lead.growthServiceId && (
          <div>
            <p className="mb-1 text-sm font-semibold">{t('growth.hours.next')}</p>
            {slots.data?.slots.length ? (
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                {slots.data.slots.slice(0, 40).map((s) => {
                  const on = toInput(s.at) === v.startAt && s.doctorId === v.doctorId;
                  return <button key={s.at + s.doctorId} type="button" onClick={() => setV({ ...v, startAt: toInput(s.at), doctorId: s.doctorId })} className={`rounded-lg border px-2 py-1 text-xs ${on ? 'border-primary-400 bg-primary-50 font-semibold' : 'border-line hover:bg-surface-subtle'}`}>{fmtDateTime(s.at)}</button>;
                })}
              </div>
            ) : <p className="text-xs text-ink-muted">{t('growth.hours.noSlots')}</p>}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('growth.hours.doctor')} required error={fe.doctorId}>
            <Select value={v.doctorId} onChange={(e) => setV({ ...v, doctorId: e.target.value })} placeholder="—">{doctors.data?.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}</Select>
          </Field>
          <Field label={t('growth.book.when')} required error={fe.startAt}><Input type="datetime-local" value={v.startAt} onChange={(e) => setV({ ...v, startAt: e.target.value })} /></Field>
          <Field label={t('growth.book.duration')}><Input type="number" min={5} max={480} step={5} value={v.durationMin} onChange={(e) => setV({ ...v, durationMin: Number(e.target.value) })} /></Field>
          <Field label={t('growth.book.reason')} className="sm:col-span-3"><Input value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>
        </div>
        <Checkbox label={t('growth.book.notify')} checked={notify} disabled={!lead.conversations?.length} onChange={(e) => setNotify(e.target.checked)} />
      </div>
    </Dialog>
  );
}
