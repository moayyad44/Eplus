import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Ban, Bot, CalendarPlus, Edit, Phone, GitMerge, Link2, MessageSquarePlus, PhoneCall, RefreshCcw, UserCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiMutation, useDebounced } from '@/lib/hooks';
import { fmtDateTime, money } from '@/lib/format';
import { CHANNELS, LEAD_STATUSES, fromInput, statusTone, useGrowthStaff, type Lead, type LeadDetail as Detail, type LeadStatus } from '@/lib/growth';
import { Badge, Button, Card, CardHeader, Dialog, ErrorState, Field, Input, PageHeader, PageLoader, Select, Textarea, useConfirm } from '@/components/ui';
import { LeadForm } from './Leads';
import { BookDialog } from './BookDialog';

export default function LeadDetail() {
  const { id } = useParams();
  const { t } = useTranslation();
  const nav = useNavigate();
  const { can } = useAuth();
  const confirm = useConfirm();
  const q = useQuery({ queryKey: ['growth', 'lead', id], queryFn: () => api.get<Detail>(`/growth/leads/${id}`) });
  const staff = useGrowthStaff();
  const [editing, setEditing] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState<null | 'note' | 'contact'>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [booking, setBooking] = useState(false);
  const inv = [['growth', 'lead', id], ['growth-leads'], ['growth', 'overview']];
  const assign = useApiMutation((userId: string | null) => api.post(`/growth/leads/${id}/assign`, { userId }), { invalidate: inv });
  const link = useApiMutation((patientId: string | null) => api.post(`/growth/leads/${id}/link-patient`, { patientId }), { invalidate: inv });
  const dnc = useApiMutation((v: { value: boolean; note?: string }) => api.post(`/growth/leads/${id}/do-not-contact`, v), { invalidate: inv });

  if (q.isLoading) return <PageLoader />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const l = q.data;
  const manage = can('growth.leads.manage') && !l.mergedIntoId;
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3 border-b border-line/60 py-2 text-sm last:border-0"><span className="text-ink-muted">{label}</span><span className="text-end font-medium">{value}</span></div>
  );

  return (
    <div>
      <PageHeader
        back={<Link to="/growth/leads" className="inline-flex items-center gap-1 text-sm text-primary-700 hover:underline"><ArrowRight className="h-4 w-4 ltr:rotate-180" />{t('growth.lead.back')}</Link>}
        title={<span className="flex flex-wrap items-center gap-2">{l.fullName ?? l.phone ?? '—'}<Badge tone={statusTone[l.status]}>{t(`growth.status.${l.status}`)}</Badge>{l.doNotContact && <Badge tone="danger">{t('growth.leads.doNotContact')}</Badge>}</span>}
        subtitle={<span dir="ltr">{l.phone}</span>}
        actions={manage && (
          <>
            <Button variant="outline" icon={<Edit className="h-4 w-4" />} onClick={() => setEditing(true)}>{t('common.edit')}</Button>
            <Button variant="outline" icon={<PhoneCall className="h-4 w-4" />} onClick={() => setNoteOpen('contact')}>{t('growth.lead.logContact')}</Button>
            {!['APPOINTMENT_CONFIRMED', 'VISITED'].includes(l.status) && <Button variant="outline" icon={<CalendarPlus className="h-4 w-4" />} onClick={() => setBooking(true)}>{t('growth.book.title')}</Button>}
            <Button icon={<RefreshCcw className="h-4 w-4" />} onClick={() => setStatusOpen(true)}>{t('growth.lead.changeStatus')}</Button>
          </>
        )}
      />
      {l.mergedIntoId && <p className="mb-4 rounded-xl bg-warning-50 p-3 text-sm text-warning-700">{t('growth.lead.merged')} — <Link className="font-semibold underline" to={`/growth/leads/${l.mergedIntoId}`}>{t('common.open')}</Link></p>}

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-1">
          <Card>
            <CardHeader title={t('common.details')} />
            {row(t('growth.leads.source'), <>{t(`growth.channel.${l.source}`)}{l.sourceDetail && <span className="block text-xs text-ink-muted">{l.sourceDetail}</span>}</>)}
            {row(t('growth.leads.service'), l.growthService?.name ?? '—')}
            {row(t('growth.leads.interest'), l.interest ? `${'★'.repeat(l.interest)} ${t(`growth.leads.interestLevels.${l.interest}`)}` : '—')}
            {row(t('growth.leads.firstContact'), fmtDateTime(l.firstContactAt))}
            {row(t('growth.leads.lastContact'), fmtDateTime(l.lastContactAt))}
            {row(t('growth.leads.requestedAt'), l.requestedAt ? <>{fmtDateTime(l.requestedAt)}{l.requestNote && <span className="block text-xs text-ink-muted">{l.requestNote}</span>}</> : '—')}
            {row(t('growth.leads.confirmed'), l.confirmedAt ? fmtDateTime(l.confirmedAt) : t('common.no'))}
            {row(t('growth.leads.visited'), l.visitedAt ? fmtDateTime(l.visitedAt) : t('common.no'))}
            {row(t('growth.leads.nextFollowUp'), l.nextFollowUpAt ? fmtDateTime(l.nextFollowUpAt) : '—')}
            {row(t('growth.leads.consent'), l.marketingConsent ? t('common.yes') : t('common.no'))}
            {l.lostReason && row(t('growth.leads.lostReason'), l.lostReason)}
            {l.appointment && row(t('growth.lead.appointment'), `${fmtDateTime(l.appointment.startAt)} · ${l.appointment.doctor.fullName}`)}
            <div className="mt-3">
              <Field label={t('growth.leads.assignedTo')}>
                <Select value={l.assignedToId ?? ''} disabled={!can('growth.leads.assign') || !!l.mergedIntoId} onChange={(e) => assign.mutate(e.target.value || null)}>
                  <option value="">{t('growth.leads.unassigned')}</option>
                  {staff.data?.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
                </Select>
              </Field>
            </div>
            {(l.notes || l.agentNotes) && (
              <div className="mt-3 space-y-2 text-sm">
                {l.notes && <p className="whitespace-pre-wrap rounded-lg bg-surface-subtle p-2"><b className="block text-xs text-ink-muted">{t('growth.leads.notes')}</b>{l.notes}</p>}
                {l.agentNotes && <p className="whitespace-pre-wrap rounded-lg bg-primary-50 p-2"><b className="block text-xs text-ink-muted">{t('growth.leads.agentNotes')}</b>{l.agentNotes}</p>}
              </div>
            )}
            {manage && (
              <div className="mt-4 flex flex-wrap gap-2">
                {l.doNotContact
                  ? <Button size="sm" variant="outline" onClick={() => dnc.mutate({ value: false })}>{t('growth.lead.allowContact')}</Button>
                  : <Button size="sm" variant="outline" icon={<Ban className="h-4 w-4 text-danger-600" />} onClick={async () => { const r = await confirm({ message: t('growth.lead.stopContactConfirm'), danger: true, reason: { label: t('common.notes') } }); if (r) dnc.mutate({ value: true, note: r === 'ok' ? undefined : r }); }}>{t('growth.lead.stopContact')}</Button>}
                {can('growth.leads.assign') && <Button size="sm" variant="ghost" icon={<GitMerge className="h-4 w-4" />} onClick={() => setMergeOpen(true)}>{t('growth.lead.merge')}</Button>}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title={t('growth.leads.patient')} />
            {l.patient ? (
              <div className="flex items-center justify-between gap-2 text-sm">
                <Link to={`/patients/${l.patient.id}`} target="_blank" className="font-semibold text-primary-700 hover:underline"><UserCheck className="me-1 inline h-4 w-4" />{l.patient.fullName} ({l.patient.fileNumber})</Link>
                {manage && <Button size="sm" variant="ghost" onClick={() => link.mutate(null)}>{t('growth.lead.unlinkPatient')}</Button>}
              </div>
            ) : (
              <>
                <p className="mb-2 text-xs text-ink-muted">{t('growth.lead.matches')}</p>
                {l.patientMatches.length === 0 ? <p className="text-sm text-ink-muted">{t('growth.lead.noMatches')}</p> : (
                  <ul className="space-y-2">
                    {l.patientMatches.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                        <span>{p.fullName} <span className="text-xs text-ink-muted">({p.fileNumber})</span></span>
                        {manage && <Button size="sm" variant="outline" icon={<Link2 className="h-4 w-4" />} onClick={() => link.mutate(p.id)}>{t('growth.lead.linkPatient')}</Button>}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {l.results && (
              <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-success-50 p-3 text-center text-sm text-success-700">
                <div><b className="block text-lg tabular-nums">{l.results.visits}</b>{t('growth.lead.visits')}</div>
                <div><b className="block text-lg tabular-nums">{l.results.invoices}</b>{t('growth.lead.invoices')}</div>
                <div><b className="block text-lg tabular-nums">{money(l.results.revenue)}</b>{t('growth.lead.revenue')}</div>
                <p className="col-span-3 text-[11px]">{t('growth.lead.results')}</p>
              </div>
            )}
          </Card>

          {(l.conversations.length > 0 || l.calls.length > 0) && (
            <Card>
              <CardHeader title={t('growth.lead.conversations')} />
              <ul className="space-y-2 text-sm">
                {l.conversations.map((c) => (
                  <li key={c.id}>
                    <Link to={`/growth/inbox?c=${c.id}`} className="block rounded-lg border border-line p-2 hover:bg-surface-subtle">
                      <span className="flex items-center gap-2"><Badge>{t(`growth.channel.${c.channel}`)}</Badge><Badge tone={c.mode === 'HUMAN' ? 'warning' : 'primary'}>{c.mode === 'AGENT' && <Bot className="h-3 w-3" />}{t(`growth.inbox.mode.${c.mode}`)}</Badge>{c.needsAttention && <Badge tone="danger">{t('growth.inbox.needsAttention')}</Badge>}<span className="ms-auto text-xs text-ink-muted">{fmtDateTime(c.lastMessageAt)}</span></span>
                      {c.preview && <span className="mt-1 block truncate text-xs text-ink-soft">{c.preview}</span>}
                    </Link>
                  </li>
                ))}
                {l.calls.map((c) => (
                  <li key={c.id} className="rounded-lg border border-line p-2">
                    <span className="flex items-center gap-2 text-xs text-ink-muted"><Phone className="h-3.5 w-3.5" />{fmtDateTime(c.startedAt)} · {Math.round(c.durationSec / 6) / 10} {t('growth.voice.minutes')}</span>
                    {c.summary && <span className="mt-1 block text-xs">{c.summary}</span>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {l.identities.length > 0 && (
            <Card>
              <CardHeader title={t('growth.lead.identities')} />
              <ul className="space-y-1.5 text-sm">
                {l.identities.map((i) => <li key={i.id} className="flex justify-between gap-2"><Badge>{t(`growth.channel.${i.channel}`)}</Badge><span dir="ltr" className="truncate text-xs text-ink-muted">{i.displayName ?? i.externalId}</span></li>)}
              </ul>
            </Card>
          )}
        </div>

        <Card className="xl:col-span-2">
          <CardHeader title={t('growth.lead.timeline')} actions={manage && <Button size="sm" variant="outline" icon={<MessageSquarePlus className="h-4 w-4" />} onClick={() => setNoteOpen('note')}>{t('growth.lead.addNote')}</Button>} />
          <ol className="relative space-y-4 border-s-2 border-line ps-5">
            {l.activities.map((a) => (
              <li key={a.id} className="relative">
                <span className="absolute -start-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-primary-500" />
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <b className="text-ink">{t(`growth.activity.${a.type}`, { defaultValue: a.type })}</b>
                  {a.channel && <Badge>{t(`growth.channel.${a.channel}`)}</Badge>}
                  {a.type === 'status' && a.meta?.to && <Badge tone={statusTone[a.meta.to as LeadStatus]}>{t(`growth.status.${a.meta.to}`)}</Badge>}
                  <span>{fmtDateTime(a.createdAt)}</span><span>· {a.actor}</span>
                </div>
                {a.body && <p className="mt-1 whitespace-pre-wrap text-sm">{a.body}</p>}
              </li>
            ))}
          </ol>
          {l.questions.length > 0 && (
            <div className="mt-6">
              <p className="mb-2 text-sm font-bold">{t('growth.lead.questions')}</p>
              <ul className="space-y-1 text-sm">{l.questions.map((x) => <li key={x.id}>• {x.question} <Badge>{t(`growth.qstatus.${x.status}`)}</Badge></li>)}</ul>
            </div>
          )}
        </Card>
      </div>

      {editing && <LeadForm lead={l as Lead} onClose={() => setEditing(false)} />}
      {statusOpen && <StatusDialog lead={l} onClose={() => setStatusOpen(false)} />}
      {noteOpen && <NoteDialog leadId={l.id} contact={noteOpen === 'contact'} defaultChannel={l.source} onClose={() => setNoteOpen(null)} />}
      {booking && <BookDialog lead={l} onClose={() => setBooking(false)} />}
      {mergeOpen && <MergeDialog lead={l} onClose={() => setMergeOpen(false)} onMerged={(into) => nav(`/growth/leads/${into}`)} />}
    </div>
  );
}

function StatusDialog({ lead, onClose }: { lead: Detail; onClose: () => void }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<LeadStatus>(lead.status);
  const [note, setNote] = useState('');
  const [lostReason, setLostReason] = useState(lead.lostReason ?? '');
  const [next, setNext] = useState('');
  const save = useApiMutation(() => api.post(`/growth/leads/${lead.id}/status`, { status, note, lostReason: status === 'NOT_INTERESTED' ? lostReason : undefined, nextFollowUpAt: status === 'FOLLOW_UP' && next ? fromInput(next) : undefined }), {
    invalidate: [['growth', 'lead', lead.id], ['growth-leads'], ['growth', 'overview']], onSuccess: onClose,
  });
  return (
    <Dialog open onClose={onClose} title={t('growth.lead.changeStatus')} footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={save.isPending} disabled={status === 'NOT_INTERESTED' && lostReason.trim().length < 2} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
      <div className="space-y-4">
        <Field label={t('growth.lead.newStatus')}>
          <Select value={status} onChange={(e) => setStatus(e.target.value as LeadStatus)}>{LEAD_STATUSES.map((s) => <option key={s} value={s}>{t(`growth.status.${s}`)}</option>)}</Select>
        </Field>
        {status === 'NOT_INTERESTED' && <Field label={t('growth.leads.lostReason')} required><Input value={lostReason} onChange={(e) => setLostReason(e.target.value)} /></Field>}
        {status === 'FOLLOW_UP' && <Field label={t('growth.leads.nextFollowUp')}><Input type="datetime-local" value={next} onChange={(e) => setNext(e.target.value)} /></Field>}
        <Field label={t('growth.lead.statusNote')}><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
      </div>
    </Dialog>
  );
}

function NoteDialog({ leadId, contact, defaultChannel, onClose }: { leadId: string; contact: boolean; defaultChannel: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [body, setBody] = useState('');
  const [channel, setChannel] = useState(defaultChannel);
  const save = useApiMutation(() => api.post(`/growth/leads/${leadId}/notes`, { body, channel: contact ? channel : null }), { invalidate: [['growth', 'lead', leadId], ['growth-leads']], onSuccess: onClose });
  return (
    <Dialog open onClose={onClose} title={contact ? t('growth.lead.logContact') : t('growth.lead.addNote')} footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button loading={save.isPending} disabled={!body.trim()} onClick={() => save.mutate(undefined)}>{t('common.save')}</Button></>}>
      <div className="space-y-4">
        {contact && <Field label={t('growth.lead.contactChannel')}><Select value={channel} onChange={(e) => setChannel(e.target.value)}>{CHANNELS.map((c) => <option key={c} value={c}>{t(`growth.channel.${c}`)}</option>)}</Select></Field>}
        <Field label={t('common.notes')}><Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} placeholder={t('growth.lead.notePlaceholder')} /></Field>
      </div>
    </Dialog>
  );
}

function MergeDialog({ lead, onClose, onMerged }: { lead: Detail; onClose: () => void; onMerged: (id: string) => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [into, setInto] = useState<string | null>(null);
  const found = useQuery({ queryKey: ['growth-leads', 'merge', dq], queryFn: () => api.get<{ items: Lead[] }>('/growth/leads', { q: dq, pageSize: 10 }), enabled: dq.length >= 2 });
  const merge = useApiMutation(() => api.post<{ id: string }>(`/growth/leads/${lead.id}/merge`, { intoId: into }), { invalidate: [['growth-leads'], ['growth', 'overview']], onSuccess: (r) => { onClose(); onMerged(r.id); } });
  return (
    <Dialog open onClose={onClose} title={t('growth.lead.merge')} subtitle={t('growth.lead.mergeHint')} footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button variant="danger" disabled={!into} loading={merge.isPending} onClick={() => merge.mutate(undefined)}>{t('growth.lead.merge')}</Button></>}>
      <Field label={t('growth.lead.mergeInto')}><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('growth.leads.search')} /></Field>
      <ul className="mt-3 space-y-1">
        {found.data?.items.filter((x) => x.id !== lead.id).map((x) => (
          <li key={x.id}>
            <button onClick={() => setInto(x.id)} className={`flex w-full justify-between rounded-lg border px-3 py-2 text-sm ${into === x.id ? 'border-primary-400 bg-primary-50' : 'border-line hover:bg-surface-subtle'}`}>
              <span>{x.fullName ?? '—'} <span dir="ltr" className="text-xs text-ink-muted">{x.phone}</span></span><Badge>{t(`growth.channel.${x.source}`)}</Badge>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
