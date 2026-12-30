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
  whatsappRouter: () => whatsappRouter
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
var import_dates = require("../../lib/dates");
var import_auth = require("../../middleware/auth");
var import_connections = require("../growth/connections");
var import_engine = require("../growth/engine");
var import_config = require("./config");
var import_template = require("./template");
var import_service = require("./service");
const whatsappRouter = (0, import_express.Router)();
function templatesView(cfg) {
  const example = { patient_name: "\u0623\u062D\u0645\u062F", clinic_name: "EmergencyPlus", birthday: "15/03/1990", last_visit: "10/12/2026", invoice_number: "INV-000123", review_link: cfg.reviewUrl };
  const t = (0, import_template.metaTemplate)(cfg.invoice.text);
  return [{
    key: "invoice",
    name: cfg.invoice.templateName,
    language: cfg.invoice.language,
    category: "UTILITY",
    metaBody: t.body,
    variables: t.variables,
    examples: t.variables.map((v) => example[v]),
    problems: t.problems,
    preview: (0, import_template.render)(cfg.invoice.text, example)
  }];
}
whatsappRouter.get("/settings", (0, import_auth.requirePerm)("whatsapp.settings"), (0, import_http.ah)(async (_req, res) => {
  const cfg = await (0, import_config.loadWaConfig)();
  res.json({ settings: cfg, templates: templatesView(cfg), variables: import_template.VARIABLES });
}));
whatsappRouter.put("/settings", (0, import_auth.requirePerm)("whatsapp.settings"), (0, import_http.ah)(async (req, res) => {
  const before = await (0, import_config.loadWaConfig)();
  const body = (0, import_validate.parse)(import_config.waConfigSchema.deepPartial(), req.body);
  const next = import_config.waConfigSchema.parse({ ...before, ...body, invoice: { ...before.invoice, ...body.invoice ?? {} } });
  const problems = (0, import_template.metaTemplate)(next.invoice.text).problems;
  if (problems.length) throw (0, import_errors.badRequest)(`\u0646\u0635 \u0631\u0633\u0627\u0644\u0629 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629: ${problems.join(" \u2014 ")}`);
  await import_prisma.prisma.$transaction(async (tx) => {
    await (0, import_config.saveWaConfig)(tx, next, req.ctx.userId);
    await (0, import_audit.audit)(tx, req.ctx, { action: "whatsapp.settings", entityType: "setting", entityId: "whatsapp", summary: "\u062A\u0639\u062F\u064A\u0644 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0648\u0627\u062A\u0633\u0627\u0628", before, after: next });
  });
  res.json({ settings: next, templates: templatesView(next), variables: import_template.VARIABLES });
}));
whatsappRouter.get("/status", (0, import_auth.requireAnyPerm)("whatsapp.settings", "whatsapp.view"), (0, import_http.ah)(async (_req, res) => {
  const [cfg, c, counts] = await Promise.all([
    (0, import_config.loadWaConfig)(),
    (0, import_connections.loadConnections)(),
    import_prisma.prisma.waMessage.groupBy({ by: ["status"], where: { createdAt: { gte: new Date(Date.now() - 30 * 864e5) } }, _count: true })
  ]);
  const keys = Boolean((0, import_connections.secret)(c, "waToken") && c.waPhoneNumberId);
  const engine = (0, import_engine.engineReady)(c) ? await (0, import_engine.engineStatus)() : { connected: false };
  res.json({
    enabled: cfg.enabled,
    engineConnected: engine.connected,
    keysEntered: keys,
    inWindow: (0, import_service.inSendWindow)(cfg),
    ready: cfg.enabled && engine.connected && keys,
    last30Days: Object.fromEntries(counts.map((x) => [x.status, x._count]))
  });
}));
whatsappRouter.post("/test", (0, import_auth.requirePerm)("whatsapp.settings"), (0, import_http.ah)(async (req, res) => {
  const { phone } = (0, import_validate.parse)(import_zod.z.object({ phone: import_zod.z.string().trim().min(7).max(20) }), req.body);
  const to = (0, import_template.waNumber)(phone);
  if (!to) throw (0, import_errors.badRequest)("\u0631\u0642\u0645 \u0627\u0644\u0645\u0648\u0628\u0627\u064A\u0644 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D (\u0645\u062B\u0627\u0644 0791234567)");
  const cfg = await (0, import_config.loadWaConfig)();
  const vars = await (0, import_service.varsFor)(import_prisma.prisma, { fullName: req.ctx.userName, dateOfBirth: null, lastVisitAt: /* @__PURE__ */ new Date() }, cfg, "TEST-000001");
  const { params } = (0, import_template.paramsFor)(cfg.invoice.text, vars);
  const m = await import_prisma.prisma.waMessage.create({
    data: {
      dedupeKey: `test:${Date.now()}:${req.ctx.userId}`,
      kind: "TEST",
      category: "SERVICE",
      phone: to,
      templateName: cfg.invoice.templateName,
      templateLanguage: cfg.invoice.language,
      params,
      body: (0, import_template.render)(cfg.invoice.text, vars),
      status: "SENDING",
      attempts: 1,
      createdById: req.ctx.userId
    }
  });
  const r = await (0, import_service.sendClaimed)({ ...m, attempts: 99 });
  await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "whatsapp.test", entityType: "wa_message", entityId: m.id, summary: `\u0631\u0633\u0627\u0644\u0629 \u0648\u0627\u062A\u0633\u0627\u0628 \u062A\u062C\u0631\u064A\u0628\u064A\u0629 \u0625\u0644\u0649 ${to}: ${r.status === "SENT" ? "\u0623\u064F\u0631\u0633\u0644\u062A" : `\u0641\u0634\u0644\u062A (${r.error})`}` });
  res.json(r);
}));
const listQuery = import_http.pageQuery.extend({
  status: import_zod.z.nativeEnum(import_client.WaMessageStatus).optional(),
  kind: import_zod.z.nativeEnum(import_client.WaMessageKind).optional(),
  from: import_zod.z.string().optional(),
  to: import_zod.z.string().optional(),
  patientId: import_zod.z.string().uuid().optional()
});
whatsappRouter.get("/messages", (0, import_auth.requirePerm)("whatsapp.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(listQuery, req.query);
  const range = q.from || q.to ? (0, import_dates.rangeFromQuery)(q.from, q.to) : null;
  const where = {
    ...q.status && { status: q.status },
    ...q.kind && { kind: q.kind },
    ...q.patientId && { patientId: q.patientId },
    ...range && { createdAt: { gte: range.from, lte: range.to } },
    ...q.q && { OR: [{ phone: { contains: q.q.replace(/^0/, "") } }, { patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { invoice: { invoiceNumber: { contains: q.q, mode: "insensitive" } } }] }
  };
  const [items, total] = await Promise.all([
    import_prisma.prisma.waMessage.findMany({
      where,
      orderBy: { createdAt: "desc" },
      ...(0, import_http.paginate)(q),
      include: { patient: { select: { id: true, fullName: true, fileNumber: true } }, invoice: { select: { id: true, invoiceNumber: true } } }
    }),
    import_prisma.prisma.waMessage.count({ where })
  ]);
  res.json((0, import_http.paged)(items, total, q));
}));
whatsappRouter.post("/messages/:id/retry", (0, import_auth.requirePerm)("whatsapp.send"), (0, import_http.ah)(async (req, res) => {
  const m = await import_prisma.prisma.waMessage.findUnique({ where: { id: req.params.id }, include: { patient: { select: { phone: true } } } });
  if (!m) throw (0, import_errors.notFound)();
  if (m.status !== "FAILED" && m.status !== "SKIPPED") throw (0, import_errors.badRequest)("\u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0625\u0631\u0633\u0627\u0644 \u0644\u0644\u0631\u0633\u0627\u0626\u0644 \u0627\u0644\u0641\u0627\u0634\u0644\u0629 \u0623\u0648 \u0627\u0644\u0645\u062A\u062E\u0637\u0627\u0629 \u0641\u0642\u0637");
  if (m.kind === "TEST") throw (0, import_errors.badRequest)("\u0623\u0631\u0633\u0644 \u0631\u0633\u0627\u0644\u0629 \u062A\u062C\u0631\u064A\u0628\u064A\u0629 \u062C\u062F\u064A\u062F\u0629 \u0645\u0646 \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A");
  const phone = m.patient ? (0, import_template.waNumber)(m.patient.phone) : m.phone;
  if (!phone) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u0631\u0642\u0645 \u0647\u0627\u062A\u0641 \u0635\u0627\u0644\u062D \u0644\u0648\u0627\u062A\u0633\u0627\u0628 \u0641\u064A \u0645\u0644\u0641 \u0627\u0644\u0645\u0631\u064A\u0636");
  const updated = await import_prisma.prisma.$transaction(async (tx) => {
    const u = await tx.waMessage.update({ where: { id: m.id }, data: { status: "PENDING", phone, attempts: 0, nextAttemptAt: /* @__PURE__ */ new Date(), error: null, failedAt: null } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "whatsapp.retry", entityType: "wa_message", entityId: m.id, summary: `\u0625\u0639\u0627\u062F\u0629 \u0625\u0631\u0633\u0627\u0644 \u0631\u0633\u0627\u0644\u0629 \u0648\u0627\u062A\u0633\u0627\u0628 \u0625\u0644\u0649 ${phone}` });
    return u;
  });
  res.json(updated);
}));
whatsappRouter.post("/messages/:id/cancel", (0, import_auth.requirePerm)("whatsapp.send"), (0, import_http.ah)(async (req, res) => {
  const r = await import_prisma.prisma.$transaction(async (tx) => {
    const u = await tx.waMessage.updateMany({ where: { id: req.params.id, status: "PENDING" }, data: { status: "CANCELLED", error: `\u0623\u0644\u063A\u0627\u0647\u0627 ${req.ctx.userName}` } });
    if (!u.count) throw (0, import_errors.badRequest)("\u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0644\u064A\u0633\u062A \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0625\u0631\u0633\u0627\u0644");
    await (0, import_audit.audit)(tx, req.ctx, { action: "whatsapp.cancel", entityType: "wa_message", entityId: req.params.id, summary: "\u0625\u0644\u063A\u0627\u0621 \u0631\u0633\u0627\u0644\u0629 \u0648\u0627\u062A\u0633\u0627\u0628 \u0642\u0628\u0644 \u0625\u0631\u0633\u0627\u0644\u0647\u0627" });
    return u;
  });
  res.json({ ok: r.count === 1 });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  whatsappRouter
});
