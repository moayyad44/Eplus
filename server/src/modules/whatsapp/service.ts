import type { Prisma, WaMessage } from '@prisma/client';
import { prisma, type Db, type Tx } from '../../lib/prisma';
import { getSetting } from '../../lib/settings';
import { minutesOf } from '../../lib/dates';
import { normalizePhone } from '../../lib/phone';
import { notifyPermission } from '../../lib/notify';
import { loadConnections, secret } from '../growth/connections';
import { EngineError, engineCall, engineReady } from '../growth/engine';
import { loadWaConfig, type WaConfig } from './config';
import { paramsFor, render, waNumber, type Vars } from './template';

/** Waits before each new attempt after a failure that may pass (network, Meta busy). */
const RETRY_MINUTES = [5, 30];
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
/** A message left «sending» this long (server stopped mid-send) is tried again; the engine never sends a ref twice. */
const STALE_MS = 10 * 60_000;

const fmtDay = (d: Date | null | undefined) => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : null);

export function inSendWindow(cfg: Pick<WaConfig, 'sendFrom' | 'sendTo'>, now = new Date()) {
  const m = now.getHours() * 60 + now.getMinutes();
  const s = minutesOf(cfg.sendFrom);
  const e = minutesOf(cfg.sendTo);
  return s <= e ? m >= s && m < e : m >= s || m < e;
}

/** Variables known for a patient (and invoice). */
export async function varsFor(db: Db, patient: { fullName: string; dateOfBirth: Date | null; lastVisitAt: Date | null }, cfg: WaConfig, invoiceNumber?: string | null): Promise<Vars> {
  const clinic = await getSetting('clinic', db);
  return {
    patient_name: patient.fullName.split(' ')[0] || patient.fullName,
    clinic_name: clinic.name,
    birthday: fmtDay(patient.dateOfBirth),
    last_visit: fmtDay(patient.lastVisitAt),
    invoice_number: invoiceNumber ?? null,
    review_link: cfg.reviewUrl,
  };
}

/**
 * Thanks + review request for an issued invoice (called inside the issuing transaction). At most one per invoice,
 * whatever happens later (edit, print, re-issue): the row's key is the invoice. A patient without a usable number or
 * who withdrew consent gets a «skipped» row, so the log says why nothing was sent.
 */
export async function queueInvoiceThanks(tx: Tx, invoiceId: string, userId: string | null) {
  const cfg = await loadWaConfig(tx);
  if (!cfg.enabled || !cfg.invoice.enabled) return null;
  const inv = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { id: true, invoiceNumber: true, patient: { select: { id: true, fullName: true, phone: true, dateOfBirth: true, lastVisitAt: true, waServiceConsent: true } } } });
  if (!inv?.patient) return null;
  const p = inv.patient;
  const vars = await varsFor(tx, p, cfg, inv.invoiceNumber);
  const { params, missing } = paramsFor(cfg.invoice.text, vars);
  const phone = waNumber(p.phone);
  const skip = !phone ? 'لا يوجد رقم هاتف صالح لواتساب' : !p.waServiceConsent ? 'المريض غير موافق على رسائل الخدمة' : missing.length ? `بيانات ناقصة: ${missing.join('، ')}` : null;
  const key = `invoice:${inv.id}`;
  return tx.waMessage.upsert({
    where: { dedupeKey: key },
    update: {},
    create: {
      dedupeKey: key, kind: 'INVOICE_THANKS', category: 'SERVICE', patientId: p.id, invoiceId: inv.id, phone,
      templateName: cfg.invoice.templateName, templateLanguage: cfg.invoice.language, params, body: render(cfg.invoice.text, vars),
      status: skip ? 'SKIPPED' : 'PENDING', error: skip, nextAttemptAt: new Date(Date.now() + cfg.invoice.delayMinutes * 60_000), createdById: userId,
    },
  });
}

/** A cancelled invoice: its message is not sent if it is still waiting. */
export async function cancelInvoiceMessages(tx: Tx, invoiceId: string) {
  await tx.waMessage.updateMany({ where: { invoiceId, status: 'PENDING' }, data: { status: 'CANCELLED', error: 'أُلغيت الفاتورة قبل الإرسال' } });
}

type SendResult = { ok: true; platformId: string | null } | { ok: false; error: string; final: boolean };

/** One attempt through the engine. Idempotent: the ref is the message id. */
async function deliver(m: WaMessage): Promise<SendResult> {
  const c = await loadConnections();
  if (!engineReady(c) || !secret(c, 'waToken') || !c.waPhoneNumberId) return { ok: false, error: 'واتساب غير مربوط بعد (شاشة الاتصالات في نظام النمو)', final: false };
  try {
    const r = await engineCall<{ platformId: string | null }>(c, 'POST', '/sync/notify', { ref: `wa:${m.id}`, to: m.phone, template: { name: m.templateName, language: m.templateLanguage, params: m.params } });
    return { ok: true, platformId: r.platformId ?? null };
  } catch (e) {
    const code = (e as EngineError).code;
    // Wrong number / missing template will not fix themselves; a network problem or Meta being busy may.
    return { ok: false, error: (e as Error).message.slice(0, 500), final: code === 'BAD_NUMBER' || code === 'NO_TEMPLATE' };
  }
}

/** Checks done just before sending: the reason it must not go any more, or null. */
async function stillWanted(m: WaMessage) {
  if (m.invoiceId) {
    const inv = await prisma.invoice.findUnique({ where: { id: m.invoiceId }, select: { status: true } });
    if (!inv || inv.status === 'CANCELLED') return { status: 'CANCELLED' as const, error: 'أُلغيت الفاتورة قبل الإرسال' };
  }
  if (m.patientId && m.kind !== 'TEST') {
    const p = await prisma.patient.findUnique({ where: { id: m.patientId }, select: { waServiceConsent: true, waMarketingConsent: true, deletedAt: true } });
    if (!p || p.deletedAt) return { status: 'SKIPPED' as const, error: 'ملف المريض غير موجود' };
    if (m.category === 'SERVICE' && !p.waServiceConsent) return { status: 'SKIPPED' as const, error: 'المريض غير موافق على رسائل الخدمة' };
    if (m.category === 'MARKETING' && !p.waMarketingConsent) return { status: 'SKIPPED' as const, error: 'المريض ألغى موافقته على الرسائل التسويقية' };
  }
  return null;
}

/** Sends one message that this caller has claimed (status SENDING). */
export async function sendClaimed(m: WaMessage, now = new Date()) {
  const stop = await stillWanted(m);
  if (stop) return prisma.waMessage.update({ where: { id: m.id }, data: stop });
  const r = await deliver(m);
  if (r.ok) return prisma.waMessage.update({ where: { id: m.id }, data: { status: 'SENT', platformId: r.platformId, sentAt: now, error: null } });
  const last = r.final || m.attempts >= MAX_ATTEMPTS;
  const updated = await prisma.waMessage.update({
    where: { id: m.id },
    data: last
      ? { status: 'FAILED', error: r.error, failedAt: now }
      : { status: 'PENDING', error: r.error, nextAttemptAt: new Date(now.getTime() + RETRY_MINUTES[Math.min(m.attempts - 1, RETRY_MINUTES.length - 1)] * 60_000) },
  });
  if (last) {
    const day = now.toISOString().slice(0, 10);
    await notifyPermission('whatsapp.view', { type: 'SYSTEM', title: 'فشل إرسال رسالة واتساب', body: r.error.slice(0, 200), link: '/whatsapp?tab=messages&status=FAILED', dedupeKey: `wa-failed:${day}` }).catch(() => undefined);
  }
  return updated;
}

/** Takes a message for sending; false if another run already took it. */
async function claim(id: string) {
  const r = await prisma.waMessage.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'SENDING', attempts: { increment: 1 } } });
  return r.count === 1 ? prisma.waMessage.findUnique({ where: { id } }) : null;
}

let running = false;

/**
 * The background queue (every 30 seconds, also after a restart): sends what is due, inside the sending hours, a few
 * at a time. Messages wait while WhatsApp is switched off or not connected yet.
 */
export async function processWaQueue(now = new Date()) {
  if (running) return { sent: 0, skipped: 'busy' };
  running = true;
  try {
    const cfg = await loadWaConfig();
    if (!cfg.enabled) return { sent: 0, skipped: 'off' };
    // Interrupted sends (server stopped): safe to try again, the engine never sends the same ref twice.
    await prisma.waMessage.updateMany({ where: { status: 'SENDING', updatedAt: { lt: new Date(now.getTime() - STALE_MS) } }, data: { status: 'PENDING' } });
    if (!inSendWindow(cfg, now)) return { sent: 0, skipped: 'window' };
    const c = await loadConnections();
    if (!engineReady(c) || !secret(c, 'waToken') || !c.waPhoneNumberId) return { sent: 0, skipped: 'not_connected' };
    const due = await prisma.waMessage.findMany({ where: { status: 'PENDING', nextAttemptAt: { lte: now } }, orderBy: { nextAttemptAt: 'asc' }, take: 20, select: { id: true } });
    let sent = 0;
    for (const { id } of due) {
      const m = await claim(id);
      if (!m) continue;
      const r = await sendClaimed(m, now);
      if (r.status === 'SENT') sent++;
    }
    return { sent };
  } finally {
    running = false;
  }
}

/** Delivery / read / failure reported by Meta (through the engine) for a message the clinic started. */
export async function applyNotifyStatus(db: Db, e: { ref: string; status: string; error?: string | null; at?: number }) {
  if (!e.ref?.startsWith('wa:')) return;
  const id = e.ref.slice(3);
  const m = await db.waMessage.findUnique({ where: { id }, select: { status: true } });
  if (!m) return;
  const at = e.at ? new Date(e.at) : new Date();
  const rank: Record<string, number> = { SENT: 1, DELIVERED: 2, READ: 3 };
  if (e.status === 'failed') {
    await db.waMessage.update({ where: { id }, data: { status: 'FAILED', failedAt: at, error: `ميتا: ${e.error ?? 'تعذّر التسليم'}`.slice(0, 500) } });
    return;
  }
  const next = e.status === 'read' ? 'READ' : e.status === 'delivered' ? 'DELIVERED' : null;
  if (!next) return;
  const data: Prisma.WaMessageUpdateInput = next === 'READ' ? { readAt: at } : { deliveredAt: at };
  // Statuses can arrive out of order: «read» is never turned back into «delivered».
  if ((rank[m.status] ?? 0) < rank[next]) data.status = next;
  await db.waMessage.update({ where: { id }, data });
}

/** The patient wrote «stop» on WhatsApp: marketing consent withdrawn for every file with that number. */
export async function revokeMarketingByPhone(db: Db, rawPhone: string) {
  const local = normalizePhone(rawPhone.startsWith('962') ? `+${rawPhone}` : rawPhone);
  const r = await db.patient.updateMany({
    where: { deletedAt: null, waMarketingConsent: true, OR: [{ phone: local }, { altPhone: local }] },
    data: { waMarketingConsent: false, waMarketingRevokedAt: new Date(), waConsentSource: 'المريض طلب الإيقاف عبر واتساب' },
  });
  if (r.count) await db.waMessage.updateMany({ where: { category: 'MARKETING', status: 'PENDING', phone: waNumber(local) }, data: { status: 'CANCELLED', error: 'المريض طلب إيقاف الرسائل التسويقية' } });
  return r.count;
}
