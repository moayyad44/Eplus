import { prisma } from '../../lib/prisma';
import { minutesOf } from '../../lib/dates';
import { notifyPermission } from '../../lib/notify';
import { loadGrowthConfig } from './config';
import { loadConnections } from './connections';
import { EngineError, engineReady } from './engine';
import { sendInConversation, windowOpen } from './messaging';
import { statusSideEffects } from './leads';

/** Quiet hours wrap past midnight (e.g. 21:00 → 09:00). */
export function inQuietHours(now: Date, start: string, end: string) {
  const m = now.getHours() * 60 + now.getMinutes();
  const s = minutesOf(start);
  const e = minutesOf(end);
  return s <= e ? m >= s && m < e : m >= s || m < e;
}

const fill = (t: string, v: { name: string; service: string }) => t.replace(/\{name\}/g, v.name).replace(/\{service\}/g, v.service).replace(/\s+/g, ' ').trim();

/**
 * Automatic follow-up of interested customers who went quiet. Rules: only when switched on, never in quiet hours,
 * never after «do not contact», only with marketing consent when required, at most N attempts, and within Meta's rules
 * (free text inside 24h; after that only an approved WhatsApp template, otherwise it is left to staff).
 */
export async function runFollowUps(now = new Date()) {
  const cfg = await loadGrowthConfig();
  const f = cfg.followUp;
  if (!f.enabled || f.maxAttempts === 0) return { sent: 0, skipped: 'off' };
  if (inQuietHours(now, f.quietStart, f.quietEnd)) return { sent: 0, skipped: 'quiet' };
  if (!engineReady(await loadConnections())) return { sent: 0, skipped: 'not_connected' };

  const due = await prisma.growthLead.findMany({
    where: {
      mergedIntoId: null, doNotContact: false, nextFollowUpAt: { lte: now }, followUpAttempts: { lt: f.maxAttempts },
      status: { in: ['NEW', 'INTERESTED', 'FOLLOW_UP', 'APPOINTMENT_REQUESTED'] },
      ...(f.requireConsent && { marketingConsent: true }),
      conversations: { some: { channel: { in: ['WHATSAPP', 'MESSENGER', 'INSTAGRAM'] }, mode: 'AGENT' } },
    },
    include: {
      growthService: { select: { name: true } },
      conversations: { where: { channel: { in: ['WHATSAPP', 'MESSENGER', 'INSTAGRAM'] }, mode: 'AGENT' }, orderBy: { lastInboundAt: { sort: 'desc', nulls: 'last' } }, take: 1 },
    },
    take: 30,
  });
  let sent = 0;
  for (const lead of due) {
    const conv = lead.conversations[0];
    const attempt = lead.followUpAttempts;
    const vars = { name: lead.fullName?.split(' ')[0] ?? '', service: lead.growthService?.name ?? '' };
    const text = fill(f.messages[Math.min(attempt, f.messages.length - 1)], vars);
    const useTemplate = !windowOpen(conv, now);
    const nextAttempt = attempt + 1;
    const nextAt = nextAttempt < f.maxAttempts
      ? new Date(Math.max(now.getTime() + 3_600_000, lead.lastContactAt.getTime() + f.delaysHours[Math.min(nextAttempt, f.delaysHours.length - 1)] * 3_600_000))
      : null;
    try {
      if (useTemplate && !(conv.channel === 'WHATSAPP' && f.waTemplate.name)) throw new EngineError('انتهت نافذة الـ 24 ساعة ولا يوجد قالب معتمد', 409, 'WINDOW_CLOSED');
      await sendInConversation(conv, useTemplate
        ? { template: { name: f.waTemplate.name, language: f.waTemplate.language, params: vars.name ? [vars.name] : [] }, author: 'SYSTEM', ref: `followup:${lead.id}:${attempt}` }
        : { text, author: 'SYSTEM', ref: `followup:${lead.id}:${attempt}` });
      await prisma.$transaction([
        prisma.growthLead.update({ where: { id: lead.id }, data: { followUpAttempts: nextAttempt, nextFollowUpAt: nextAt, ...(lead.status === 'NEW' || lead.status === 'INTERESTED' ? { status: 'FOLLOW_UP' } : {}) } }),
        prisma.growthLeadActivity.create({ data: { leadId: lead.id, type: 'follow_up', channel: conv.channel, body: useTemplate ? `قالب واتساب: ${f.waTemplate.name}` : text, actor: 'المتابعة التلقائية', meta: { attempt: nextAttempt } } }),
      ]);
      sent++;
    } catch (e) {
      // Cannot be sent automatically: handed to staff (status «needs follow-up»), told once.
      await prisma.$transaction([
        prisma.growthLead.update({ where: { id: lead.id }, data: { ...statusSideEffects(lead, 'FOLLOW_UP'), nextFollowUpAt: null } }),
        prisma.growthLeadActivity.create({ data: { leadId: lead.id, type: 'follow_up_manual', channel: conv.channel, body: `متابعة يدوية مطلوبة: ${(e as Error).message}`, actor: 'المتابعة التلقائية' } }),
      ]);
      await notifyPermission('growth.leads.manage', { type: 'SYSTEM', title: `متابعة يدوية: ${lead.fullName ?? 'عميل'}`, body: (e as Error).message.slice(0, 200), link: `/growth/leads/${lead.id}`, dedupeKey: `growth-fu-manual:${lead.id}:${attempt}` });
    }
  }
  return { sent };
}

/**
 * Lead status follows the real appointment: arrived / visit → «visited»; no-show or cancelled → «needs follow-up».
 */
export async function syncLeadsWithAppointments() {
  const leads = await prisma.growthLead.findMany({
    where: { mergedIntoId: null, appointmentId: { not: null }, status: 'APPOINTMENT_CONFIRMED' },
    include: { appointment: { select: { status: true, startAt: true, visit: { select: { id: true, createdAt: true } } } } },
    take: 500,
  });
  const cfg = await loadGrowthConfig();
  let changed = 0;
  for (const l of leads) {
    const a = l.appointment;
    if (!a) continue;
    if (a.visit || a.status === 'ARRIVED' || a.status === 'COMPLETED') {
      await prisma.$transaction([
        prisma.growthLead.update({ where: { id: l.id }, data: { ...statusSideEffects(l, 'VISITED'), visitedAt: a.visit?.createdAt ?? new Date() } }),
        prisma.growthLeadActivity.create({ data: { leadId: l.id, type: 'status', body: 'حضر للعيادة (من الموعد)', actor: 'النظام', meta: { to: 'VISITED' } } }),
      ]);
      changed++;
    } else if (a.status === 'NO_SHOW' || a.status === 'CANCELLED') {
      await prisma.$transaction([
        prisma.growthLead.update({
          where: { id: l.id },
          data: { status: 'FOLLOW_UP', appointmentId: null, nextFollowUpAt: cfg.followUp.enabled && !l.doNotContact ? new Date(Date.now() + cfg.followUp.delaysHours[0] * 3_600_000) : null, followUpAttempts: 0 },
        }),
        prisma.growthLeadActivity.create({ data: { leadId: l.id, type: 'status', body: a.status === 'NO_SHOW' ? 'لم يحضر للموعد — يحتاج متابعة' : 'أُلغي الموعد — يحتاج متابعة', actor: 'النظام', meta: { to: 'FOLLOW_UP' } } }),
      ]);
      changed++;
    }
  }
  return changed;
}
