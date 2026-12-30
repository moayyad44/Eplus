"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var routes_exports = {};
__export(routes_exports, {
  growthRouter: () => growthRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_notify = require("../../lib/notify");
var import_auth = require("../../middleware/auth");
var import_config = require("./config");
var import_knowledge = require("./knowledge");
var import_questions = require("./questions");
var import_routes_agents = require("./routes-agents");
var import_sync = require("./sync");
var import_leads = require("./leads");
const growthRouter = (0, import_express.Router)();
growthRouter.use((0, import_auth.requirePerm)("growth.access"));
const CHANNELS = ["PHONE", "WHATSAPP", "MESSENGER", "INSTAGRAM", "WALK_IN", "REFERRAL", "OTHER"];
const pct = (a, b) => b ? Math.round(a / b * 1e3) / 10 : 0;
const visibleWhere = (req) => req.ctx.perms.has("growth.leads.view_all") ? {} : { OR: [{ assignedToId: req.ctx.userId }, { assignedToId: null }] };
async function visibleLead(req, id) {
  const lead = await import_prisma.prisma.growthLead.findFirst({ where: { id, ...visibleWhere(req) } });
  if (!lead) throw (0, import_errors.notFound)("\u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0623\u0648 \u0644\u064A\u0633 \u0636\u0645\u0646 \u0635\u0644\u0627\u062D\u064A\u0627\u062A\u0643");
  return lead;
}
const activity = (tx, req, leadId, type, body, meta) => tx.growthLeadActivity.create({ data: { leadId, type, body: body ?? null, meta, actor: req.ctx.userName, userId: req.ctx.userId } });
growthRouter.get(
  "/overview",
  (0, import_auth.requireAnyPerm)("growth.leads.view", "growth.reports.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }), req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    const scope = { mergedIntoId: null, ...visibleWhere(req) };
    const inRange = { ...scope, firstContactAt: { gte: from, lte: to } };
    const [newLeads, byStatus, bySource, byService, confirmed, visited, contacted, openQuestions, needHuman, followDue, services, cfg] = await Promise.all([
      import_prisma.prisma.growthLead.count({ where: inRange }),
      import_prisma.prisma.growthLead.groupBy({ by: ["status"], where: inRange, _count: true }),
      import_prisma.prisma.growthLead.groupBy({ by: ["source"], where: inRange, _count: true }),
      import_prisma.prisma.growthLead.groupBy({ by: ["growthServiceId"], where: inRange, _count: true }),
      import_prisma.prisma.growthLead.count({ where: { ...scope, confirmedAt: { gte: from, lte: to } } }),
      import_prisma.prisma.growthLead.count({ where: { ...scope, visitedAt: { gte: from, lte: to } } }),
      import_prisma.prisma.growthLead.count({ where: { ...scope, lastContactAt: { gte: from, lte: to } } }),
      import_prisma.prisma.growthQuestion.count({ where: { status: "OPEN" } }),
      import_prisma.prisma.growthLead.count({ where: { ...scope, status: "HUMAN_SUPPORT" } }),
      import_prisma.prisma.growthLead.count({ where: { ...scope, doNotContact: false, nextFollowUpAt: { lte: /* @__PURE__ */ new Date() } } }),
      import_prisma.prisma.growthService.findMany({ select: { id: true, name: true } }),
      (0, import_config.loadGrowthConfig)()
    ]);
    const sync = await (0, import_sync.loadSyncState)();
    const connected = Boolean(sync.lastOkAt && Date.now() - new Date(sync.lastOkAt).getTime() < 5 * 6e4);
    const reached = await import_prisma.prisma.growthLead.groupBy({
      by: ["source"],
      where: inRange,
      _count: { confirmedAt: true, visitedAt: true }
    });
    const svcName = Object.fromEntries(services.map((s) => [s.id, s.name]));
    const funnel = { leads: newLeads, confirmed: reached.reduce((a, r) => a + r._count.confirmedAt, 0), visited: reached.reduce((a, r) => a + r._count.visitedAt, 0) };
    res.json({
      range: { from, to },
      newLeads,
      contacted,
      confirmed,
      visited,
      openQuestions,
      needHuman,
      followDue,
      funnel: { ...funnel, toBooking: pct(funnel.confirmed, funnel.leads), toVisit: pct(funnel.visited, funnel.confirmed), overall: pct(funnel.visited, funnel.leads) },
      byStatus: Object.fromEntries(import_leads.LEAD_STATUSES.map((s) => [s, byStatus.find((b) => b.status === s)?._count ?? 0])),
      bySource: bySource.map((b) => {
        const r = reached.find((x) => x.source === b.source);
        return { source: b.source, leads: b._count, confirmed: r?._count.confirmedAt ?? 0, visited: r?._count.visitedAt ?? 0 };
      }).sort((a, b) => b.leads - a.leads),
      byService: byService.map((b) => ({ id: b.growthServiceId, name: b.growthServiceId ? svcName[b.growthServiceId] ?? "\u2014" : null, leads: b._count })).sort((a, b) => b.leads - a.leads),
      agents: { voice: cfg.agents.voice.enabled, social: cfg.agents.social.enabled, cmo: cfg.agents.cmo.enabled, connected, lastSyncAt: sync.lastOkAt, syncError: sync.lastError }
    });
  })
);
const leadBody = import_zod.z.object({
  fullName: (0, import_http.nullableStr)(120),
  phone: (0, import_http.nullableStr)(30),
  source: import_zod.z.enum(CHANNELS),
  sourceDetail: (0, import_http.nullableStr)(120),
  growthServiceId: import_zod.z.string().uuid().nullable().optional(),
  interest: import_zod.z.coerce.number().int().min(1).max(5).nullable().optional(),
  requestedAt: import_http.optionalDate,
  requestNote: (0, import_http.nullableStr)(300),
  agentNotes: (0, import_http.nullableStr)(2e3),
  notes: (0, import_http.nullableStr)(2e3),
  nextFollowUpAt: import_http.optionalDate,
  marketingConsent: import_zod.z.boolean().optional()
});
growthRouter.get(
  "/leads",
  (0, import_auth.requirePerm)("growth.leads.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({
      status: import_zod.z.enum(import_leads.LEAD_STATUSES).optional(),
      source: import_zod.z.enum(CHANNELS).optional(),
      growthServiceId: import_zod.z.string().uuid().optional(),
      assignedToId: import_zod.z.union([import_zod.z.string().uuid(), import_zod.z.literal("none"), import_zod.z.literal("me")]).optional(),
      followDue: import_zod.z.enum(["true"]).optional(),
      from: import_zod.z.string().optional(),
      to: import_zod.z.string().optional()
    }), req.query);
    const digits = q.q?.replace(/\D/g, "");
    const where = {
      AND: [
        { mergedIntoId: null },
        visibleWhere(req),
        ...q.status ? [{ status: q.status }] : [],
        ...q.source ? [{ source: q.source }] : [],
        ...q.growthServiceId ? [{ growthServiceId: q.growthServiceId }] : [],
        ...q.assignedToId ? [{ assignedToId: q.assignedToId === "none" ? null : q.assignedToId === "me" ? req.ctx.userId : q.assignedToId }] : [],
        ...q.followDue ? [{ doNotContact: false, nextFollowUpAt: { lte: /* @__PURE__ */ new Date() } }] : [],
        ...q.from ? [{ firstContactAt: { gte: (0, import_dates.rangeFromQuery)(q.from, q.to).from, lte: (0, import_dates.rangeFromQuery)(q.from, q.to).to } }] : [],
        ...q.q ? [{ OR: [
          { fullName: { contains: q.q, mode: "insensitive" } },
          ...digits && digits.length >= 3 ? [{ phone: { contains: (0, import_leads.cleanPhone)(q.q) ?? digits } }] : []
        ] }] : []
      ]
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.growthLead.findMany({
        where,
        ...(0, import_http.paginate)(q),
        orderBy: [(0, import_http.sortBy)(q.sort, ["lastContactAt", "firstContactAt", "interest", "status", "requestedAt"], "lastContactAt", q.order), { createdAt: "desc" }],
        include: { growthService: { select: { id: true, name: true } }, assignedTo: { select: { id: true, fullName: true } }, patient: { select: { id: true, fileNumber: true } } }
      }),
      import_prisma.prisma.growthLead.count({ where })
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
growthRouter.post(
  "/leads",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(leadBody, req.body);
    const phone = data.phone ? (0, import_leads.cleanPhone)(data.phone) : null;
    if (data.phone && !phone) throw (0, import_errors.badRequest)("\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D", { fields: { phone: "\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D" } });
    if (!phone && !data.fullName) throw (0, import_errors.badRequest)("\u0623\u062F\u062E\u0644 \u0627\u0644\u0627\u0633\u0645 \u0623\u0648 \u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644");
    const lead = await import_prisma.prisma.$transaction(async (tx) => {
      if (phone) {
        const existing = await (0, import_leads.findLeadByPhone)(tx, phone);
        if (existing) throw (0, import_errors.conflict)("\u0647\u0630\u0627 \u0627\u0644\u0631\u0642\u0645 \u0645\u0633\u062C\u0651\u0644 \u0645\u0633\u0628\u0642\u0627\u064B \u0644\u0639\u0645\u064A\u0644 \u0622\u062E\u0631 \u2014 \u0627\u0641\u062A\u062D \u0633\u062C\u0644\u0647 \u0628\u062F\u0644 \u0625\u0646\u0634\u0627\u0621 \u0633\u062C\u0644 \u0645\u0643\u0631\u0631", { leadId: existing.id });
      }
      const { lead: lead2 } = await (0, import_leads.recordContact)(tx, { channel: data.source, phone, fullName: data.fullName, growthServiceId: data.growthServiceId, sourceDetail: data.sourceDetail, actor: req.ctx.userName, userId: req.ctx.userId });
      const row = await tx.growthLead.update({
        where: { id: lead2.id },
        data: {
          interest: data.interest ?? null,
          requestedAt: data.requestedAt ?? null,
          requestNote: data.requestNote ?? null,
          agentNotes: data.agentNotes ?? null,
          notes: data.notes ?? null,
          nextFollowUpAt: data.nextFollowUpAt ?? null,
          ...data.marketingConsent && { marketingConsent: true, consentAt: /* @__PURE__ */ new Date() },
          ...data.requestedAt && { status: "APPOINTMENT_REQUESTED" }
        }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.lead.create", entityType: "growth_lead", entityId: row.id, summary: `\u0639\u0645\u064A\u0644 \u0645\u062D\u062A\u0645\u0644: ${row.fullName ?? row.phone}`, after: row });
      return row;
    });
    res.status(201).json(lead);
  })
);
growthRouter.get(
  "/leads/:id",
  (0, import_auth.requirePerm)("growth.leads.view"),
  (0, import_http.ah)(async (req, res) => {
    const base = await visibleLead(req, req.params.id);
    const lead = await import_prisma.prisma.growthLead.findUniqueOrThrow({
      where: { id: base.id },
      include: {
        growthService: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, fullName: true } },
        patient: { select: { id: true, fileNumber: true, fullName: true, phone: true } },
        appointment: { select: { id: true, startAt: true, status: true, doctor: { select: { fullName: true } } } },
        identities: { orderBy: { createdAt: "asc" } },
        activities: { orderBy: { createdAt: "desc" }, take: 200 },
        questions: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, question: true, status: true, createdAt: true } },
        conversations: { orderBy: { lastMessageAt: "desc" }, select: { id: true, channel: true, mode: true, lastMessageAt: true, preview: true, needsAttention: true } },
        calls: { orderBy: { startedAt: "desc" }, take: 20, select: { id: true, startedAt: true, durationSec: true, summary: true, successful: true } }
      }
    });
    const patientMatches = lead.phone && !lead.patientId ? await import_prisma.prisma.patient.findMany({ where: { deletedAt: null, OR: [{ phone: lead.phone }, { altPhone: lead.phone }] }, select: { id: true, fileNumber: true, fullName: true, phone: true }, take: 5 }) : [];
    let results = null;
    if (lead.patientId) {
      const since = { gte: lead.firstContactAt };
      const [visits, last, inv] = await Promise.all([
        import_prisma.prisma.visit.count({ where: { patientId: lead.patientId, createdAt: since, status: { notIn: ["CANCELLED", "NO_SHOW"] } } }),
        import_prisma.prisma.visit.findFirst({ where: { patientId: lead.patientId, createdAt: since, status: { notIn: ["CANCELLED", "NO_SHOW"] } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
        import_prisma.prisma.invoice.aggregate({ where: { patientId: lead.patientId, createdAt: since, status: { in: ["ISSUED", "PARTIALLY_PAID", "PAID", "OVERDUE"] } }, _sum: { total: true }, _count: true })
      ]);
      results = { visits, invoices: inv._count, revenue: (0, import_money.num)(inv._sum.total), lastVisitAt: last?.createdAt ?? null };
    }
    res.json({ ...lead, patientMatches, results });
  })
);
growthRouter.put(
  "/leads/:id",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(leadBody.partial(), req.body);
    const before = await visibleLead(req, req.params.id);
    if (before.mergedIntoId) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0627\u0644\u0633\u062C\u0644 \u0645\u062F\u0645\u0648\u062C \u0628\u0633\u062C\u0644 \u0622\u062E\u0631");
    let phone;
    if (data.phone !== void 0) {
      phone = data.phone ? (0, import_leads.cleanPhone)(data.phone) : null;
      if (data.phone && !phone) throw (0, import_errors.badRequest)("\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D", { fields: { phone: "\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D" } });
    }
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      if (phone && phone !== before.phone) {
        const other = await (0, import_leads.findLeadByPhone)(tx, phone);
        if (other && other.id !== before.id) throw (0, import_errors.conflict)("\u0647\u0630\u0627 \u0627\u0644\u0631\u0642\u0645 \u0645\u0633\u062C\u0651\u0644 \u0644\u0639\u0645\u064A\u0644 \u0622\u062E\u0631 \u2014 \u0627\u0633\u062A\u062E\u062F\u0645 \xAB\u062F\u0645\u062C\xBB \u0644\u062A\u0648\u062D\u064A\u062F \u0627\u0644\u0633\u062C\u0644\u064A\u0646", { leadId: other.id });
      }
      const { marketingConsent, ...rest } = data;
      const updated = await tx.growthLead.update({
        where: { id: before.id },
        data: {
          ...rest,
          ...phone !== void 0 && { phone },
          ...marketingConsent !== void 0 && marketingConsent !== before.marketingConsent && { marketingConsent, consentAt: marketingConsent ? /* @__PURE__ */ new Date() : null }
        }
      });
      await activity(tx, req, before.id, "update");
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.lead.update", entityType: "growth_lead", entityId: before.id, before, after: updated });
      return updated;
    });
    res.json(row);
  })
);
growthRouter.post(
  "/leads/:id/status",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({
      status: import_zod.z.enum(import_leads.LEAD_STATUSES),
      note: (0, import_http.nullableStr)(1e3),
      lostReason: (0, import_http.nullableStr)(300),
      nextFollowUpAt: import_http.optionalDate
    }), req.body);
    const before = await visibleLead(req, req.params.id);
    if (before.mergedIntoId) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0627\u0644\u0633\u062C\u0644 \u0645\u062F\u0645\u0648\u062C \u0628\u0633\u062C\u0644 \u0622\u062E\u0631");
    if (body.status === "NOT_INTERESTED" && !body.lostReason) throw (0, import_errors.badRequest)("\u0627\u0630\u0643\u0631 \u0633\u0628\u0628 \u0639\u062F\u0645 \u0627\u0644\u0627\u0647\u062A\u0645\u0627\u0645 (\u064A\u0641\u064A\u062F \u062A\u062D\u0644\u064A\u0644 \u0623\u0633\u0628\u0627\u0628 \u0641\u0642\u062F\u0627\u0646 \u0627\u0644\u0639\u0645\u0644\u0627\u0621)", { fields: { lostReason: "\u0645\u0637\u0644\u0648\u0628" } });
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const updated = await tx.growthLead.update({
        where: { id: before.id },
        data: {
          ...(0, import_leads.statusSideEffects)(before, body.status),
          ...body.lostReason !== void 0 && { lostReason: body.lostReason },
          ...body.status === "FOLLOW_UP" && body.nextFollowUpAt && { nextFollowUpAt: body.nextFollowUpAt }
        }
      });
      await activity(tx, req, before.id, "status", body.note ?? body.lostReason ?? null, { from: before.status, to: body.status });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.lead.status", entityType: "growth_lead", entityId: before.id, summary: `${before.status} \u2190 ${body.status}`, before: { status: before.status }, after: { status: body.status } });
      if (body.status === "HUMAN_SUPPORT") {
        await (0, import_notify.notifyPermission)("growth.leads.manage", { type: "SYSTEM", title: `\u0639\u0645\u064A\u0644 \u064A\u062D\u062A\u0627\u062C \u0645\u0648\u0638\u0641\u0627\u064B: ${before.fullName ?? before.phone ?? ""}`, body: body.note ?? void 0, link: `/growth/leads/${before.id}`, dedupeKey: `growth-human:${before.id}:${Date.now()}` }, tx);
      }
      return updated;
    });
    res.json(row);
  })
);
growthRouter.post(
  "/leads/:id/notes",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { body, channel } = (0, import_validate.parse)(import_zod.z.object({ body: import_zod.z.string().trim().min(1).max(2e3), channel: import_zod.z.enum(CHANNELS).nullable().optional() }), req.body);
    const lead = await visibleLead(req, req.params.id);
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.growthLeadActivity.create({ data: { leadId: lead.id, type: channel ? "contact" : "note", channel: channel ?? null, body, actor: req.ctx.userName, userId: req.ctx.userId } });
      if (channel) await tx.growthLead.update({ where: { id: lead.id }, data: { lastContactAt: /* @__PURE__ */ new Date() } });
    });
    res.status(201).json({ ok: true });
  })
);
growthRouter.post(
  "/leads/:id/assign",
  (0, import_auth.requirePerm)("growth.leads.assign"),
  (0, import_http.ah)(async (req, res) => {
    const { userId } = (0, import_validate.parse)(import_zod.z.object({ userId: import_zod.z.string().uuid().nullable() }), req.body);
    const lead = await visibleLead(req, req.params.id);
    if (userId) {
      const allowed = await (0, import_notify.usersWithPermission)("growth.leads.manage");
      if (!allowed.includes(userId)) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0644\u0627 \u064A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0627\u0644\u0645\u062D\u062A\u0645\u0644\u064A\u0646");
    }
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.growthLead.update({ where: { id: lead.id }, data: { assignedToId: userId } });
      const u = userId ? await tx.user.findUnique({ where: { id: userId }, select: { fullName: true } }) : null;
      await activity(tx, req, lead.id, "assign", u?.fullName ?? null);
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.lead.assign", entityType: "growth_lead", entityId: lead.id, summary: u ? `\u0625\u0633\u0646\u0627\u062F \u0625\u0644\u0649 ${u.fullName}` : "\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0625\u0633\u0646\u0627\u062F" });
      if (userId && userId !== req.ctx.userId) {
        await tx.notification.create({ data: { userId, type: "SYSTEM", title: `\u0623\u064F\u0633\u0646\u062F \u0625\u0644\u064A\u0643 \u0639\u0645\u064A\u0644 \u0645\u062D\u062A\u0645\u0644: ${lead.fullName ?? lead.phone ?? ""}`, link: `/growth/leads/${lead.id}` } });
      }
    });
    res.json({ ok: true });
  })
);
growthRouter.post(
  "/leads/:id/link-patient",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { patientId } = (0, import_validate.parse)(import_zod.z.object({ patientId: import_zod.z.string().uuid().nullable() }), req.body);
    const lead = await visibleLead(req, req.params.id);
    const p = patientId ? await import_prisma.prisma.patient.findFirst({ where: { id: patientId, deletedAt: null }, select: { id: true, fullName: true, fileNumber: true } }) : null;
    if (patientId && !p) throw (0, import_errors.notFound)("\u0645\u0644\u0641 \u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.growthLead.update({ where: { id: lead.id }, data: { patientId: p?.id ?? null, ...p && !lead.fullName && { fullName: p.fullName } } });
      await activity(tx, req, lead.id, "link_patient", p ? `${p.fullName} (${p.fileNumber})` : null);
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.lead.link_patient", entityType: "growth_lead", entityId: lead.id, summary: p ? `\u0631\u0628\u0637 \u0628\u0645\u0644\u0641 ${p.fileNumber}` : "\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0631\u0628\u0637 \u0628\u0645\u0644\u0641 \u0627\u0644\u0645\u0631\u064A\u0636" });
    });
    res.json({ ok: true });
  })
);
growthRouter.post(
  "/leads/:id/merge",
  (0, import_auth.requirePerm)("growth.leads.assign"),
  (0, import_http.ah)(async (req, res) => {
    const { intoId } = (0, import_validate.parse)(import_zod.z.object({ intoId: import_zod.z.string().uuid() }), req.body);
    const from = await visibleLead(req, req.params.id);
    const into = await visibleLead(req, intoId);
    if (from.id === into.id) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062F\u0645\u062C \u0627\u0644\u0633\u062C\u0644 \u0628\u0646\u0641\u0633\u0647");
    if (from.mergedIntoId || into.mergedIntoId) throw (0, import_errors.badRequest)("\u0623\u062D\u062F \u0627\u0644\u0633\u062C\u0644\u064A\u0646 \u0645\u062F\u0645\u0648\u062C \u0645\u0633\u0628\u0642\u0627\u064B");
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.growthLeadIdentity.updateMany({ where: { leadId: from.id }, data: { leadId: into.id } });
      await tx.growthLeadActivity.updateMany({ where: { leadId: from.id }, data: { leadId: into.id } });
      await tx.growthQuestion.updateMany({ where: { leadId: from.id }, data: { leadId: into.id } });
      await tx.growthLead.update({
        where: { id: into.id },
        data: {
          fullName: into.fullName ?? from.fullName,
          phone: into.phone ?? from.phone,
          growthServiceId: into.growthServiceId ?? from.growthServiceId,
          patientId: into.patientId ?? from.patientId,
          appointmentId: into.appointmentId ?? from.appointmentId,
          assignedToId: into.assignedToId ?? from.assignedToId,
          interest: Math.max(into.interest ?? 0, from.interest ?? 0) || null,
          firstContactAt: from.firstContactAt < into.firstContactAt ? from.firstContactAt : into.firstContactAt,
          lastContactAt: from.lastContactAt > into.lastContactAt ? from.lastContactAt : into.lastContactAt,
          doNotContact: into.doNotContact || from.doNotContact,
          doNotContactAt: into.doNotContactAt ?? from.doNotContactAt,
          notes: [into.notes, from.notes].filter(Boolean).join("\n") || null
        }
      });
      await tx.growthLead.update({ where: { id: from.id }, data: { mergedIntoId: into.id, phone: null } });
      await activity(tx, req, into.id, "merge", from.fullName ?? from.phone ?? null, { mergedId: from.id });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.lead.merge", entityType: "growth_lead", entityId: into.id, summary: `\u062F\u0645\u062C \u0633\u062C\u0644 ${from.id} \u0641\u064A ${into.id}`, before: from });
    });
    res.json({ ok: true, id: into.id });
  })
);
growthRouter.post(
  "/leads/:id/do-not-contact",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { value, note } = (0, import_validate.parse)(import_zod.z.object({ value: import_zod.z.boolean(), note: (0, import_http.nullableStr)(300) }), req.body);
    const lead = await visibleLead(req, req.params.id);
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.growthLead.update({
        where: { id: lead.id },
        data: value ? { doNotContact: true, doNotContactAt: /* @__PURE__ */ new Date(), nextFollowUpAt: null, marketingConsent: false, consentAt: null } : { doNotContact: false, doNotContactAt: null }
      });
      await activity(tx, req, lead.id, value ? "do_not_contact" : "contact_allowed", note);
      await (0, import_audit.audit)(tx, req.ctx, { action: value ? "growth.lead.do_not_contact" : "growth.lead.contact_allowed", entityType: "growth_lead", entityId: lead.id, summary: note ?? void 0 });
    });
    res.json({ ok: true });
  })
);
growthRouter.get(
  "/staff",
  (0, import_auth.requirePerm)("growth.leads.view"),
  (0, import_http.ah)(async (_req, res) => {
    const ids = await (0, import_notify.usersWithPermission)("growth.leads.manage");
    res.json(await import_prisma.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } }));
  })
);
const serviceBody = import_zod.z.object({
  name: import_zod.z.string().trim().min(2).max(80),
  description: (0, import_http.nullableStr)(2e3),
  audience: (0, import_http.nullableStr)(1e3),
  valueProposition: (0, import_http.nullableStr)(1e3),
  approach: (0, import_http.nullableStr)(2e3),
  isActive: import_zod.z.boolean().optional(),
  sortOrder: import_zod.z.coerce.number().int().min(0).max(999).optional(),
  items: import_zod.z.array(import_zod.z.object({ serviceId: import_zod.z.string().uuid(), publishPrice: import_zod.z.boolean().default(false), note: (0, import_http.nullableStr)(300) })).max(60).optional()
});
growthRouter.get(
  "/services",
  (0, import_http.ah)(async (_req, res) => {
    const rows = await import_prisma.prisma.growthService.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { items: { include: { service: { select: { id: true, code: true, name: true, price: true, isActive: true, deletedAt: true } } } }, _count: { select: { knowledge: { where: { status: "APPROVED" } }, leads: { where: { mergedIntoId: null } } } } }
    });
    res.json(rows.map((r) => ({ ...r, items: r.items.map((i) => ({ ...i, service: { ...i.service, price: (0, import_money.num)(i.service.price) } })) })));
  })
);
growthRouter.get(
  "/catalog",
  (0, import_auth.requirePerm)("growth.knowledge.approve"),
  (0, import_http.ah)(async (req, res) => {
    const { q } = (0, import_validate.parse)(import_zod.z.object({ q: import_zod.z.string().trim().max(60).optional() }), req.query);
    const rows = await import_prisma.prisma.service.findMany({
      where: { deletedAt: null, isActive: true, ...q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }] } },
      select: { id: true, code: true, name: true, price: true, category: true },
      orderBy: { name: "asc" },
      take: 50
    });
    res.json(rows.map((r) => ({ ...r, price: (0, import_money.num)(r.price) })));
  })
);
async function saveService(req, id) {
  const data = (0, import_validate.parse)(id ? serviceBody.partial() : serviceBody, req.body);
  return import_prisma.prisma.$transaction(async (tx) => {
    const before = id ? await tx.growthService.findUnique({ where: { id }, include: { items: true } }) : null;
    if (id && !before) throw (0, import_errors.notFound)();
    const { items, ...fields } = data;
    const dup = fields.name ? await tx.growthService.findFirst({ where: { name: fields.name, ...id && { id: { not: id } } } }) : null;
    if (dup) throw (0, import_errors.conflict)("\u064A\u0648\u062C\u062F \u062E\u062F\u0645\u0629 \u0628\u0646\u0641\u0633 \u0627\u0644\u0627\u0633\u0645", { fields: { name: "\u0645\u0643\u0631\u0631" } });
    const row = id ? await tx.growthService.update({ where: { id }, data: fields }) : await tx.growthService.create({ data: fields });
    if (items) {
      const found = await tx.service.count({ where: { id: { in: items.map((i) => i.serviceId) }, deletedAt: null } });
      if (found !== new Set(items.map((i) => i.serviceId)).size) throw (0, import_errors.badRequest)("\u0623\u062D\u062F \u0627\u0644\u0628\u0646\u0648\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0643\u062A\u0627\u0644\u0648\u062C \u0627\u0644\u062E\u062F\u0645\u0627\u062A");
      await tx.growthServiceItem.deleteMany({ where: { growthServiceId: row.id } });
      if (items.length) await tx.growthServiceItem.createMany({ data: items.map((i) => ({ ...i, growthServiceId: row.id })), skipDuplicates: true });
    }
    const after = await tx.growthService.findUnique({ where: { id: row.id }, include: { items: true } });
    await (0, import_audit.audit)(tx, req.ctx, { action: id ? "growth.service.update" : "growth.service.create", entityType: "growth_service", entityId: row.id, summary: row.name, before, after });
    return after;
  });
}
growthRouter.post("/services", (0, import_auth.requirePerm)("growth.knowledge.approve"), (0, import_http.ah)(async (req, res) => {
  res.status(201).json(await saveService(req, null));
}));
growthRouter.put("/services/:id", (0, import_auth.requirePerm)("growth.knowledge.approve"), (0, import_http.ah)(async (req, res) => {
  res.json(await saveService(req, req.params.id));
}));
const knowledgeBody = import_zod.z.object({
  category: import_zod.z.nativeEnum(import_client.GrowthKnowledgeCategory),
  title: import_zod.z.string().trim().min(2).max(160),
  question: (0, import_http.nullableStr)(500),
  content: import_zod.z.string().trim().min(2).max(5e3),
  growthServiceId: import_zod.z.string().uuid().nullable().optional()
});
growthRouter.get(
  "/knowledge",
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({
      q: import_zod.z.string().trim().max(100).optional(),
      category: import_zod.z.nativeEnum(import_client.GrowthKnowledgeCategory).optional(),
      status: import_zod.z.enum(["DRAFT", "APPROVED", "ARCHIVED"]).optional(),
      growthServiceId: import_zod.z.string().uuid().optional()
    }), req.query);
    const rows = await import_prisma.prisma.growthKnowledge.findMany({
      where: {
        ...q.status ? { status: q.status } : { status: { not: "ARCHIVED" } },
        ...q.category && { category: q.category },
        ...q.growthServiceId && { growthServiceId: q.growthServiceId },
        ...q.q && { OR: [{ title: { contains: q.q, mode: "insensitive" } }, { content: { contains: q.q, mode: "insensitive" } }, { question: { contains: q.q, mode: "insensitive" } }] }
      },
      orderBy: [{ category: "asc" }, { updatedAt: "desc" }],
      include: { growthService: { select: { id: true, name: true } } },
      take: 500
    });
    const ids = [...new Set(rows.flatMap((r) => [r.updatedById, r.approvedById]).filter(Boolean))];
    const users = Object.fromEntries((await import_prisma.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    res.json(rows.map((r) => ({ ...r, updatedByName: r.updatedById ? users[r.updatedById] ?? null : null, approvedByName: r.approvedById ? users[r.approvedById] ?? null : null })));
  })
);
async function createKnowledge(tx, req, data, approve) {
  const canApprove = req.ctx.perms.has("growth.knowledge.approve");
  const ok = approve && canApprove;
  const row = await tx.growthKnowledge.create({
    data: {
      ...data,
      status: ok ? "APPROVED" : "DRAFT",
      createdById: req.ctx.userId,
      updatedById: req.ctx.userId,
      ...ok && { approvedById: req.ctx.userId, approvedAt: /* @__PURE__ */ new Date() }
    }
  });
  await (0, import_audit.audit)(tx, req.ctx, { action: "growth.knowledge.create", entityType: "growth_knowledge", entityId: row.id, summary: `${row.title}${ok ? " (\u0645\u0639\u062A\u0645\u062F)" : " (\u0645\u0633\u0648\u062F\u0629)"}`, after: row });
  return row;
}
growthRouter.post(
  "/knowledge",
  (0, import_auth.requirePerm)("growth.knowledge.edit"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(knowledgeBody.extend({ approve: import_zod.z.boolean().default(true) }), req.body);
    const { approve, ...fields } = data;
    res.status(201).json(await import_prisma.prisma.$transaction((tx) => createKnowledge(tx, req, fields, approve)));
  })
);
growthRouter.put(
  "/knowledge/:id",
  (0, import_auth.requirePerm)("growth.knowledge.edit"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(knowledgeBody.partial().extend({ approve: import_zod.z.boolean().default(true) }), req.body);
    const { approve, ...fields } = data;
    const ok = approve && req.ctx.perms.has("growth.knowledge.approve");
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.growthKnowledge.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      if (before.status === "APPROVED" && !req.ctx.perms.has("growth.knowledge.approve")) throw (0, import_errors.forbidden)("\u062A\u0639\u062F\u064A\u0644 \u0645\u0639\u0644\u0648\u0645\u0629 \u0645\u0639\u062A\u0645\u062F\u0629 \u064A\u062D\u062A\u0627\u062C \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F");
      const updated = await tx.growthKnowledge.update({
        where: { id: before.id },
        data: {
          ...fields,
          version: { increment: 1 },
          updatedById: req.ctx.userId,
          status: ok ? "APPROVED" : "DRAFT",
          ...ok ? { approvedById: req.ctx.userId, approvedAt: /* @__PURE__ */ new Date() } : { approvedById: null, approvedAt: null }
        }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.knowledge.update", entityType: "growth_knowledge", entityId: before.id, summary: before.title, before, after: updated });
      return updated;
    });
    res.json(row);
  })
);
growthRouter.post(
  "/knowledge/:id/approve",
  (0, import_auth.requirePerm)("growth.knowledge.approve"),
  (0, import_http.ah)(async (req, res) => {
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.growthKnowledge.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      const updated = await tx.growthKnowledge.update({ where: { id: before.id }, data: { status: "APPROVED", approvedById: req.ctx.userId, approvedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.knowledge.approve", entityType: "growth_knowledge", entityId: before.id, summary: before.title });
      return updated;
    });
    res.json(row);
  })
);
growthRouter.post(
  "/knowledge/:id/archive",
  (0, import_auth.requirePerm)("growth.knowledge.approve"),
  (0, import_http.ah)(async (req, res) => {
    const { archived } = (0, import_validate.parse)(import_zod.z.object({ archived: import_zod.z.boolean().default(true) }), req.body);
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.growthKnowledge.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      const updated = await tx.growthKnowledge.update({ where: { id: before.id }, data: { status: archived ? "ARCHIVED" : "DRAFT", ...!archived && { approvedById: null, approvedAt: null } } });
      await (0, import_audit.audit)(tx, req.ctx, { action: archived ? "growth.knowledge.archive" : "growth.knowledge.restore", entityType: "growth_knowledge", entityId: before.id, summary: before.title });
      return updated;
    });
    res.json(row);
  })
);
growthRouter.get(
  "/knowledge/agent-view",
  (0, import_auth.requireAnyPerm)("growth.knowledge.approve", "growth.agents.manage"),
  (0, import_http.ah)(async (_req, res) => {
    res.json(await (0, import_knowledge.agentKnowledge)());
  })
);
growthRouter.get(
  "/questions",
  (0, import_auth.requireAnyPerm)("growth.knowledge.edit", "growth.knowledge.approve"),
  (0, import_http.ah)(async (req, res) => {
    const { status } = (0, import_validate.parse)(import_zod.z.object({ status: import_zod.z.enum(["OPEN", "ANSWERED", "DISMISSED"]).default("OPEN") }), req.query);
    res.json(await import_prisma.prisma.growthQuestion.findMany({
      where: { status },
      orderBy: [{ askedCount: "desc" }, { createdAt: "desc" }],
      take: 300,
      include: { lead: { select: { id: true, fullName: true, phone: true } }, growthService: { select: { id: true, name: true } }, knowledge: { select: { id: true, title: true, status: true } } }
    }));
  })
);
growthRouter.post(
  "/questions",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(import_zod.z.object({ question: import_zod.z.string().trim().min(3).max(1e3), context: (0, import_http.nullableStr)(1e3), channel: import_zod.z.enum(CHANNELS).nullable().optional(), leadId: import_zod.z.string().uuid().nullable().optional(), growthServiceId: import_zod.z.string().uuid().nullable().optional() }), req.body);
    if (data.leadId) await visibleLead(req, data.leadId);
    const row = await import_prisma.prisma.$transaction((tx) => (0, import_questions.askQuestion)(tx, { ...data, channel: data.channel ?? null }));
    res.status(201).json(row);
  })
);
growthRouter.post(
  "/questions/:id/answer",
  (0, import_auth.requirePerm)("growth.knowledge.edit"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(knowledgeBody.partial({ title: true, category: true }).extend({ approve: import_zod.z.boolean().default(true) }), req.body);
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const q = await tx.growthQuestion.findUnique({ where: { id: req.params.id } });
      if (!q) throw (0, import_errors.notFound)();
      if (q.status !== "OPEN") throw (0, import_errors.badRequest)("\u062A\u0645\u062A \u0645\u0639\u0627\u0644\u062C\u0629 \u0647\u0630\u0627 \u0627\u0644\u0633\u0624\u0627\u0644 \u0645\u0633\u0628\u0642\u0627\u064B");
      const k = await createKnowledge(tx, req, {
        category: data.category ?? "FAQ",
        title: data.title ?? q.question.slice(0, 160),
        question: data.question ?? q.question,
        content: data.content,
        growthServiceId: data.growthServiceId ?? q.growthServiceId
      }, data.approve);
      return tx.growthQuestion.update({ where: { id: q.id }, data: { status: "ANSWERED", knowledgeId: k.id, resolvedById: req.ctx.userId, resolvedAt: /* @__PURE__ */ new Date() } });
    });
    res.json(row);
  })
);
growthRouter.post(
  "/questions/:id/dismiss",
  (0, import_auth.requirePerm)("growth.knowledge.approve"),
  (0, import_http.ah)(async (req, res) => {
    const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: (0, import_http.nullableStr)(300) }), req.body);
    await import_prisma.prisma.$transaction(async (tx) => {
      const q = await tx.growthQuestion.findUnique({ where: { id: req.params.id } });
      if (!q) throw (0, import_errors.notFound)();
      await tx.growthQuestion.update({ where: { id: q.id }, data: { status: "DISMISSED", resolvedById: req.ctx.userId, resolvedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.question.dismiss", entityType: "growth_question", entityId: q.id, summary: `${q.question.slice(0, 120)}${reason ? ` \u2014 ${reason}` : ""}` });
    });
    res.json({ ok: true });
  })
);
growthRouter.get(
  "/config",
  (0, import_auth.requireAnyPerm)("growth.agents.manage", "growth.reports.view"),
  (0, import_http.ah)(async (_req, res) => {
    res.json(await (0, import_config.loadGrowthConfig)());
  })
);
growthRouter.put(
  "/config",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (req, res) => {
    const before = await (0, import_config.loadGrowthConfig)();
    const merged = import_config.growthConfigSchema.parse(deepMerge(before, req.body ?? {}));
    if (merged.followUp.maxAttempts > merged.followUp.delaysHours.length) throw (0, import_errors.badRequest)("\u0639\u062F\u062F \u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0639\u062F\u062F \u0627\u0644\u062A\u0648\u0642\u064A\u062A\u0627\u062A \u0627\u0644\u0645\u062D\u062F\u062F\u0629", { fields: { "followUp.maxAttempts": "\u063A\u064A\u0631 \u0645\u062A\u0637\u0627\u0628\u0642" } });
    await import_prisma.prisma.$transaction(async (tx) => {
      await (0, import_config.saveGrowthConfig)(tx, merged, req.ctx.userId);
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.config.update", entityType: "setting", entityId: "growth", before, after: merged });
    });
    res.json(merged);
  })
);
function deepMerge(a, b) {
  if (Array.isArray(b) || b === null || typeof b !== "object") return b === void 0 ? a : b;
  const out = { ...a && typeof a === "object" && !Array.isArray(a) ? a : {} };
  for (const [k, v] of Object.entries(b)) out[k] = deepMerge(out[k], v);
  return out;
}
growthRouter.use(import_routes_agents.growthAgentsRouter);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  growthRouter
});
