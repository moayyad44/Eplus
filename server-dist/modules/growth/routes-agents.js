"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var routes_agents_exports = {};
__export(routes_agents_exports, {
  growthAgentsRouter: () => growthAgentsRouter
});
module.exports = __toCommonJS(routes_agents_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_dates = require("../../lib/dates");
var import_money = require("../../lib/money");
var import_auth = require("../../middleware/auth");
var import_connections = require("./connections");
var import_engine = require("./engine");
var import_sync = require("./sync");
var import_messaging = require("./messaging");
var import_availability = require("./availability");
var import_metrics = require("./metrics");
var import_cmo = require("./cmo");
var import_leads = require("./leads");
var import_settings = require("../../lib/settings");
const growthAgentsRouter = (0, import_express.Router)();
const engineErr = (e) => {
  if (e instanceof import_engine.EngineError) throw new import_errors.AppError(e.status === 409 ? 409 : e.status === 400 ? 400 : 502, e.code ?? "ENGINE", e.message);
  if (e instanceof import_cmo.CmoError) throw (0, import_errors.badRequest)(e.message);
  throw e;
};
const leadVisible = (req) => req.ctx.perms.has("growth.leads.view_all") ? {} : { OR: [{ assignedToId: req.ctx.userId }, { assignedToId: null }] };
const linkedVisible = (req) => req.ctx.perms.has("growth.leads.view_all") ? {} : { OR: [{ leadId: null }, { lead: leadVisible(req) }] };
const webhookUrls = (engineUrl) => {
  const b = engineUrl.replace(/\/+$/, "");
  return b ? { meta: `${b}/webhooks/meta`, voicePostCall: `${b}/voice/post-call`, voiceInitiation: `${b}/voice/initiation`, voiceTools: `${b}/voice/tools/` } : null;
};
growthAgentsRouter.get(
  "/connections",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (_req, res) => {
    const c = await (0, import_connections.loadConnections)();
    const [status, sync] = await Promise.all([(0, import_engine.engineStatus)(), (0, import_sync.loadSyncState)()]);
    res.json({ ...(0, import_connections.publicConnections)(c), webhooks: webhookUrls(c.engineUrl), engine: status, sync });
  })
);
growthAgentsRouter.put(
  "/connections",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (req, res) => {
    const id = import_zod.z.string().trim().max(120).regex(/^[\w.-]*$/, "\u0645\u0639\u0631\u0651\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
    const body = (0, import_validate.parse)(import_zod.z.object({
      engineUrl: import_zod.z.string().trim().max(300).optional(),
      metaAppId: id.optional(),
      waPhoneNumberId: id.optional(),
      pageId: id.optional(),
      igAccountId: id.optional(),
      graphVersion: import_zod.z.string().trim().regex(/^v\d{2}\.\d$/, "\u0645\u062B\u0644 v24.0").optional(),
      keys: import_zod.z.record(import_zod.z.enum(import_connections.SECRET_FIELDS), import_zod.z.string().trim().max(4e3).nullable()).optional()
    }), req.body);
    if (body.engineUrl && !(0, import_connections.validEngineUrl)(body.engineUrl)) throw (0, import_errors.badRequest)("\u0631\u0627\u0628\u0637 \u0627\u0644\u0645\u062D\u0631\u0651\u0643 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0628\u062F\u0623 \u0628\u0640 https://", { fields: { engineUrl: "\u0631\u0627\u0628\u0637 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D" } });
    if (body.keys?.syncSecret && body.keys.syncSecret.length < 32) throw (0, import_errors.badRequest)("\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0645\u0632\u0627\u0645\u0646\u0629 \u0642\u0635\u064A\u0631 (32 \u062D\u0631\u0641\u0627\u064B \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644)", { fields: { syncSecret: "\u0642\u0635\u064A\u0631" } });
    const c = await (0, import_connections.loadConnections)();
    const changed = [];
    for (const k of ["engineUrl", "metaAppId", "waPhoneNumberId", "pageId", "igAccountId", "graphVersion"]) {
      if (body[k] !== void 0 && body[k] !== c[k]) {
        c[k] = body[k];
        changed.push(k);
      }
    }
    for (const [k, v] of Object.entries(body.keys ?? {})) {
      (0, import_connections.setSecret)(c, k, v || null);
      changed.push(`${k}${v ? "" : " (\u062D\u0630\u0641)"}`);
    }
    if (!c.secrets.voiceToolSecret) (0, import_connections.setSecret)(c, "voiceToolSecret", (0, import_connections.randomKey)());
    c.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    c.pushedHash = null;
    await import_prisma.prisma.$transaction(async (tx) => {
      await (0, import_connections.saveConnections)(tx, c, req.ctx.userId);
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.connections.update", entityType: "setting", entityId: "growth.connections", summary: `\u062A\u062D\u062F\u064A\u062B \u0627\u062A\u0635\u0627\u0644\u0627\u062A \u0648\u0643\u0644\u0627\u0621 \u0627\u0644\u0646\u0645\u0648: ${changed.join("\u060C ") || "\u0628\u062F\u0648\u0646 \u062A\u063A\u064A\u064A\u0631"}` });
    });
    let sync = null;
    if ((0, import_engine.engineReady)(c)) sync = await (0, import_sync.runGrowthSync)({ forcePush: true }).catch((e) => ({ error: e.message }));
    const status = await (0, import_engine.engineStatus)();
    res.json({ ...(0, import_connections.publicConnections)(c), webhooks: webhookUrls(c.engineUrl), engine: status, sync, syncState: await (0, import_sync.loadSyncState)() });
  })
);
growthAgentsRouter.post(
  "/sync/run",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (_req, res) => {
    const r = await (0, import_sync.runGrowthSync)({ forcePush: true });
    res.json({ result: r, sync: await (0, import_sync.loadSyncState)(), engine: await (0, import_engine.engineStatus)() });
  })
);
growthAgentsRouter.post(
  "/connections/reveal-voice-key",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (req, res) => {
    const c = await (0, import_connections.loadConnections)();
    const key = (0, import_connections.secret)(c, "voiceToolSecret");
    if (!key) throw (0, import_errors.notFound)("\u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u0641\u062A\u0627\u062D");
    await import_prisma.prisma.$transaction((tx) => (0, import_audit.audit)(tx, req.ctx, { action: "growth.connections.reveal", entityType: "setting", entityId: "growth.connections", summary: "\u0639\u0631\u0636 \u0645\u0641\u062A\u0627\u062D \u0623\u062F\u0648\u0627\u062A \u0627\u0644\u0648\u0643\u064A\u0644 \u0627\u0644\u0635\u0648\u062A\u064A" }));
    res.json({ key });
  })
);
growthAgentsRouter.get(
  "/inbox",
  (0, import_auth.requirePerm)("growth.leads.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({
      filter: import_zod.z.enum(["all", "attention", "human", "unread"]).default("all"),
      channel: import_zod.z.enum(["WHATSAPP", "MESSENGER", "INSTAGRAM"]).optional(),
      q: import_zod.z.string().trim().max(100).optional()
    }), req.query);
    const where = {
      channel: q.channel ?? { in: ["WHATSAPP", "MESSENGER", "INSTAGRAM"] },
      ...q.filter === "attention" && { needsAttention: true },
      ...q.filter === "human" && { mode: "HUMAN" },
      ...q.filter === "unread" && { unread: { gt: 0 } },
      ...q.q && { OR: [{ displayName: { contains: q.q, mode: "insensitive" } }, { externalId: { contains: q.q } }, { lead: { fullName: { contains: q.q, mode: "insensitive" } } }, { lead: { phone: { contains: q.q } } }] },
      AND: [linkedVisible(req)]
    };
    const [items, counts] = await Promise.all([
      import_prisma.prisma.growthConversation.findMany({
        where,
        orderBy: [{ urgent: "desc" }, { needsAttention: "desc" }, { lastMessageAt: "desc" }],
        take: 200,
        include: { lead: { select: { id: true, fullName: true, phone: true, status: true, assignedTo: { select: { fullName: true } } } } }
      }),
      import_prisma.prisma.growthConversation.groupBy({ by: ["needsAttention"], where: { channel: { in: ["WHATSAPP", "MESSENGER", "INSTAGRAM"] } }, _count: true })
    ]);
    res.json({ items: items.map((c) => ({ ...c, windowOpen: (0, import_messaging.windowOpen)(c) })), attention: counts.find((c) => c.needsAttention)?._count ?? 0 });
  })
);
async function visibleConversation(req, id) {
  const c = await import_prisma.prisma.growthConversation.findFirst({ where: { id, ...linkedVisible(req) } });
  if (!c) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0623\u0648 \u0644\u064A\u0633\u062A \u0636\u0645\u0646 \u0635\u0644\u0627\u062D\u064A\u0627\u062A\u0643");
  return c;
}
growthAgentsRouter.get(
  "/inbox/:id",
  (0, import_auth.requirePerm)("growth.leads.view"),
  (0, import_http.ah)(async (req, res) => {
    const c = await visibleConversation(req, req.params.id);
    const [messages, lead] = await Promise.all([
      import_prisma.prisma.growthMessage.findMany({ where: { conversationId: c.id }, orderBy: { at: "desc" }, take: 300 }),
      c.leadId ? import_prisma.prisma.growthLead.findUnique({ where: { id: c.leadId }, include: { growthService: { select: { name: true } }, assignedTo: { select: { fullName: true } } } }) : null
    ]);
    if (c.unread) await import_prisma.prisma.growthConversation.update({ where: { id: c.id }, data: { unread: 0 } });
    const cfg = await (await import("./config")).loadGrowthConfig();
    res.json({ ...c, unread: 0, windowOpen: (0, import_messaging.windowOpen)(c), messages: messages.reverse(), lead, template: cfg.followUp.waTemplate });
  })
);
growthAgentsRouter.post(
  "/inbox/:id/reply",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ text: import_zod.z.string().trim().min(1, "\u0627\u0643\u062A\u0628 \u0627\u0644\u0631\u0633\u0627\u0644\u0629").max(3e3), template: import_zod.z.object({ name: import_zod.z.string().trim().min(1).max(120), language: import_zod.z.string().trim().min(2).max(10), params: import_zod.z.array(import_zod.z.string().max(200)).max(10).optional() }).optional() }).or(import_zod.z.object({ text: import_zod.z.literal("").optional(), template: import_zod.z.object({ name: import_zod.z.string().trim().min(1).max(120), language: import_zod.z.string().trim().min(2).max(10), params: import_zod.z.array(import_zod.z.string().max(200)).max(10).optional() }) })), req.body);
    const c = await visibleConversation(req, req.params.id);
    try {
      if (c.mode === "AGENT") await (0, import_engine.engineCall)(await (0, import_connections.loadConnections)(), "POST", "/sync/mode", { conversationId: c.engineId, mode: "HUMAN" });
      const m = await (0, import_messaging.sendInConversation)(c, { text: body.text || void 0, template: body.template, author: "STAFF", userId: req.ctx.userId, staffName: req.ctx.userName });
      await import_prisma.prisma.growthConversation.update({ where: { id: c.id }, data: { mode: "HUMAN", needsAttention: false, urgent: false } });
      if (c.leadId) {
        const lead = await (0, import_leads.resolveLead)(import_prisma.prisma, c.leadId);
        if (lead) await import_prisma.prisma.growthLeadActivity.create({ data: { leadId: lead.id, type: "staff_reply", channel: c.channel, body: (body.text || `[\u0642\u0627\u0644\u0628 ${body.template?.name}]`).slice(0, 500), actor: req.ctx.userName, userId: req.ctx.userId } });
      }
      res.status(201).json(m);
    } catch (e) {
      engineErr(e);
    }
  })
);
growthAgentsRouter.post(
  "/inbox/:id/mode",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { mode } = (0, import_validate.parse)(import_zod.z.object({ mode: import_zod.z.enum(["AGENT", "HUMAN"]) }), req.body);
    const c = await visibleConversation(req, req.params.id);
    try {
      await (0, import_engine.engineCall)(await (0, import_connections.loadConnections)(), "POST", "/sync/mode", { conversationId: c.engineId, mode });
    } catch (e) {
      engineErr(e);
    }
    const u = await import_prisma.prisma.$transaction(async (tx) => {
      const r = await tx.growthConversation.update({ where: { id: c.id }, data: { mode, needsAttention: false, urgent: false } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.conversation.mode", entityType: "growth_conversation", entityId: c.id, summary: mode === "HUMAN" ? "\u0627\u0633\u062A\u0644\u0627\u0645 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0645\u0646 \u0627\u0644\u0648\u0643\u064A\u0644" : "\u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0629 \u0644\u0644\u0648\u0643\u064A\u0644" });
      return r;
    });
    res.json(u);
  })
);
growthAgentsRouter.post(
  "/inbox/:id/resolve",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const c = await visibleConversation(req, req.params.id);
    res.json(await import_prisma.prisma.growthConversation.update({ where: { id: c.id }, data: { needsAttention: false, urgent: false } }));
  })
);
growthAgentsRouter.post(
  "/simulate",
  (0, import_auth.requireAnyPerm)("growth.agents.manage", "growth.knowledge.approve"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ text: import_zod.z.string().trim().max(2e3).default(""), reset: import_zod.z.boolean().default(false) }), req.body);
    try {
      res.json(await (0, import_engine.engineCall)(await (0, import_connections.loadConnections)(), "POST", "/sync/simulate", { sessionId: `user-${req.ctx.userId}`, text: body.text, reset: body.reset }, 9e4));
    } catch (e) {
      engineErr(e);
    }
  })
);
growthAgentsRouter.get(
  "/voice/setup",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (_req, res) => {
    try {
      res.json(await (0, import_engine.engineCall)(await (0, import_connections.loadConnections)(), "GET", "/sync/voice-setup"));
    } catch (e) {
      engineErr(e);
    }
  })
);
growthAgentsRouter.get(
  "/calls",
  (0, import_auth.requirePerm)("growth.leads.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }), req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    res.json(await import_prisma.prisma.growthCall.findMany({
      where: { startedAt: { gte: from, lte: to }, ...linkedVisible(req) },
      orderBy: { startedAt: "desc" },
      take: 300,
      include: { lead: { select: { id: true, fullName: true, phone: true, status: true } } }
    }));
  })
);
growthAgentsRouter.get(
  "/doctors",
  (0, import_auth.requirePerm)("growth.access"),
  (0, import_http.ah)(async (_req, res) => {
    res.json(await import_prisma.prisma.user.findMany({ where: { staffType: "DOCTOR", isActive: true, deletedAt: null }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } }));
  })
);
growthAgentsRouter.get(
  "/services/:id/availability",
  (0, import_auth.requirePerm)("growth.leads.view"),
  (0, import_http.ah)(async (req, res) => {
    const [rules, slots] = await Promise.all([
      import_prisma.prisma.growthAvailability.findMany({ where: { growthServiceId: req.params.id }, orderBy: [{ weekday: "asc" }, { startTime: "asc" }], include: { doctor: { select: { id: true, fullName: true } } } }),
      (0, import_availability.freeSlots)(import_prisma.prisma, { growthServiceId: req.params.id, perService: 60 })
    ]);
    res.json({ rules, slots: slots[0]?.slots ?? [] });
  })
);
const hhmm = import_zod.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "\u0627\u0644\u0648\u0642\u062A \u0628\u0635\u064A\u063A\u0629 24 \u0633\u0627\u0639\u0629 \u0645\u062B\u0644 16:30");
growthAgentsRouter.put(
  "/services/:id/availability",
  (0, import_auth.requirePerm)("growth.knowledge.approve"),
  (0, import_http.ah)(async (req, res) => {
    const rules = (0, import_validate.parse)(import_zod.z.array(import_zod.z.object({ doctorId: import_zod.z.string().uuid(), weekday: import_zod.z.number().int().min(0).max(6), startTime: hhmm, endTime: hhmm, slotMinutes: import_zod.z.number().int().min(10).max(240), isActive: import_zod.z.boolean().default(true) })).max(60), req.body);
    for (const r of rules) if (r.startTime >= r.endTime) throw (0, import_errors.badRequest)("\u0648\u0642\u062A \u0627\u0644\u0628\u062F\u0627\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0642\u0628\u0644 \u0627\u0644\u0646\u0647\u0627\u064A\u0629");
    const svc = await import_prisma.prisma.growthService.findUnique({ where: { id: req.params.id } });
    if (!svc) throw (0, import_errors.notFound)();
    const doctors = await import_prisma.prisma.user.count({ where: { id: { in: [...new Set(rules.map((r) => r.doctorId))] }, staffType: "DOCTOR", deletedAt: null } });
    if (doctors !== new Set(rules.map((r) => r.doctorId)).size) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0637\u0628\u064A\u0628\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B");
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.growthAvailability.deleteMany({ where: { growthServiceId: svc.id } });
      if (rules.length) await tx.growthAvailability.createMany({ data: rules.map((r) => ({ ...r, growthServiceId: svc.id })) });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.availability.update", entityType: "growth_service", entityId: svc.id, summary: `\u0623\u0648\u0642\u0627\u062A \u0627\u0644\u062D\u062C\u0632 \u0644\u062E\u062F\u0645\u0629 ${svc.name}: ${rules.length} \u0641\u062A\u0631\u0629`, after: rules });
    });
    const slots = await (0, import_availability.freeSlots)(import_prisma.prisma, { growthServiceId: svc.id, perService: 60 });
    res.json({ rules: await import_prisma.prisma.growthAvailability.findMany({ where: { growthServiceId: svc.id }, orderBy: [{ weekday: "asc" }, { startTime: "asc" }], include: { doctor: { select: { id: true, fullName: true } } } }), slots: slots[0]?.slots ?? [] });
  })
);
growthAgentsRouter.post(
  "/leads/:id/appointment",
  (0, import_auth.requirePerm)("growth.leads.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ appointmentId: import_zod.z.string().uuid(), notify: import_zod.z.boolean().default(false) }), req.body);
    const lead = await import_prisma.prisma.growthLead.findFirst({ where: { id: req.params.id, ...leadVisible(req) } });
    if (!lead || lead.mergedIntoId) throw (0, import_errors.notFound)("\u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0623\u0648 \u0644\u064A\u0633 \u0636\u0645\u0646 \u0635\u0644\u0627\u062D\u064A\u0627\u062A\u0643");
    const appt = await import_prisma.prisma.appointment.findUnique({ where: { id: body.appointmentId }, include: { doctor: { select: { fullName: true } }, patient: { select: { id: true, fullName: true } } } });
    if (!appt) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0648\u0639\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    if (!["SCHEDULED", "CONFIRMED"].includes(appt.status)) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0648\u0639\u062F \u0645\u0644\u063A\u0649 \u0623\u0648 \u0645\u0646\u062A\u0647\u064D");
    const when = appt.startAt.toLocaleString("ar-JO", { weekday: "long", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
    const updated = await import_prisma.prisma.$transaction(async (tx) => {
      const u = await tx.growthLead.update({ where: { id: lead.id }, data: { ...(0, import_leads.statusSideEffects)(lead, "APPOINTMENT_CONFIRMED"), patient: { connect: { id: appt.patientId } }, appointment: { connect: { id: appt.id } }, requestedAt: lead.requestedAt ?? appt.startAt } });
      await tx.growthLeadActivity.create({ data: { leadId: lead.id, type: "appointment", body: `\u062A\u0623\u0643\u064A\u062F \u0645\u0648\u0639\u062F ${when} \u0645\u0639 ${appt.doctor.fullName}`, actor: req.ctx.userName, userId: req.ctx.userId, meta: { appointmentId: appt.id } } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.lead.appointment", entityType: "growth_lead", entityId: lead.id, summary: `\u0631\u0628\u0637 \u0645\u0648\u0639\u062F ${appt.patient.fullName} (${when}) \u0628\u0627\u0644\u0639\u0645\u064A\u0644 \u0627\u0644\u0645\u062D\u062A\u0645\u0644` });
      return u;
    });
    let notified = null;
    if (body.notify) {
      const conv = await import_prisma.prisma.growthConversation.findFirst({ where: { leadId: lead.id, channel: { in: ["WHATSAPP", "MESSENGER", "INSTAGRAM"] } }, orderBy: { lastInboundAt: { sort: "desc", nulls: "last" } } });
      if (!conv) notified = { ok: false, error: "\u0644\u0627 \u062A\u0648\u062C\u062F \u0645\u062D\u0627\u062F\u062B\u0629 \u0644\u0644\u0639\u0645\u064A\u0644 \u0639\u0644\u0649 \u0648\u0627\u062A\u0633\u0627\u0628 \u0623\u0648 \u0645\u0627\u0633\u0646\u062C\u0631 \u0623\u0648 \u0625\u0646\u0633\u062A\u063A\u0631\u0627\u0645" };
      else if (!(0, import_messaging.windowOpen)(conv)) notified = { ok: false, error: "\u0645\u0631\u0651 \u0623\u0643\u062B\u0631 \u0645\u0646 24 \u0633\u0627\u0639\u0629 \u0639\u0644\u0649 \u0622\u062E\u0631 \u0631\u0633\u0627\u0644\u0629 \u0645\u0646 \u0627\u0644\u0639\u0645\u064A\u0644 \u2014 \u0623\u0628\u0644\u063A\u0647 \u0628\u0627\u0644\u0647\u0627\u062A\u0641" };
      else {
        const clinic = await (0, import_settings.getSetting)("clinic");
        const text = `\u062A\u0645 \u062A\u0623\u0643\u064A\u062F \u0645\u0648\u0639\u062F\u0643 \u2705
${when} \u0645\u0639 ${appt.doctor.fullName}${clinic.address ? `
\u0627\u0644\u0639\u0646\u0648\u0627\u0646: ${clinic.address}` : ""}
\u0625\u0630\u0627 \u0628\u062F\u0643 \u062A\u063A\u064A\u0651\u0631 \u0627\u0644\u0645\u0648\u0639\u062F \u0627\u062D\u0643\u064A\u0644\u0646\u0627.`;
        try {
          await (0, import_messaging.sendInConversation)(conv, { text, author: "STAFF", userId: req.ctx.userId, staffName: req.ctx.userName });
          notified = { ok: true };
        } catch (e) {
          notified = { ok: false, error: e.message };
        }
      }
    }
    res.json({ lead: updated, notified });
  })
);
growthAgentsRouter.get(
  "/usage",
  (0, import_auth.requireAnyPerm)("growth.reports.view", "growth.agents.manage"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }), req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    const rows = await import_prisma.prisma.growthUsage.findMany({ where: { day: { gte: (0, import_dates.dateOnly)(from), lte: (0, import_dates.dateOnly)(to) } }, orderBy: [{ day: "desc" }, { agent: "asc" }] });
    res.json(rows.map((r) => ({ ...r, costUsd: (0, import_money.num)(r.costUsd) })));
  })
);
growthAgentsRouter.get(
  "/ad-spend",
  (0, import_auth.requireAnyPerm)("growth.reports.view", "growth.agents.manage"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }), req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    res.json(await import_prisma.prisma.growthAdSpend.findMany({ where: { date: { gte: (0, import_dates.dateOnly)(from), lte: (0, import_dates.dateOnly)(to) } }, orderBy: { date: "desc" } }));
  })
);
growthAgentsRouter.post(
  "/ad-spend",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (req, res) => {
    const b = (0, import_validate.parse)(import_zod.z.object({
      date: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u0627\u0644\u062A\u0627\u0631\u064A\u062E"),
      channel: import_zod.z.enum(["PHONE", "WHATSAPP", "MESSENGER", "INSTAGRAM", "WALK_IN", "REFERRAL", "OTHER"]).nullable().optional(),
      platform: import_zod.z.string().trim().min(2, "\u0627\u0644\u0645\u0646\u0635\u0629").max(60),
      campaign: (0, import_http.nullableStr)(120),
      amount: import_zod.z.coerce.number().positive("\u0627\u0644\u0645\u0628\u0644\u063A").max(1e6),
      notes: (0, import_http.nullableStr)(500)
    }), req.body);
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const r = await tx.growthAdSpend.create({ data: { ...b, channel: b.channel ?? null, date: /* @__PURE__ */ new Date(`${b.date}T00:00:00Z`), createdById: req.ctx.userId } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.adspend.create", entityType: "growth_ad_spend", entityId: r.id, summary: `\u0625\u0646\u0641\u0627\u0642 \u0625\u0639\u0644\u0627\u0646\u064A ${b.amount} \u2014 ${b.platform}`, after: r });
      return r;
    });
    res.status(201).json(row);
  })
);
growthAgentsRouter.delete(
  "/ad-spend/:id",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (req, res) => {
    const r = await import_prisma.prisma.growthAdSpend.findUnique({ where: { id: req.params.id } });
    if (!r) throw (0, import_errors.notFound)();
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.growthAdSpend.delete({ where: { id: r.id } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "growth.adspend.delete", entityType: "growth_ad_spend", entityId: r.id, summary: `\u062D\u0630\u0641 \u0625\u0646\u0641\u0627\u0642 \u0625\u0639\u0644\u0627\u0646\u064A ${(0, import_money.num)(r.amount)} \u2014 ${r.platform}`, before: r });
    });
    res.json({ ok: true });
  })
);
growthAgentsRouter.get(
  "/metrics",
  (0, import_auth.requirePerm)("growth.reports.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }), req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    res.json(await (0, import_metrics.computeMetrics)(from, to));
  })
);
growthAgentsRouter.get(
  "/reports",
  (0, import_auth.requirePerm)("growth.reports.view"),
  (0, import_http.ah)(async (_req, res) => {
    res.json(await import_prisma.prisma.growthReport.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, kind: true, periodFrom: true, periodTo: true, status: true, summary: true, error: true, model: true, costUsd: true, createdAt: true, _count: { select: { proposals: true } } } }));
  })
);
growthAgentsRouter.get(
  "/reports/:id",
  (0, import_auth.requirePerm)("growth.reports.view"),
  (0, import_http.ah)(async (req, res) => {
    const r = await import_prisma.prisma.growthReport.findUnique({ where: { id: req.params.id }, include: { proposals: { orderBy: { createdAt: "asc" } } } });
    if (!r) throw (0, import_errors.notFound)();
    res.json(r);
  })
);
growthAgentsRouter.post(
  "/reports",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ from: import_zod.z.string(), to: import_zod.z.string() }), req.body);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    const r = await (0, import_cmo.generateReport)("MANUAL", from, to, req.ctx.userId);
    res.status(201).json(r);
  })
);
growthAgentsRouter.get(
  "/proposals",
  (0, import_auth.requirePerm)("growth.reports.view"),
  (0, import_http.ah)(async (req, res) => {
    const { status } = (0, import_validate.parse)(import_zod.z.object({ status: import_zod.z.enum(["PENDING", "APPROVED", "REJECTED"]).default("PENDING") }), req.query);
    res.json(await import_prisma.prisma.growthProposal.findMany({ where: { status }, orderBy: { createdAt: "desc" }, take: 200, include: { report: { select: { id: true, kind: true, periodFrom: true, periodTo: true } } } }));
  })
);
growthAgentsRouter.post(
  "/proposals/:id/:decision(approve|reject)",
  (0, import_auth.requirePerm)("growth.agents.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { note } = (0, import_validate.parse)(import_zod.z.object({ note: (0, import_http.nullableStr)(500) }), req.body ?? {});
    const approve = req.params.decision === "approve";
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const p = await tx.growthProposal.findUnique({ where: { id: req.params.id } });
      if (!p) throw (0, import_errors.notFound)();
      if (p.status !== "PENDING") throw (0, import_errors.badRequest)("\u062A\u0645 \u0627\u062A\u062E\u0627\u0630 \u0642\u0631\u0627\u0631 \u0628\u0647\u0630\u0627 \u0627\u0644\u0645\u0642\u062A\u0631\u062D \u0645\u0633\u0628\u0642\u0627\u064B");
      let knowledgeId = null;
      if (approve && ["KNOWLEDGE", "OBJECTION", "AGENT_INSTRUCTION"].includes(p.type) && p.content) {
        const k = await tx.growthKnowledge.create({
          data: { category: p.type === "OBJECTION" ? "OBJECTION" : p.type === "AGENT_INSTRUCTION" ? "OTHER" : "FAQ", title: p.title.slice(0, 160), content: p.content, status: "DRAFT", createdById: req.ctx.userId, updatedById: req.ctx.userId }
        });
        knowledgeId = k.id;
      }
      const u = await tx.growthProposal.update({ where: { id: p.id }, data: { status: approve ? "APPROVED" : "REJECTED", decidedById: req.ctx.userId, decidedAt: /* @__PURE__ */ new Date(), decisionNote: note ?? null, knowledgeId } });
      await (0, import_audit.audit)(tx, req.ctx, { action: approve ? "growth.proposal.approve" : "growth.proposal.reject", entityType: "growth_proposal", entityId: p.id, summary: `${approve ? "\u0645\u0648\u0627\u0641\u0642\u0629" : "\u0631\u0641\u0636"}: ${p.title}` });
      return u;
    });
    res.json(row);
  })
);
growthAgentsRouter.get(
  "/cmo/chat",
  (0, import_auth.requirePerm)("growth.reports.view"),
  (0, import_http.ah)(async (req, res) => {
    res.json(await import_prisma.prisma.growthCmoMessage.findMany({ where: { userId: req.ctx.userId }, orderBy: { createdAt: "asc" }, take: 100 }));
  })
);
growthAgentsRouter.post(
  "/cmo/chat",
  (0, import_auth.requirePerm)("growth.reports.view"),
  (0, import_http.ah)(async (req, res) => {
    const { message } = (0, import_validate.parse)(import_zod.z.object({ message: import_zod.z.string().trim().min(2, "\u0627\u0643\u062A\u0628 \u0633\u0624\u0627\u0644\u0643").max(2e3) }), req.body);
    try {
      res.status(201).json(await (0, import_cmo.chat)(req.ctx.userId, message));
    } catch (e) {
      engineErr(e);
    }
  })
);
growthAgentsRouter.delete(
  "/cmo/chat",
  (0, import_auth.requirePerm)("growth.reports.view"),
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.growthCmoMessage.deleteMany({ where: { userId: req.ctx.userId } });
    res.json({ ok: true });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  growthAgentsRouter
});
