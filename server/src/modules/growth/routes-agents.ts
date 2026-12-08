import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ah, nullableStr } from '../../lib/http';
import { parse } from '../../lib/validate';
import { audit } from '../../lib/audit';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { rangeFromQuery, dateOnly } from '../../lib/dates';
import { num } from '../../lib/money';
import { requireAnyPerm, requirePerm } from '../../middleware/auth';
import { SECRET_FIELDS, loadConnections, publicConnections, randomKey, saveConnections, secret, setSecret, validEngineUrl } from './connections';
import { EngineError, engineCall, engineReady, engineStatus } from './engine';
import { loadSyncState, runGrowthSync } from './sync';
import { sendInConversation, windowOpen } from './messaging';
import { freeSlots } from './availability';
import { computeMetrics } from './metrics';
import { CmoError, chat, generateReport } from './cmo';
import { resolveLead, statusSideEffects } from './leads';
import { getSetting } from '../../lib/settings';

/** Stage 2+ of AI Growth: engine connection, unified inbox, test chat, voice, calls, CMO, availability, ad spend. */
export const growthAgentsRouter = Router();

const engineErr = (e: unknown): never => {
  if (e instanceof EngineError) throw new AppError(e.status === 409 ? 409 : e.status === 400 ? 400 : 502, e.code ?? 'ENGINE', e.message);
  if (e instanceof CmoError) throw badRequest(e.message);
  throw e;
};

const leadVisible = (req: Request): Prisma.GrowthLeadWhereInput =>
  req.ctx.perms.has('growth.leads.view_all') ? {} : { OR: [{ assignedToId: req.ctx.userId }, { assignedToId: null }] };

/** Rows linked to a lead (conversations, calls) the user may see. Empty for «see all» (an empty relation filter matches nothing). */
const linkedVisible = (req: Request) =>
  req.ctx.perms.has('growth.leads.view_all') ? {} : { OR: [{ leadId: null }, { lead: leadVisible(req) }] };

// ───────────── Connections (keys entered here, stored encrypted, never shown again) ─────────────

const webhookUrls = (engineUrl: string) => {
  const b = engineUrl.replace(/\/+$/, '');
  return b ? { meta: `${b}/webhooks/meta`, voicePostCall: `${b}/voice/post-call`, voiceInitiation: `${b}/voice/initiation`, voiceTools: `${b}/voice/tools/` } : null;
};

growthAgentsRouter.get(
  '/connections',
  requirePerm('growth.agents.manage'),
  ah(async (_req, res) => {
    const c = await loadConnections();
    const [status, sync] = await Promise.all([engineStatus(), loadSyncState()]);
    res.json({ ...publicConnections(c), webhooks: webhookUrls(c.engineUrl), engine: status, sync });
  }),
);

growthAgentsRouter.put(
  '/connections',
  requirePerm('growth.agents.manage'),
  ah(async (req, res) => {
    const id = z.string().trim().max(120).regex(/^[\w.-]*$/, 'معرّف غير صالح');
    const body = parse(z.object({
      engineUrl: z.string().trim().max(300).optional(),
      metaAppId: id.optional(), waPhoneNumberId: id.optional(), pageId: id.optional(), igAccountId: id.optional(),
      graphVersion: z.string().trim().regex(/^v\d{2}\.\d$/, 'مثل v24.0').optional(),
      keys: z.record(z.enum(SECRET_FIELDS), z.string().trim().max(4000).nullable()).optional(),
    }), req.body);
    if (body.engineUrl && !validEngineUrl(body.engineUrl)) throw badRequest('رابط المحرّك يجب أن يبدأ بـ https://', { fields: { engineUrl: 'رابط غير صالح' } });
    if (body.keys?.syncSecret && body.keys.syncSecret.length < 32) throw badRequest('مفتاح المزامنة قصير (32 حرفاً على الأقل)', { fields: { syncSecret: 'قصير' } });
    const c = await loadConnections();
    const changed: string[] = [];
    for (const k of ['engineUrl', 'metaAppId', 'waPhoneNumberId', 'pageId', 'igAccountId', 'graphVersion'] as const) {
      if (body[k] !== undefined && body[k] !== c[k]) { c[k] = body[k]!; changed.push(k); }
    }
    for (const [k, v] of Object.entries(body.keys ?? {})) {
      setSecret(c, k as (typeof SECRET_FIELDS)[number], v || null);
      changed.push(`${k}${v ? '' : ' (حذف)'}`);
    }
    // The voice tools key is generated here, so the clinic never has to invent one.
    if (!c.secrets.voiceToolSecret) setSecret(c, 'voiceToolSecret', randomKey());
    c.updatedAt = new Date().toISOString();
    c.pushedHash = null;
    await prisma.$transaction(async (tx) => {
      await saveConnections(tx, c, req.ctx.userId);
      // Field names only — never a key value in the audit log.
      await audit(tx, req.ctx, { action: 'growth.connections.update', entityType: 'setting', entityId: 'growth.connections', summary: `تحديث اتصالات وكلاء النمو: ${changed.join('، ') || 'بدون تغيير'}` });
    });
    let sync: unknown = null;
    if (engineReady(c)) sync = await runGrowthSync({ forcePush: true }).catch((e) => ({ error: (e as Error).message }));
    const status = await engineStatus();
    res.json({ ...publicConnections(c), webhooks: webhookUrls(c.engineUrl), engine: status, sync, syncState: await loadSyncState() });
  }),
);

growthAgentsRouter.post(
  '/sync/run',
  requirePerm('growth.agents.manage'),
  ah(async (_req, res) => {
    const r = await runGrowthSync({ forcePush: true });
    res.json({ result: r, sync: await loadSyncState(), engine: await engineStatus() });
  }),
);

/** The voice tools key, shown on purpose (it must be pasted into ElevenLabs). Logged. */
growthAgentsRouter.post(
  '/connections/reveal-voice-key',
  requirePerm('growth.agents.manage'),
  ah(async (req, res) => {
    const c = await loadConnections();
    const key = secret(c, 'voiceToolSecret');
    if (!key) throw notFound('لا يوجد مفتاح');
    await prisma.$transaction((tx) => audit(tx, req.ctx, { action: 'growth.connections.reveal', entityType: 'setting', entityId: 'growth.connections', summary: 'عرض مفتاح أدوات الوكيل الصوتي' }));
    res.json({ key });
  }),
);

// ───────────── Unified inbox ─────────────

growthAgentsRouter.get(
  '/inbox',
  requirePerm('growth.leads.view'),
  ah(async (req, res) => {
    const q = parse(z.object({
      filter: z.enum(['all', 'attention', 'human', 'unread']).default('all'),
      channel: z.enum(['WHATSAPP', 'MESSENGER', 'INSTAGRAM']).optional(),
      q: z.string().trim().max(100).optional(),
    }), req.query);
    const where: Prisma.GrowthConversationWhereInput = {
      channel: q.channel ?? { in: ['WHATSAPP', 'MESSENGER', 'INSTAGRAM'] },
      ...(q.filter === 'attention' && { needsAttention: true }),
      ...(q.filter === 'human' && { mode: 'HUMAN' }),
      ...(q.filter === 'unread' && { unread: { gt: 0 } }),
      ...(q.q && { OR: [{ displayName: { contains: q.q, mode: 'insensitive' } }, { externalId: { contains: q.q } }, { lead: { fullName: { contains: q.q, mode: 'insensitive' } } }, { lead: { phone: { contains: q.q } } }] }),
      AND: [linkedVisible(req)],
    };
    const [items, counts] = await Promise.all([
      prisma.growthConversation.findMany({
        where, orderBy: [{ urgent: 'desc' }, { needsAttention: 'desc' }, { lastMessageAt: 'desc' }], take: 200,
        include: { lead: { select: { id: true, fullName: true, phone: true, status: true, assignedTo: { select: { fullName: true } } } } },
      }),
      prisma.growthConversation.groupBy({ by: ['needsAttention'], where: { channel: { in: ['WHATSAPP', 'MESSENGER', 'INSTAGRAM'] } }, _count: true }),
    ]);
    res.json({ items: items.map((c) => ({ ...c, windowOpen: windowOpen(c) })), attention: counts.find((c) => c.needsAttention)?._count ?? 0 });
  }),
);

async function visibleConversation(req: Request, id: string) {
  const c = await prisma.growthConversation.findFirst({ where: { id, ...linkedVisible(req) } });
  if (!c) throw notFound('المحادثة غير موجودة أو ليست ضمن صلاحياتك');
  return c;
}

growthAgentsRouter.get(
  '/inbox/:id',
  requirePerm('growth.leads.view'),
  ah(async (req, res) => {
    const c = await visibleConversation(req, req.params.id);
    const [messages, lead] = await Promise.all([
      prisma.growthMessage.findMany({ where: { conversationId: c.id }, orderBy: { at: 'desc' }, take: 300 }),
      c.leadId ? prisma.growthLead.findUnique({ where: { id: c.leadId }, include: { growthService: { select: { name: true } }, assignedTo: { select: { fullName: true } } } }) : null,
    ]);
    if (c.unread) await prisma.growthConversation.update({ where: { id: c.id }, data: { unread: 0 } });
    const cfg = await (await import('./config')).loadGrowthConfig();
    res.json({ ...c, unread: 0, windowOpen: windowOpen(c), messages: messages.reverse(), lead, template: cfg.followUp.waTemplate });
  }),
);

growthAgentsRouter.post(
  '/inbox/:id/reply',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const body = parse(z.object({ text: z.string().trim().min(1, 'اكتب الرسالة').max(3000), template: z.object({ name: z.string().trim().min(1).max(120), language: z.string().trim().min(2).max(10), params: z.array(z.string().max(200)).max(10).optional() }).optional() }).or(z.object({ text: z.literal('').optional(), template: z.object({ name: z.string().trim().min(1).max(120), language: z.string().trim().min(2).max(10), params: z.array(z.string().max(200)).max(10).optional() }) })), req.body);
    const c = await visibleConversation(req, req.params.id);
    try {
      // A staff reply takes the conversation over: the agent stops answering it until it is handed back.
      if (c.mode === 'AGENT') await engineCall(await loadConnections(), 'POST', '/sync/mode', { conversationId: c.engineId, mode: 'HUMAN' });
      const m = await sendInConversation(c, { text: body.text || undefined, template: body.template, author: 'STAFF', userId: req.ctx.userId, staffName: req.ctx.userName });
      await prisma.growthConversation.update({ where: { id: c.id }, data: { mode: 'HUMAN', needsAttention: false, urgent: false } });
      if (c.leadId) {
        const lead = await resolveLead(prisma, c.leadId);
        if (lead) await prisma.growthLeadActivity.create({ data: { leadId: lead.id, type: 'staff_reply', channel: c.channel, body: (body.text || `[قالب ${body.template?.name}]`).slice(0, 500), actor: req.ctx.userName, userId: req.ctx.userId } });
      }
      res.status(201).json(m);
    } catch (e) {
      engineErr(e);
    }
  }),
);

growthAgentsRouter.post(
  '/inbox/:id/mode',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const { mode } = parse(z.object({ mode: z.enum(['AGENT', 'HUMAN']) }), req.body);
    const c = await visibleConversation(req, req.params.id);
    try {
      await engineCall(await loadConnections(), 'POST', '/sync/mode', { conversationId: c.engineId, mode });
    } catch (e) {
      engineErr(e);
    }
    const u = await prisma.$transaction(async (tx) => {
      const r = await tx.growthConversation.update({ where: { id: c.id }, data: { mode, needsAttention: false, urgent: false } });
      await audit(tx, req.ctx, { action: 'growth.conversation.mode', entityType: 'growth_conversation', entityId: c.id, summary: mode === 'HUMAN' ? 'استلام المحادثة من الوكيل' : 'إعادة المحادثة للوكيل' });
      return r;
    });
    res.json(u);
  }),
);

growthAgentsRouter.post(
  '/inbox/:id/resolve',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const c = await visibleConversation(req, req.params.id);
    res.json(await prisma.growthConversation.update({ where: { id: c.id }, data: { needsAttention: false, urgent: false } }));
  }),
);

// ───────────── Test chat (the real agent, nothing sent, no lead) ─────────────

growthAgentsRouter.post(
  '/simulate',
  requireAnyPerm('growth.agents.manage', 'growth.knowledge.approve'),
  ah(async (req, res) => {
    const body = parse(z.object({ text: z.string().trim().max(2000).default(''), reset: z.boolean().default(false) }), req.body);
    try {
      res.json(await engineCall(await loadConnections(), 'POST', '/sync/simulate', { sessionId: `user-${req.ctx.userId}`, text: body.text, reset: body.reset }, 90_000));
    } catch (e) {
      engineErr(e);
    }
  }),
);

// ───────────── Voice agent ─────────────

growthAgentsRouter.get(
  '/voice/setup',
  requirePerm('growth.agents.manage'),
  ah(async (_req, res) => {
    try {
      res.json(await engineCall(await loadConnections(), 'GET', '/sync/voice-setup'));
    } catch (e) {
      engineErr(e);
    }
  }),
);

growthAgentsRouter.get(
  '/calls',
  requirePerm('growth.leads.view'),
  ah(async (req, res) => {
    const q = parse(z.object({ from: z.string().optional(), to: z.string().optional() }), req.query);
    const { from, to } = rangeFromQuery(q.from, q.to);
    res.json(await prisma.growthCall.findMany({
      where: { startedAt: { gte: from, lte: to }, ...linkedVisible(req) }, orderBy: { startedAt: 'desc' }, take: 300,
      include: { lead: { select: { id: true, fullName: true, phone: true, status: true } } },
    }));
  }),
);

// ───────────── Booking: free times per service line, and confirming a lead's appointment ─────────────

growthAgentsRouter.get(
  '/doctors',
  requirePerm('growth.access'),
  ah(async (_req, res) => {
    res.json(await prisma.user.findMany({ where: { staffType: 'DOCTOR', isActive: true, deletedAt: null }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }));
  }),
);

growthAgentsRouter.get(
  '/services/:id/availability',
  requirePerm('growth.leads.view'),
  ah(async (req, res) => {
    const [rules, slots] = await Promise.all([
      prisma.growthAvailability.findMany({ where: { growthServiceId: req.params.id }, orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }], include: { doctor: { select: { id: true, fullName: true } } } }),
      freeSlots(prisma, { growthServiceId: req.params.id, perService: 60 }),
    ]);
    res.json({ rules, slots: slots[0]?.slots ?? [] });
  }),
);

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'الوقت بصيغة 24 ساعة مثل 16:30');

growthAgentsRouter.put(
  '/services/:id/availability',
  requirePerm('growth.knowledge.approve'),
  ah(async (req, res) => {
    const rules = parse(z.array(z.object({ doctorId: z.string().uuid(), weekday: z.number().int().min(0).max(6), startTime: hhmm, endTime: hhmm, slotMinutes: z.number().int().min(10).max(240), isActive: z.boolean().default(true) })).max(60), req.body);
    for (const r of rules) if (r.startTime >= r.endTime) throw badRequest('وقت البداية يجب أن يكون قبل النهاية');
    const svc = await prisma.growthService.findUnique({ where: { id: req.params.id } });
    if (!svc) throw notFound();
    const doctors = await prisma.user.count({ where: { id: { in: [...new Set(rules.map((r) => r.doctorId))] }, staffType: 'DOCTOR', deletedAt: null } });
    if (doctors !== new Set(rules.map((r) => r.doctorId)).size) throw badRequest('اختر طبيباً صحيحاً');
    await prisma.$transaction(async (tx) => {
      await tx.growthAvailability.deleteMany({ where: { growthServiceId: svc.id } });
      if (rules.length) await tx.growthAvailability.createMany({ data: rules.map((r) => ({ ...r, growthServiceId: svc.id })) });
      await audit(tx, req.ctx, { action: 'growth.availability.update', entityType: 'growth_service', entityId: svc.id, summary: `أوقات الحجز لخدمة ${svc.name}: ${rules.length} فترة`, after: rules });
    });
    const slots = await freeSlots(prisma, { growthServiceId: svc.id, perService: 60 });
    res.json({ rules: await prisma.growthAvailability.findMany({ where: { growthServiceId: svc.id }, orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }], include: { doctor: { select: { id: true, fullName: true } } } }), slots: slots[0]?.slots ?? [] });
  }),
);

/**
 * Links an appointment (created with the program's normal appointment screen/API, which checks conflicts) to the
 * lead: patient linked, status «confirmed», and optionally a confirmation message to the customer.
 */
growthAgentsRouter.post(
  '/leads/:id/appointment',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const body = parse(z.object({ appointmentId: z.string().uuid(), notify: z.boolean().default(false) }), req.body);
    const lead = await prisma.growthLead.findFirst({ where: { id: req.params.id, ...leadVisible(req) } });
    if (!lead || lead.mergedIntoId) throw notFound('العميل غير موجود أو ليس ضمن صلاحياتك');
    const appt = await prisma.appointment.findUnique({ where: { id: body.appointmentId }, include: { doctor: { select: { fullName: true } }, patient: { select: { id: true, fullName: true } } } });
    if (!appt) throw notFound('الموعد غير موجود');
    if (!['SCHEDULED', 'CONFIRMED'].includes(appt.status)) throw badRequest('الموعد ملغى أو منتهٍ');
    const when = appt.startAt.toLocaleString('ar-JO', { weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.growthLead.update({ where: { id: lead.id }, data: { ...statusSideEffects(lead, 'APPOINTMENT_CONFIRMED'), patient: { connect: { id: appt.patientId } }, appointment: { connect: { id: appt.id } }, requestedAt: lead.requestedAt ?? appt.startAt } });
      await tx.growthLeadActivity.create({ data: { leadId: lead.id, type: 'appointment', body: `تأكيد موعد ${when} مع ${appt.doctor.fullName}`, actor: req.ctx.userName, userId: req.ctx.userId, meta: { appointmentId: appt.id } } });
      await audit(tx, req.ctx, { action: 'growth.lead.appointment', entityType: 'growth_lead', entityId: lead.id, summary: `ربط موعد ${appt.patient.fullName} (${when}) بالعميل المحتمل` });
      return u;
    });
    let notified: { ok: boolean; error?: string } | null = null;
    if (body.notify) {
      const conv = await prisma.growthConversation.findFirst({ where: { leadId: lead.id, channel: { in: ['WHATSAPP', 'MESSENGER', 'INSTAGRAM'] } }, orderBy: { lastInboundAt: { sort: 'desc', nulls: 'last' } } });
      if (!conv) notified = { ok: false, error: 'لا توجد محادثة للعميل على واتساب أو ماسنجر أو إنستغرام' };
      else if (!windowOpen(conv)) notified = { ok: false, error: 'مرّ أكثر من 24 ساعة على آخر رسالة من العميل — أبلغه بالهاتف' };
      else {
        const clinic = await getSetting('clinic');
        const text = `تم تأكيد موعدك ✅\n${when} مع ${appt.doctor.fullName}${clinic.address ? `\nالعنوان: ${clinic.address}` : ''}\nإذا بدك تغيّر الموعد احكيلنا.`;
        try {
          await sendInConversation(conv, { text, author: 'STAFF', userId: req.ctx.userId, staffName: req.ctx.userName });
          notified = { ok: true };
        } catch (e) {
          notified = { ok: false, error: (e as Error).message };
        }
      }
    }
    res.json({ lead: updated, notified });
  }),
);

// ───────────── Spending, ad spend, reports, proposals, CMO chat ─────────────

growthAgentsRouter.get(
  '/usage',
  requireAnyPerm('growth.reports.view', 'growth.agents.manage'),
  ah(async (req, res) => {
    const q = parse(z.object({ from: z.string().optional(), to: z.string().optional() }), req.query);
    const { from, to } = rangeFromQuery(q.from, q.to);
    const rows = await prisma.growthUsage.findMany({ where: { day: { gte: dateOnly(from), lte: dateOnly(to) } }, orderBy: [{ day: 'desc' }, { agent: 'asc' }] });
    res.json(rows.map((r) => ({ ...r, costUsd: num(r.costUsd) })));
  }),
);

growthAgentsRouter.get(
  '/ad-spend',
  requireAnyPerm('growth.reports.view', 'growth.agents.manage'),
  ah(async (req, res) => {
    const q = parse(z.object({ from: z.string().optional(), to: z.string().optional() }), req.query);
    const { from, to } = rangeFromQuery(q.from, q.to);
    res.json(await prisma.growthAdSpend.findMany({ where: { date: { gte: dateOnly(from), lte: dateOnly(to) } }, orderBy: { date: 'desc' } }));
  }),
);

growthAgentsRouter.post(
  '/ad-spend',
  requirePerm('growth.agents.manage'),
  ah(async (req, res) => {
    const b = parse(z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'التاريخ'), channel: z.enum(['PHONE', 'WHATSAPP', 'MESSENGER', 'INSTAGRAM', 'WALK_IN', 'REFERRAL', 'OTHER']).nullable().optional(),
      platform: z.string().trim().min(2, 'المنصة').max(60), campaign: nullableStr(120), amount: z.coerce.number().positive('المبلغ').max(1_000_000), notes: nullableStr(500),
    }), req.body);
    const row = await prisma.$transaction(async (tx) => {
      const r = await tx.growthAdSpend.create({ data: { ...b, channel: b.channel ?? null, date: new Date(`${b.date}T00:00:00Z`), createdById: req.ctx.userId } });
      await audit(tx, req.ctx, { action: 'growth.adspend.create', entityType: 'growth_ad_spend', entityId: r.id, summary: `إنفاق إعلاني ${b.amount} — ${b.platform}`, after: r });
      return r;
    });
    res.status(201).json(row);
  }),
);

growthAgentsRouter.delete(
  '/ad-spend/:id',
  requirePerm('growth.agents.manage'),
  ah(async (req, res) => {
    const r = await prisma.growthAdSpend.findUnique({ where: { id: req.params.id } });
    if (!r) throw notFound();
    await prisma.$transaction(async (tx) => {
      await tx.growthAdSpend.delete({ where: { id: r.id } });
      await audit(tx, req.ctx, { action: 'growth.adspend.delete', entityType: 'growth_ad_spend', entityId: r.id, summary: `حذف إنفاق إعلاني ${num(r.amount)} — ${r.platform}`, before: r });
    });
    res.json({ ok: true });
  }),
);

growthAgentsRouter.get(
  '/metrics',
  requirePerm('growth.reports.view'),
  ah(async (req, res) => {
    const q = parse(z.object({ from: z.string().optional(), to: z.string().optional() }), req.query);
    const { from, to } = rangeFromQuery(q.from, q.to);
    res.json(await computeMetrics(from, to));
  }),
);

growthAgentsRouter.get(
  '/reports',
  requirePerm('growth.reports.view'),
  ah(async (_req, res) => {
    res.json(await prisma.growthReport.findMany({ orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, kind: true, periodFrom: true, periodTo: true, status: true, summary: true, error: true, model: true, costUsd: true, createdAt: true, _count: { select: { proposals: true } } } }));
  }),
);

growthAgentsRouter.get(
  '/reports/:id',
  requirePerm('growth.reports.view'),
  ah(async (req, res) => {
    const r = await prisma.growthReport.findUnique({ where: { id: req.params.id }, include: { proposals: { orderBy: { createdAt: 'asc' } } } });
    if (!r) throw notFound();
    res.json(r);
  }),
);

growthAgentsRouter.post(
  '/reports',
  requirePerm('growth.agents.manage'),
  ah(async (req, res) => {
    const q = parse(z.object({ from: z.string(), to: z.string() }), req.body);
    const { from, to } = rangeFromQuery(q.from, q.to);
    const r = await generateReport('MANUAL', from, to, req.ctx.userId);
    res.status(201).json(r);
  }),
);

growthAgentsRouter.get(
  '/proposals',
  requirePerm('growth.reports.view'),
  ah(async (req, res) => {
    const { status } = parse(z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).default('PENDING') }), req.query);
    res.json(await prisma.growthProposal.findMany({ where: { status }, orderBy: { createdAt: 'desc' }, take: 200, include: { report: { select: { id: true, kind: true, periodFrom: true, periodTo: true } } } }));
  }),
);

/** Approving never changes the agents directly: a reply / knowledge proposal becomes a DRAFT entry to review and approve. */
growthAgentsRouter.post(
  '/proposals/:id/:decision(approve|reject)',
  requirePerm('growth.agents.manage'),
  ah(async (req, res) => {
    const { note } = parse(z.object({ note: nullableStr(500) }), req.body ?? {});
    const approve = req.params.decision === 'approve';
    const row = await prisma.$transaction(async (tx) => {
      const p = await tx.growthProposal.findUnique({ where: { id: req.params.id } });
      if (!p) throw notFound();
      if (p.status !== 'PENDING') throw badRequest('تم اتخاذ قرار بهذا المقترح مسبقاً');
      let knowledgeId: string | null = null;
      if (approve && ['KNOWLEDGE', 'OBJECTION', 'AGENT_INSTRUCTION'].includes(p.type) && p.content) {
        const k = await tx.growthKnowledge.create({
          data: { category: p.type === 'OBJECTION' ? 'OBJECTION' : p.type === 'AGENT_INSTRUCTION' ? 'OTHER' : 'FAQ', title: p.title.slice(0, 160), content: p.content, status: 'DRAFT', createdById: req.ctx.userId, updatedById: req.ctx.userId },
        });
        knowledgeId = k.id;
      }
      const u = await tx.growthProposal.update({ where: { id: p.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: req.ctx.userId, decidedAt: new Date(), decisionNote: note ?? null, knowledgeId } });
      await audit(tx, req.ctx, { action: approve ? 'growth.proposal.approve' : 'growth.proposal.reject', entityType: 'growth_proposal', entityId: p.id, summary: `${approve ? 'موافقة' : 'رفض'}: ${p.title}` });
      return u;
    });
    res.json(row);
  }),
);

growthAgentsRouter.get(
  '/cmo/chat',
  requirePerm('growth.reports.view'),
  ah(async (req, res) => {
    res.json(await prisma.growthCmoMessage.findMany({ where: { userId: req.ctx.userId }, orderBy: { createdAt: 'asc' }, take: 100 }));
  }),
);

growthAgentsRouter.post(
  '/cmo/chat',
  requirePerm('growth.reports.view'),
  ah(async (req, res) => {
    const { message } = parse(z.object({ message: z.string().trim().min(2, 'اكتب سؤالك').max(2000) }), req.body);
    try {
      res.status(201).json(await chat(req.ctx.userId, message));
    } catch (e) {
      engineErr(e);
    }
  }),
);

growthAgentsRouter.delete(
  '/cmo/chat',
  requirePerm('growth.reports.view'),
  ah(async (req, res) => {
    await prisma.growthCmoMessage.deleteMany({ where: { userId: req.ctx.userId } });
    res.json({ ok: true });
  }),
);
