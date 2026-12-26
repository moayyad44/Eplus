import { Router, type Request } from 'express';
import { z } from 'zod';
import { GrowthKnowledgeCategory, Prisma, type GrowthChannel, type GrowthLeadStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ah, nullableStr, optionalDate, pageQuery, paged, paginate, sortBy } from '../../lib/http';
import { parse } from '../../lib/validate';
import { audit } from '../../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { num } from '../../lib/money';
import { rangeFromQuery } from '../../lib/dates';
import { notifyPermission, usersWithPermission } from '../../lib/notify';
import { requireAnyPerm, requirePerm } from '../../middleware/auth';
import { growthConfigSchema, loadGrowthConfig, saveGrowthConfig } from './config';
import { agentKnowledge } from './knowledge';
import { askQuestion } from './questions';
import { growthAgentsRouter } from './routes-agents';
import { loadSyncState } from './sync';
import { LEAD_STATUSES, cleanPhone, findLeadByPhone, recordContact, resolveLead, statusSideEffects } from './leads';

/** EmergencyPlus AI Growth API. Every route needs `growth.access` plus its own permission. */
export const growthRouter = Router();
growthRouter.use(requirePerm('growth.access'));

const CHANNELS = ['PHONE', 'WHATSAPP', 'MESSENGER', 'INSTAGRAM', 'WALK_IN', 'REFERRAL', 'OTHER'] as const;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/** Staff without «view all» see the leads assigned to them and the ones nobody took yet. */
const visibleWhere = (req: Request): Prisma.GrowthLeadWhereInput =>
  req.ctx.perms.has('growth.leads.view_all') ? {} : { OR: [{ assignedToId: req.ctx.userId }, { assignedToId: null }] };

async function visibleLead(req: Request, id: string) {
  const lead = await prisma.growthLead.findFirst({ where: { id, ...visibleWhere(req) } });
  if (!lead) throw notFound('العميل غير موجود أو ليس ضمن صلاحياتك');
  return lead;
}

const activity = (tx: Prisma.TransactionClient, req: Request, leadId: string, type: string, body?: string | null, meta?: object) =>
  tx.growthLeadActivity.create({ data: { leadId, type, body: body ?? null, meta: meta as never, actor: req.ctx.userName, userId: req.ctx.userId } });

// ───────────── Overview (home page figures) ─────────────

growthRouter.get(
  '/overview',
  requireAnyPerm('growth.leads.view', 'growth.reports.view'),
  ah(async (req, res) => {
    const q = parse(z.object({ from: z.string().optional(), to: z.string().optional() }), req.query);
    const { from, to } = rangeFromQuery(q.from, q.to);
    const scope: Prisma.GrowthLeadWhereInput = { mergedIntoId: null, ...visibleWhere(req) };
    const inRange: Prisma.GrowthLeadWhereInput = { ...scope, firstContactAt: { gte: from, lte: to } };
    const [newLeads, byStatus, bySource, byService, confirmed, visited, contacted, openQuestions, needHuman, followDue, services, cfg] = await Promise.all([
      prisma.growthLead.count({ where: inRange }),
      prisma.growthLead.groupBy({ by: ['status'], where: inRange, _count: true }),
      prisma.growthLead.groupBy({ by: ['source'], where: inRange, _count: true }),
      prisma.growthLead.groupBy({ by: ['growthServiceId'], where: inRange, _count: true }),
      prisma.growthLead.count({ where: { ...scope, confirmedAt: { gte: from, lte: to } } }),
      prisma.growthLead.count({ where: { ...scope, visitedAt: { gte: from, lte: to } } }),
      prisma.growthLead.count({ where: { ...scope, lastContactAt: { gte: from, lte: to } } }),
      prisma.growthQuestion.count({ where: { status: 'OPEN' } }),
      prisma.growthLead.count({ where: { ...scope, status: 'HUMAN_SUPPORT' } }),
      prisma.growthLead.count({ where: { ...scope, doNotContact: false, nextFollowUpAt: { lte: new Date() } } }),
      prisma.growthService.findMany({ select: { id: true, name: true } }),
      loadGrowthConfig(),
    ]);
    const sync = await loadSyncState();
    const connected = Boolean(sync.lastOkAt && Date.now() - new Date(sync.lastOkAt).getTime() < 5 * 60_000);
    // Of the leads that first came in this period: how far each one got.
    const reached = await prisma.growthLead.groupBy({
      by: ['source'], where: inRange, _count: { confirmedAt: true, visitedAt: true },
    });
    const svcName = Object.fromEntries(services.map((s) => [s.id, s.name]));
    const funnel = { leads: newLeads, confirmed: reached.reduce((a, r) => a + r._count.confirmedAt, 0), visited: reached.reduce((a, r) => a + r._count.visitedAt, 0) };
    res.json({
      range: { from, to },
      newLeads, contacted, confirmed, visited, openQuestions, needHuman, followDue,
      funnel: { ...funnel, toBooking: pct(funnel.confirmed, funnel.leads), toVisit: pct(funnel.visited, funnel.confirmed), overall: pct(funnel.visited, funnel.leads) },
      byStatus: Object.fromEntries(LEAD_STATUSES.map((s) => [s, byStatus.find((b) => b.status === s)?._count ?? 0])),
      bySource: bySource.map((b) => {
        const r = reached.find((x) => x.source === b.source);
        return { source: b.source, leads: b._count, confirmed: r?._count.confirmedAt ?? 0, visited: r?._count.visitedAt ?? 0 };
      }).sort((a, b) => b.leads - a.leads),
      byService: byService.map((b) => ({ id: b.growthServiceId, name: b.growthServiceId ? svcName[b.growthServiceId] ?? '—' : null, leads: b._count })).sort((a, b) => b.leads - a.leads),
      agents: { voice: cfg.agents.voice.enabled, social: cfg.agents.social.enabled, cmo: cfg.agents.cmo.enabled, connected, lastSyncAt: sync.lastOkAt, syncError: sync.lastError },
    });
  }),
);

// ───────────── Leads (CRM) ─────────────

const leadBody = z.object({
  fullName: nullableStr(120),
  phone: nullableStr(30),
  source: z.enum(CHANNELS),
  sourceDetail: nullableStr(120),
  growthServiceId: z.string().uuid().nullable().optional(),
  interest: z.coerce.number().int().min(1).max(5).nullable().optional(),
  requestedAt: optionalDate,
  requestNote: nullableStr(300),
  agentNotes: nullableStr(2000),
  notes: nullableStr(2000),
  nextFollowUpAt: optionalDate,
  marketingConsent: z.boolean().optional(),
});

growthRouter.get(
  '/leads',
  requirePerm('growth.leads.view'),
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({
      status: z.enum(LEAD_STATUSES as [GrowthLeadStatus, ...GrowthLeadStatus[]]).optional(),
      source: z.enum(CHANNELS).optional(),
      growthServiceId: z.string().uuid().optional(),
      assignedToId: z.union([z.string().uuid(), z.literal('none'), z.literal('me')]).optional(),
      followDue: z.enum(['true']).optional(),
      from: z.string().optional(), to: z.string().optional(),
    }), req.query);
    const digits = q.q?.replace(/\D/g, '');
    const where: Prisma.GrowthLeadWhereInput = {
      AND: [
        { mergedIntoId: null },
        visibleWhere(req),
        ...(q.status ? [{ status: q.status }] : []),
        ...(q.source ? [{ source: q.source }] : []),
        ...(q.growthServiceId ? [{ growthServiceId: q.growthServiceId }] : []),
        ...(q.assignedToId ? [{ assignedToId: q.assignedToId === 'none' ? null : q.assignedToId === 'me' ? req.ctx.userId : q.assignedToId }] : []),
        ...(q.followDue ? [{ doNotContact: false, nextFollowUpAt: { lte: new Date() } }] : []),
        ...(q.from ? [{ firstContactAt: { gte: rangeFromQuery(q.from, q.to).from, lte: rangeFromQuery(q.from, q.to).to } }] : []),
        ...(q.q ? [{ OR: [
          { fullName: { contains: q.q, mode: 'insensitive' as const } },
          ...(digits && digits.length >= 3 ? [{ phone: { contains: cleanPhone(q.q) ?? digits } }] : []),
        ] }] : []),
      ],
    };
    const [items, total] = await Promise.all([
      prisma.growthLead.findMany({
        where, ...paginate(q),
        orderBy: [sortBy(q.sort, ['lastContactAt', 'firstContactAt', 'interest', 'status', 'requestedAt'] as const, 'lastContactAt', q.order), { createdAt: 'desc' }],
        include: { growthService: { select: { id: true, name: true } }, assignedTo: { select: { id: true, fullName: true } }, patient: { select: { id: true, fileNumber: true } } },
      }),
      prisma.growthLead.count({ where }),
    ]);
    res.json(paged(items, total, q));
  }),
);

growthRouter.post(
  '/leads',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const data = parse(leadBody, req.body);
    const phone = data.phone ? cleanPhone(data.phone) : null;
    if (data.phone && !phone) throw badRequest('رقم الهاتف غير صحيح', { fields: { phone: 'رقم الهاتف غير صحيح' } });
    if (!phone && !data.fullName) throw badRequest('أدخل الاسم أو رقم الهاتف على الأقل');
    const lead = await prisma.$transaction(async (tx) => {
      if (phone) {
        const existing = await findLeadByPhone(tx, phone);
        if (existing) throw conflict('هذا الرقم مسجّل مسبقاً لعميل آخر — افتح سجله بدل إنشاء سجل مكرر', { leadId: existing.id });
      }
      const { lead } = await recordContact(tx, { channel: data.source, phone, fullName: data.fullName, growthServiceId: data.growthServiceId, sourceDetail: data.sourceDetail, actor: req.ctx.userName, userId: req.ctx.userId });
      const row = await tx.growthLead.update({
        where: { id: lead.id },
        data: {
          interest: data.interest ?? null, requestedAt: data.requestedAt ?? null, requestNote: data.requestNote ?? null, agentNotes: data.agentNotes ?? null, notes: data.notes ?? null,
          nextFollowUpAt: data.nextFollowUpAt ?? null,
          ...(data.marketingConsent && { marketingConsent: true, consentAt: new Date() }),
          ...(data.requestedAt && { status: 'APPOINTMENT_REQUESTED' }),
        },
      });
      await audit(tx, req.ctx, { action: 'growth.lead.create', entityType: 'growth_lead', entityId: row.id, summary: `عميل محتمل: ${row.fullName ?? row.phone}`, after: row });
      return row;
    });
    res.status(201).json(lead);
  }),
);

growthRouter.get(
  '/leads/:id',
  requirePerm('growth.leads.view'),
  ah(async (req, res) => {
    const base = await visibleLead(req, req.params.id);
    const lead = await prisma.growthLead.findUniqueOrThrow({
      where: { id: base.id },
      include: {
        growthService: { select: { id: true, name: true } }, assignedTo: { select: { id: true, fullName: true } },
        patient: { select: { id: true, fileNumber: true, fullName: true, phone: true } },
        appointment: { select: { id: true, startAt: true, status: true, doctor: { select: { fullName: true } } } },
        identities: { orderBy: { createdAt: 'asc' } },
        activities: { orderBy: { createdAt: 'desc' }, take: 200 },
        questions: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, question: true, status: true, createdAt: true } },
        conversations: { orderBy: { lastMessageAt: 'desc' }, select: { id: true, channel: true, mode: true, lastMessageAt: true, preview: true, needsAttention: true } },
        calls: { orderBy: { startedAt: 'desc' }, take: 20, select: { id: true, startedAt: true, durationSec: true, summary: true, successful: true } },
      },
    });
    // Same phone in the patient files (so the lead is linked, never duplicated as a new patient).
    const patientMatches = lead.phone && !lead.patientId
      ? await prisma.patient.findMany({ where: { deletedAt: null, OR: [{ phone: lead.phone }, { altPhone: lead.phone }] }, select: { id: true, fileNumber: true, fullName: true, phone: true }, take: 5 })
      : [];
    // Results since the first contact: visits and invoices of the linked patient.
    let results = null as null | { visits: number; invoices: number; revenue: number; lastVisitAt: Date | null };
    if (lead.patientId) {
      const since = { gte: lead.firstContactAt };
      const [visits, last, inv] = await Promise.all([
        prisma.visit.count({ where: { patientId: lead.patientId, createdAt: since, status: { notIn: ['CANCELLED', 'NO_SHOW'] } } }),
        prisma.visit.findFirst({ where: { patientId: lead.patientId, createdAt: since, status: { notIn: ['CANCELLED', 'NO_SHOW'] } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
        prisma.invoice.aggregate({ where: { patientId: lead.patientId, createdAt: since, status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE'] } }, _sum: { total: true }, _count: true }),
      ]);
      results = { visits, invoices: inv._count, revenue: num(inv._sum.total), lastVisitAt: last?.createdAt ?? null };
    }
    res.json({ ...lead, patientMatches, results });
  }),
);

growthRouter.put(
  '/leads/:id',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const data = parse(leadBody.partial(), req.body);
    const before = await visibleLead(req, req.params.id);
    if (before.mergedIntoId) throw badRequest('هذا السجل مدموج بسجل آخر');
    let phone: string | null | undefined;
    if (data.phone !== undefined) {
      phone = data.phone ? cleanPhone(data.phone) : null;
      if (data.phone && !phone) throw badRequest('رقم الهاتف غير صحيح', { fields: { phone: 'رقم الهاتف غير صحيح' } });
    }
    const row = await prisma.$transaction(async (tx) => {
      if (phone && phone !== before.phone) {
        const other = await findLeadByPhone(tx, phone);
        if (other && other.id !== before.id) throw conflict('هذا الرقم مسجّل لعميل آخر — استخدم «دمج» لتوحيد السجلين', { leadId: other.id });
      }
      const { marketingConsent, ...rest } = data;
      const updated = await tx.growthLead.update({
        where: { id: before.id },
        data: {
          ...rest, ...(phone !== undefined && { phone }),
          ...(marketingConsent !== undefined && marketingConsent !== before.marketingConsent && { marketingConsent, consentAt: marketingConsent ? new Date() : null }),
        },
      });
      await activity(tx, req, before.id, 'update');
      await audit(tx, req.ctx, { action: 'growth.lead.update', entityType: 'growth_lead', entityId: before.id, before, after: updated });
      return updated;
    });
    res.json(row);
  }),
);

growthRouter.post(
  '/leads/:id/status',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const body = parse(z.object({
      status: z.enum(LEAD_STATUSES as [GrowthLeadStatus, ...GrowthLeadStatus[]]),
      note: nullableStr(1000),
      lostReason: nullableStr(300),
      nextFollowUpAt: optionalDate,
    }), req.body);
    const before = await visibleLead(req, req.params.id);
    if (before.mergedIntoId) throw badRequest('هذا السجل مدموج بسجل آخر');
    if (body.status === 'NOT_INTERESTED' && !body.lostReason) throw badRequest('اذكر سبب عدم الاهتمام (يفيد تحليل أسباب فقدان العملاء)', { fields: { lostReason: 'مطلوب' } });
    const row = await prisma.$transaction(async (tx) => {
      const updated = await tx.growthLead.update({
        where: { id: before.id },
        data: {
          ...statusSideEffects(before, body.status),
          ...(body.lostReason !== undefined && { lostReason: body.lostReason }),
          ...(body.status === 'FOLLOW_UP' && body.nextFollowUpAt && { nextFollowUpAt: body.nextFollowUpAt }),
        },
      });
      await activity(tx, req, before.id, 'status', body.note ?? body.lostReason ?? null, { from: before.status, to: body.status });
      await audit(tx, req.ctx, { action: 'growth.lead.status', entityType: 'growth_lead', entityId: before.id, summary: `${before.status} ← ${body.status}`, before: { status: before.status }, after: { status: body.status } });
      if (body.status === 'HUMAN_SUPPORT') {
        await notifyPermission('growth.leads.manage', { type: 'SYSTEM', title: `عميل يحتاج موظفاً: ${before.fullName ?? before.phone ?? ''}`, body: body.note ?? undefined, link: `/growth/leads/${before.id}`, dedupeKey: `growth-human:${before.id}:${Date.now()}` }, tx);
      }
      return updated;
    });
    res.json(row);
  }),
);

growthRouter.post(
  '/leads/:id/notes',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const { body, channel } = parse(z.object({ body: z.string().trim().min(1).max(2000), channel: z.enum(CHANNELS).nullable().optional() }), req.body);
    const lead = await visibleLead(req, req.params.id);
    await prisma.$transaction(async (tx) => {
      await tx.growthLeadActivity.create({ data: { leadId: lead.id, type: channel ? 'contact' : 'note', channel: (channel ?? null) as GrowthChannel | null, body, actor: req.ctx.userName, userId: req.ctx.userId } });
      if (channel) await tx.growthLead.update({ where: { id: lead.id }, data: { lastContactAt: new Date() } });
    });
    res.status(201).json({ ok: true });
  }),
);

growthRouter.post(
  '/leads/:id/assign',
  requirePerm('growth.leads.assign'),
  ah(async (req, res) => {
    const { userId } = parse(z.object({ userId: z.string().uuid().nullable() }), req.body);
    const lead = await visibleLead(req, req.params.id);
    if (userId) {
      const allowed = await usersWithPermission('growth.leads.manage');
      if (!allowed.includes(userId)) throw badRequest('هذا المستخدم لا يملك صلاحية متابعة العملاء المحتملين');
    }
    await prisma.$transaction(async (tx) => {
      await tx.growthLead.update({ where: { id: lead.id }, data: { assignedToId: userId } });
      const u = userId ? await tx.user.findUnique({ where: { id: userId }, select: { fullName: true } }) : null;
      await activity(tx, req, lead.id, 'assign', u?.fullName ?? null);
      await audit(tx, req.ctx, { action: 'growth.lead.assign', entityType: 'growth_lead', entityId: lead.id, summary: u ? `إسناد إلى ${u.fullName}` : 'إلغاء الإسناد' });
      if (userId && userId !== req.ctx.userId) {
        await tx.notification.create({ data: { userId, type: 'SYSTEM', title: `أُسند إليك عميل محتمل: ${lead.fullName ?? lead.phone ?? ''}`, link: `/growth/leads/${lead.id}` } });
      }
    });
    res.json({ ok: true });
  }),
);

/** Links the lead to an existing patient file (found by phone or chosen by staff). Never creates a patient by itself. */
growthRouter.post(
  '/leads/:id/link-patient',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const { patientId } = parse(z.object({ patientId: z.string().uuid().nullable() }), req.body);
    const lead = await visibleLead(req, req.params.id);
    const p = patientId ? await prisma.patient.findFirst({ where: { id: patientId, deletedAt: null }, select: { id: true, fullName: true, fileNumber: true } }) : null;
    if (patientId && !p) throw notFound('ملف المريض غير موجود');
    await prisma.$transaction(async (tx) => {
      await tx.growthLead.update({ where: { id: lead.id }, data: { patientId: p?.id ?? null, ...(p && !lead.fullName && { fullName: p.fullName }) } });
      await activity(tx, req, lead.id, 'link_patient', p ? `${p.fullName} (${p.fileNumber})` : null);
      await audit(tx, req.ctx, { action: 'growth.lead.link_patient', entityType: 'growth_lead', entityId: lead.id, summary: p ? `ربط بملف ${p.fileNumber}` : 'إلغاء الربط بملف المريض' });
    });
    res.json({ ok: true });
  }),
);

/** Two records of the same person (e.g. Instagram, then a phone call): everything moves to the kept one. */
growthRouter.post(
  '/leads/:id/merge',
  requirePerm('growth.leads.assign'),
  ah(async (req, res) => {
    const { intoId } = parse(z.object({ intoId: z.string().uuid() }), req.body);
    const from = await visibleLead(req, req.params.id);
    const into = await visibleLead(req, intoId);
    if (from.id === into.id) throw badRequest('لا يمكن دمج السجل بنفسه');
    if (from.mergedIntoId || into.mergedIntoId) throw badRequest('أحد السجلين مدموج مسبقاً');
    await prisma.$transaction(async (tx) => {
      await tx.growthLeadIdentity.updateMany({ where: { leadId: from.id }, data: { leadId: into.id } });
      await tx.growthLeadActivity.updateMany({ where: { leadId: from.id }, data: { leadId: into.id } });
      await tx.growthQuestion.updateMany({ where: { leadId: from.id }, data: { leadId: into.id } });
      // Keep what the kept record lacks; the earliest first contact wins.
      await tx.growthLead.update({
        where: { id: into.id },
        data: {
          fullName: into.fullName ?? from.fullName, phone: into.phone ?? from.phone, growthServiceId: into.growthServiceId ?? from.growthServiceId,
          patientId: into.patientId ?? from.patientId, appointmentId: into.appointmentId ?? from.appointmentId, assignedToId: into.assignedToId ?? from.assignedToId,
          interest: Math.max(into.interest ?? 0, from.interest ?? 0) || null,
          firstContactAt: from.firstContactAt < into.firstContactAt ? from.firstContactAt : into.firstContactAt,
          lastContactAt: from.lastContactAt > into.lastContactAt ? from.lastContactAt : into.lastContactAt,
          doNotContact: into.doNotContact || from.doNotContact, doNotContactAt: into.doNotContactAt ?? from.doNotContactAt,
          notes: [into.notes, from.notes].filter(Boolean).join('\n') || null,
        },
      });
      await tx.growthLead.update({ where: { id: from.id }, data: { mergedIntoId: into.id, phone: null } });
      await activity(tx, req, into.id, 'merge', from.fullName ?? from.phone ?? null, { mergedId: from.id });
      await audit(tx, req.ctx, { action: 'growth.lead.merge', entityType: 'growth_lead', entityId: into.id, summary: `دمج سجل ${from.id} في ${into.id}`, before: from });
    });
    res.json({ ok: true, id: into.id });
  }),
);

/** The customer asked not to be contacted again: every follow-up stops, for good, until they contact us and agree. */
growthRouter.post(
  '/leads/:id/do-not-contact',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const { value, note } = parse(z.object({ value: z.boolean(), note: nullableStr(300) }), req.body);
    const lead = await visibleLead(req, req.params.id);
    await prisma.$transaction(async (tx) => {
      await tx.growthLead.update({
        where: { id: lead.id },
        data: value ? { doNotContact: true, doNotContactAt: new Date(), nextFollowUpAt: null, marketingConsent: false, consentAt: null } : { doNotContact: false, doNotContactAt: null },
      });
      await activity(tx, req, lead.id, value ? 'do_not_contact' : 'contact_allowed', note);
      await audit(tx, req.ctx, { action: value ? 'growth.lead.do_not_contact' : 'growth.lead.contact_allowed', entityType: 'growth_lead', entityId: lead.id, summary: note ?? undefined });
    });
    res.json({ ok: true });
  }),
);

/** Staff who may follow up leads (for the «responsible» field). */
growthRouter.get(
  '/staff',
  requirePerm('growth.leads.view'),
  ah(async (_req, res) => {
    const ids = await usersWithPermission('growth.leads.manage');
    res.json(await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }));
  }),
);

// ───────────── Service lines (linked to the billing catalog) ─────────────

const serviceBody = z.object({
  name: z.string().trim().min(2).max(80),
  description: nullableStr(2000),
  audience: nullableStr(1000),
  valueProposition: nullableStr(1000),
  approach: nullableStr(2000),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
  items: z.array(z.object({ serviceId: z.string().uuid(), publishPrice: z.boolean().default(false), note: nullableStr(300) })).max(60).optional(),
});

growthRouter.get(
  '/services',
  ah(async (_req, res) => {
    const rows = await prisma.growthService.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { items: { include: { service: { select: { id: true, code: true, name: true, price: true, isActive: true, deletedAt: true } } } }, _count: { select: { knowledge: { where: { status: 'APPROVED' } }, leads: { where: { mergedIntoId: null } } } } },
    });
    res.json(rows.map((r) => ({ ...r, items: r.items.map((i) => ({ ...i, service: { ...i.service, price: num(i.service.price) } })) })));
  }),
);

/** Billing catalog lookup for linking (read-only). */
growthRouter.get(
  '/catalog',
  requirePerm('growth.knowledge.approve'),
  ah(async (req, res) => {
    const { q } = parse(z.object({ q: z.string().trim().max(60).optional() }), req.query);
    const rows = await prisma.service.findMany({
      where: { deletedAt: null, isActive: true, ...(q && { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }] }) },
      select: { id: true, code: true, name: true, price: true, category: true }, orderBy: { name: 'asc' }, take: 50,
    });
    res.json(rows.map((r) => ({ ...r, price: num(r.price) })));
  }),
);

async function saveService(req: Request, id: string | null) {
  const data = parse(id ? serviceBody.partial() : serviceBody, req.body);
  return prisma.$transaction(async (tx) => {
    const before = id ? await tx.growthService.findUnique({ where: { id }, include: { items: true } }) : null;
    if (id && !before) throw notFound();
    const { items, ...fields } = data;
    const dup = fields.name ? await tx.growthService.findFirst({ where: { name: fields.name, ...(id && { id: { not: id } }) } }) : null;
    if (dup) throw conflict('يوجد خدمة بنفس الاسم', { fields: { name: 'مكرر' } });
    const row = id
      ? await tx.growthService.update({ where: { id }, data: fields })
      : await tx.growthService.create({ data: fields as Prisma.GrowthServiceCreateInput });
    if (items) {
      const found = await tx.service.count({ where: { id: { in: items.map((i) => i.serviceId) }, deletedAt: null } });
      if (found !== new Set(items.map((i) => i.serviceId)).size) throw badRequest('أحد البنود غير موجود في كتالوج الخدمات');
      await tx.growthServiceItem.deleteMany({ where: { growthServiceId: row.id } });
      if (items.length) await tx.growthServiceItem.createMany({ data: items.map((i) => ({ ...i, growthServiceId: row.id })), skipDuplicates: true });
    }
    const after = await tx.growthService.findUnique({ where: { id: row.id }, include: { items: true } });
    await audit(tx, req.ctx, { action: id ? 'growth.service.update' : 'growth.service.create', entityType: 'growth_service', entityId: row.id, summary: row.name, before, after });
    return after;
  });
}

growthRouter.post('/services', requirePerm('growth.knowledge.approve'), ah(async (req, res) => { res.status(201).json(await saveService(req, null)); }));
growthRouter.put('/services/:id', requirePerm('growth.knowledge.approve'), ah(async (req, res) => { res.json(await saveService(req, req.params.id)); }));

// ───────────── Knowledge base ─────────────

const knowledgeBody = z.object({
  category: z.nativeEnum(GrowthKnowledgeCategory),
  title: z.string().trim().min(2).max(160),
  question: nullableStr(500),
  content: z.string().trim().min(2).max(5000),
  growthServiceId: z.string().uuid().nullable().optional(),
});

growthRouter.get(
  '/knowledge',
  ah(async (req, res) => {
    const q = parse(z.object({
      q: z.string().trim().max(100).optional(),
      category: z.nativeEnum(GrowthKnowledgeCategory).optional(),
      status: z.enum(['DRAFT', 'APPROVED', 'ARCHIVED']).optional(),
      growthServiceId: z.string().uuid().optional(),
    }), req.query);
    const rows = await prisma.growthKnowledge.findMany({
      where: {
        ...(q.status ? { status: q.status } : { status: { not: 'ARCHIVED' } }),
        ...(q.category && { category: q.category }),
        ...(q.growthServiceId && { growthServiceId: q.growthServiceId }),
        ...(q.q && { OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { content: { contains: q.q, mode: 'insensitive' } }, { question: { contains: q.q, mode: 'insensitive' } }] }),
      },
      orderBy: [{ category: 'asc' }, { updatedAt: 'desc' }],
      include: { growthService: { select: { id: true, name: true } } },
      take: 500,
    });
    const ids = [...new Set(rows.flatMap((r) => [r.updatedById, r.approvedById]).filter(Boolean) as string[])];
    const users = Object.fromEntries((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    res.json(rows.map((r) => ({ ...r, updatedByName: r.updatedById ? users[r.updatedById] ?? null : null, approvedByName: r.approvedById ? users[r.approvedById] ?? null : null })));
  }),
);

/** Saved by an approver → approved at once; by other staff → a draft that waits for approval. */
async function createKnowledge(tx: Prisma.TransactionClient, req: Request, data: z.infer<typeof knowledgeBody>, approve: boolean) {
  const canApprove = req.ctx.perms.has('growth.knowledge.approve');
  const ok = approve && canApprove;
  const row = await tx.growthKnowledge.create({
    data: {
      ...data, status: ok ? 'APPROVED' : 'DRAFT',
      createdById: req.ctx.userId, updatedById: req.ctx.userId, ...(ok && { approvedById: req.ctx.userId, approvedAt: new Date() }),
    },
  });
  await audit(tx, req.ctx, { action: 'growth.knowledge.create', entityType: 'growth_knowledge', entityId: row.id, summary: `${row.title}${ok ? ' (معتمد)' : ' (مسودة)'}`, after: row });
  return row;
}

growthRouter.post(
  '/knowledge',
  requirePerm('growth.knowledge.edit'),
  ah(async (req, res) => {
    const data = parse(knowledgeBody.extend({ approve: z.boolean().default(true) }), req.body);
    const { approve, ...fields } = data;
    res.status(201).json(await prisma.$transaction((tx) => createKnowledge(tx, req, fields, approve)));
  }),
);

growthRouter.put(
  '/knowledge/:id',
  requirePerm('growth.knowledge.edit'),
  ah(async (req, res) => {
    const data = parse(knowledgeBody.partial().extend({ approve: z.boolean().default(true) }), req.body);
    const { approve, ...fields } = data;
    const ok = approve && req.ctx.perms.has('growth.knowledge.approve');
    const row = await prisma.$transaction(async (tx) => {
      const before = await tx.growthKnowledge.findUnique({ where: { id: req.params.id } });
      if (!before) throw notFound();
      if (before.status === 'APPROVED' && !req.ctx.perms.has('growth.knowledge.approve')) throw forbidden('تعديل معلومة معتمدة يحتاج صلاحية الاعتماد');
      // Any change to the text goes back through approval (unless an approver saves it).
      const updated = await tx.growthKnowledge.update({
        where: { id: before.id },
        data: {
          ...fields, version: { increment: 1 }, updatedById: req.ctx.userId,
          status: ok ? 'APPROVED' : 'DRAFT', ...(ok ? { approvedById: req.ctx.userId, approvedAt: new Date() } : { approvedById: null, approvedAt: null }),
        },
      });
      await audit(tx, req.ctx, { action: 'growth.knowledge.update', entityType: 'growth_knowledge', entityId: before.id, summary: before.title, before, after: updated });
      return updated;
    });
    res.json(row);
  }),
);

growthRouter.post(
  '/knowledge/:id/approve',
  requirePerm('growth.knowledge.approve'),
  ah(async (req, res) => {
    const row = await prisma.$transaction(async (tx) => {
      const before = await tx.growthKnowledge.findUnique({ where: { id: req.params.id } });
      if (!before) throw notFound();
      const updated = await tx.growthKnowledge.update({ where: { id: before.id }, data: { status: 'APPROVED', approvedById: req.ctx.userId, approvedAt: new Date() } });
      await audit(tx, req.ctx, { action: 'growth.knowledge.approve', entityType: 'growth_knowledge', entityId: before.id, summary: before.title });
      return updated;
    });
    res.json(row);
  }),
);

growthRouter.post(
  '/knowledge/:id/archive',
  requirePerm('growth.knowledge.approve'),
  ah(async (req, res) => {
    const { archived } = parse(z.object({ archived: z.boolean().default(true) }), req.body);
    const row = await prisma.$transaction(async (tx) => {
      const before = await tx.growthKnowledge.findUnique({ where: { id: req.params.id } });
      if (!before) throw notFound();
      const updated = await tx.growthKnowledge.update({ where: { id: before.id }, data: { status: archived ? 'ARCHIVED' : 'DRAFT', ...(!archived && { approvedById: null, approvedAt: null }) } });
      await audit(tx, req.ctx, { action: archived ? 'growth.knowledge.archive' : 'growth.knowledge.restore', entityType: 'growth_knowledge', entityId: before.id, summary: before.title });
      return updated;
    });
    res.json(row);
  }),
);

/** Exactly what the agents may say today (approved entries + publishable prices). */
growthRouter.get(
  '/knowledge/agent-view',
  requireAnyPerm('growth.knowledge.approve', 'growth.agents.manage'),
  ah(async (_req, res) => { res.json(await agentKnowledge()); }),
);

// ───────────── Unanswered questions ─────────────

growthRouter.get(
  '/questions',
  requireAnyPerm('growth.knowledge.edit', 'growth.knowledge.approve'),
  ah(async (req, res) => {
    const { status } = parse(z.object({ status: z.enum(['OPEN', 'ANSWERED', 'DISMISSED']).default('OPEN') }), req.query);
    res.json(await prisma.growthQuestion.findMany({
      where: { status }, orderBy: [{ askedCount: 'desc' }, { createdAt: 'desc' }], take: 300,
      include: { lead: { select: { id: true, fullName: true, phone: true } }, growthService: { select: { id: true, name: true } }, knowledge: { select: { id: true, title: true, status: true } } },
    }));
  }),
);

/** Staff can log a question a customer asked that the clinic has no approved answer for (agents do it automatically). */
growthRouter.post(
  '/questions',
  requirePerm('growth.leads.manage'),
  ah(async (req, res) => {
    const data = parse(z.object({ question: z.string().trim().min(3).max(1000), context: nullableStr(1000), channel: z.enum(CHANNELS).nullable().optional(), leadId: z.string().uuid().nullable().optional(), growthServiceId: z.string().uuid().nullable().optional() }), req.body);
    if (data.leadId) await visibleLead(req, data.leadId);
    const row = await prisma.$transaction((tx) => askQuestion(tx, { ...data, channel: (data.channel ?? null) as GrowthChannel | null }));
    res.status(201).json(row);
  }),
);

growthRouter.post(
  '/questions/:id/answer',
  requirePerm('growth.knowledge.edit'),
  ah(async (req, res) => {
    const data = parse(knowledgeBody.partial({ title: true, category: true }).extend({ approve: z.boolean().default(true) }), req.body);
    const row = await prisma.$transaction(async (tx) => {
      const q = await tx.growthQuestion.findUnique({ where: { id: req.params.id } });
      if (!q) throw notFound();
      if (q.status !== 'OPEN') throw badRequest('تمت معالجة هذا السؤال مسبقاً');
      const k = await createKnowledge(tx, req, {
        category: data.category ?? 'FAQ', title: data.title ?? q.question.slice(0, 160), question: data.question ?? q.question, content: data.content!,
        growthServiceId: data.growthServiceId ?? q.growthServiceId,
      }, data.approve);
      return tx.growthQuestion.update({ where: { id: q.id }, data: { status: 'ANSWERED', knowledgeId: k.id, resolvedById: req.ctx.userId, resolvedAt: new Date() } });
    });
    res.json(row);
  }),
);

growthRouter.post(
  '/questions/:id/dismiss',
  requirePerm('growth.knowledge.approve'),
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: nullableStr(300) }), req.body);
    await prisma.$transaction(async (tx) => {
      const q = await tx.growthQuestion.findUnique({ where: { id: req.params.id } });
      if (!q) throw notFound();
      await tx.growthQuestion.update({ where: { id: q.id }, data: { status: 'DISMISSED', resolvedById: req.ctx.userId, resolvedAt: new Date() } });
      await audit(tx, req.ctx, { action: 'growth.question.dismiss', entityType: 'growth_question', entityId: q.id, summary: `${q.question.slice(0, 120)}${reason ? ` — ${reason}` : ''}` });
    });
    res.json({ ok: true });
  }),
);

// ───────────── Agents settings (each agent switched on/off on its own) ─────────────

growthRouter.get(
  '/config',
  requireAnyPerm('growth.agents.manage', 'growth.reports.view'),
  ah(async (_req, res) => { res.json(await loadGrowthConfig()); }),
);

growthRouter.put(
  '/config',
  requirePerm('growth.agents.manage'),
  ah(async (req, res) => {
    const before = await loadGrowthConfig();
    const merged = growthConfigSchema.parse(deepMerge(before, req.body ?? {}));
    if (merged.followUp.maxAttempts > merged.followUp.delaysHours.length) throw badRequest('عدد محاولات المتابعة أكبر من عدد التوقيتات المحددة', { fields: { 'followUp.maxAttempts': 'غير متطابق' } });
    await prisma.$transaction(async (tx) => {
      await saveGrowthConfig(tx, merged, req.ctx.userId);
      await audit(tx, req.ctx, { action: 'growth.config.update', entityType: 'setting', entityId: 'growth', before, after: merged });
    });
    res.json(merged);
  }),
);

function deepMerge(a: unknown, b: unknown): unknown {
  if (Array.isArray(b) || b === null || typeof b !== 'object') return b === undefined ? a : b;
  const out: Record<string, unknown> = { ...((a && typeof a === 'object' && !Array.isArray(a)) ? (a as Record<string, unknown>) : {}) };
  for (const [k, v] of Object.entries(b as Record<string, unknown>)) out[k] = deepMerge(out[k], v);
  return out;
}

// Stage 2+: engine connection, inbox, voice, CMO, availability (same growth.access gate).
growthRouter.use(growthAgentsRouter);
