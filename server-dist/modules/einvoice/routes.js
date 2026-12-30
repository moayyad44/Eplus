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
  einvoiceRouter: () => einvoiceRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_auth = require("../../middleware/auth");
var import_settings = require("../../lib/settings");
var import_config = require("./config");
var import_service = require("./service");
const einvoiceRouter = (0, import_express.Router)();
einvoiceRouter.get(
  "/config",
  (0, import_auth.requirePerm)("einvoice.settings"),
  (0, import_http.ah)(async (_req, res) => {
    const v = (0, import_config.publicView)(await (0, import_config.loadStored)());
    const clinicTax = (await (0, import_settings.getSetting)("clinic")).taxNumber.replace(/\D/g, "");
    res.json({ ...v, taxNumber: v.taxNumber || clinicTax });
  })
);
const digits = (label, max) => import_zod.z.string().trim().regex(new RegExp(`^\\d{0,${max}}$`), `${label}: \u0623\u0631\u0642\u0627\u0645 \u0641\u0642\u0637`);
einvoiceRouter.put(
  "/config",
  (0, import_auth.requirePerm)("einvoice.settings"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({
      enabled: import_zod.z.boolean().optional(),
      taxNumber: digits("\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0636\u0631\u064A\u0628\u064A", 15).optional(),
      sellerName: import_zod.z.string().trim().max(200).optional(),
      incomeSourceSeq: digits("\u062A\u0633\u0644\u0633\u0644 \u0645\u0635\u062F\u0631 \u0627\u0644\u062F\u062E\u0644", 20).optional(),
      scheme: import_zod.z.enum(["INCOME", "SALES"]).optional(),
      zeroCategory: import_zod.z.enum(["Z", "O"]).optional(),
      timeoutSec: import_zod.z.coerce.number().int().min(5).max(120).optional(),
      /** Empty / omitted = keep the stored value. */
      clientId: import_zod.z.string().trim().max(200).optional(),
      secretKey: import_zod.z.string().trim().max(500).optional(),
      clearCredentials: import_zod.z.boolean().optional()
    }), req.body);
    const before = await (0, import_config.loadStored)();
    const next = { ...before };
    for (const k of ["enabled", "taxNumber", "sellerName", "incomeSourceSeq", "scheme", "zeroCategory", "timeoutSec"]) {
      if (body[k] !== void 0) next[k] = body[k];
    }
    let credsChanged = false;
    if (body.clearCredentials) {
      Object.assign(next, { clientIdEnc: null, secretKeyEnc: null, clientIdHint: "" });
      credsChanged = true;
    }
    if (body.clientId) {
      next.clientIdEnc = (0, import_config.sealValue)(body.clientId);
      next.clientIdHint = body.clientId.slice(-4);
      credsChanged = true;
    }
    if (body.secretKey) {
      next.secretKeyEnc = (0, import_config.sealValue)(body.secretKey);
      credsChanged = true;
    }
    if (credsChanged) next.credentialsUpdatedAt = (/* @__PURE__ */ new Date()).toISOString();
    if (next.enabled) {
      const m = (0, import_config.missing)(next);
      if (m.length) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u0631\u0628\u0637 \u0642\u0628\u0644 \u0625\u0643\u0645\u0627\u0644: ${m.join("\u060C ")}`);
    }
    const safe = (c) => ({
      enabled: c.enabled,
      taxNumber: c.taxNumber,
      sellerName: c.sellerName,
      incomeSourceSeq: c.incomeSourceSeq,
      scheme: c.scheme,
      zeroCategory: c.zeroCategory,
      timeoutSec: c.timeoutSec
    });
    await import_prisma.prisma.$transaction(async (tx) => {
      await (0, import_config.saveStored)(tx, next, req.ctx.userId);
      await (0, import_audit.audit)(tx, req.ctx, {
        action: "einvoice.settings",
        entityType: "setting",
        entityId: "jofotara",
        summary: `\u062A\u0639\u062F\u064A\u0644 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A\u0629${credsChanged ? body.clearCredentials ? " (\u062D\u0630\u0641 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0631\u0628\u0637)" : " (\u062A\u063A\u064A\u064A\u0631 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0631\u0628\u0637)" : ""}${before.enabled !== next.enabled ? next.enabled ? " \u2014 \u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u0631\u0628\u0637" : " \u2014 \u0625\u064A\u0642\u0627\u0641 \u0627\u0644\u0631\u0628\u0637" : ""}`,
        before: safe(before),
        after: { ...safe(next), credentialsChanged: credsChanged }
      });
    });
    if (next.enabled) (0, import_service.kick)();
    res.json((0, import_config.publicView)(next));
  })
);
einvoiceRouter.get(
  "/summary",
  (0, import_auth.requirePerm)("einvoice.view"),
  (0, import_http.ah)(async (req, res) => {
    const { from, to } = (0, import_dates.rangeFromQuery)(String(req.query.from ?? "") || void 0, String(req.query.to ?? "") || void 0);
    const cfg = await (0, import_config.loadStored)();
    const [byStatus, period, lastOk, oldestOpen] = await Promise.all([
      import_prisma.prisma.eInvoice.groupBy({ by: ["status"], _count: { _all: true } }),
      import_prisma.prisma.eInvoice.groupBy({ by: ["kind"], where: { status: "SUBMITTED", submittedAt: { gte: from, lte: to } }, _count: { _all: true }, _sum: { total: true } }),
      import_prisma.prisma.eInvoice.findFirst({ where: { status: "SUBMITTED" }, orderBy: { submittedAt: "desc" }, select: { submittedAt: true } }),
      import_prisma.prisma.eInvoice.findFirst({ where: { status: { in: ["PENDING", "UNKNOWN", "FAILED", "REJECTED", "SENDING"] } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } })
    ]);
    const counts = Object.fromEntries(import_service.DOC_STATUSES.map((s) => [s, byStatus.find((b) => b.status === s)?._count._all ?? 0]));
    const p = (k) => ({ count: period.find((x) => x.kind === k)?._count._all ?? 0, total: (0, import_money.num)(period.find((x) => x.kind === k)?._sum.total) });
    res.json({
      config: { enabled: cfg.enabled, missing: (0, import_config.missing)(cfg) },
      counts,
      period: { sales: p("SALE"), returns: p("RETURN") },
      lastSubmittedAt: lastOk?.submittedAt ?? null,
      oldestOpenAt: oldestOpen?.createdAt ?? null
    });
  })
);
einvoiceRouter.get(
  "/documents",
  (0, import_auth.requirePerm)("einvoice.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({
      status: import_zod.z.string().optional(),
      kind: import_zod.z.enum(["SALE", "RETURN"]).optional(),
      from: import_zod.z.string().optional(),
      to: import_zod.z.string().optional()
    }), req.query);
    const statuses = (q.status ?? "").split(",").filter((s) => import_service.DOC_STATUSES.includes(s));
    const where = {
      ...statuses.length && { status: { in: statuses } },
      ...q.kind && { kind: q.kind },
      ...(q.from || q.to) && { createdAt: { gte: (0, import_dates.rangeFromQuery)(q.from, q.to ?? q.from).from, lte: (0, import_dates.rangeFromQuery)(q.from ?? q.to, q.to).to } },
      ...q.q && { OR: [{ docNumber: { contains: q.q, mode: "insensitive" } }, { invoice: { invoiceNumber: { contains: q.q, mode: "insensitive" } } }] }
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.eInvoice.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...(0, import_http.paginate)(q),
        select: {
          id: true,
          kind: true,
          party: true,
          docNumber: true,
          icv: true,
          typeName: true,
          issueDate: true,
          total: true,
          status: true,
          attempts: true,
          lastAttemptAt: true,
          nextAttemptAt: true,
          submittedAt: true,
          lastError: true,
          createdAt: true,
          reason: true,
          invoice: { select: { id: true, invoiceNumber: true, status: true, payerType: true, insuranceCompany: { select: { nameAr: true } } } }
        }
      }),
      import_prisma.prisma.eInvoice.count({ where })
    ]);
    res.json((0, import_http.paged)(items.map((d) => ({ ...d, total: (0, import_money.num)(d.total) })), total, q));
  })
);
einvoiceRouter.get(
  "/documents/:id",
  (0, import_auth.requirePerm)("einvoice.view"),
  (0, import_http.ah)(async (req, res) => {
    const d = await import_prisma.prisma.eInvoice.findUnique({
      where: { id: req.params.id },
      include: { attemptsLog: { orderBy: { at: "desc" } }, invoice: { select: { id: true, invoiceNumber: true } }, original: { select: { id: true, docNumber: true } } }
    });
    if (!d) throw (0, import_errors.notFound)();
    const userIds = [...new Set(d.attemptsLog.map((a) => a.userId).filter(Boolean))];
    const users = await import_prisma.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
    const { signedInvoice, ...rest } = d;
    res.json({ ...rest, hasSignedInvoice: !!signedInvoice, total: (0, import_money.num)(d.total), userNames: Object.fromEntries(users.map((u) => [u.id, u.fullName])) });
  })
);
einvoiceRouter.get("/invoices/:invoiceId", (0, import_auth.requirePerm)("invoices.view"), (0, import_http.ah)(async (req, res) => res.json(await (0, import_service.invoiceDocs)(req.params.invoiceId))));
einvoiceRouter.post(
  "/documents/:id/send",
  (0, import_auth.requirePerm)("einvoice.send"),
  (0, import_http.ah)(async (req, res) => {
    const d = await import_prisma.prisma.eInvoice.findUnique({ where: { id: req.params.id } });
    if (!d) throw (0, import_errors.notFound)();
    if (!["PENDING", "FAILED", "REJECTED", "UNKNOWN"].includes(d.status)) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0627\u0644\u0645\u0633\u062A\u0646\u062F \u0644\u0627 \u064A\u062D\u062A\u0627\u062C \u0625\u0639\u0627\u062F\u0629 \u0625\u0631\u0633\u0627\u0644");
    await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "einvoice.resend", entityType: "invoice", entityId: d.invoiceId, summary: `\u0625\u0639\u0627\u062F\u0629 \u0625\u0631\u0633\u0627\u0644 ${d.docNumber} \u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A (\u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u0633\u0627\u0628\u0642\u0629: ${d.status})` });
    const after = await (0, import_service.sendDocument)(d.id, { userId: req.ctx.userId, manual: true });
    res.json({ id: after.id, status: after.status, lastError: after.lastError });
  })
);
einvoiceRouter.post(
  "/retry",
  (0, import_auth.requirePerm)("einvoice.send"),
  (0, import_http.ah)(async (req, res) => {
    const docs = await import_prisma.prisma.eInvoice.findMany({ where: { status: { in: ["PENDING", "UNKNOWN", "FAILED"] } }, orderBy: { createdAt: "asc" }, take: 100, select: { id: true } });
    await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "einvoice.resend", entityType: "setting", entityId: "jofotara", summary: `\u0625\u0639\u0627\u062F\u0629 \u0625\u0631\u0633\u0627\u0644 ${docs.length} \u0645\u0633\u062A\u0646\u062F \u0645\u062A\u0639\u062B\u0631 \u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A` });
    for (const d of docs) await (0, import_service.sendDocument)(d.id, { userId: req.ctx.userId, manual: true }).catch(() => void 0);
    const after = await import_prisma.prisma.eInvoice.groupBy({ by: ["status"], where: { id: { in: docs.map((d) => d.id) } }, _count: { _all: true } });
    res.json({ tried: docs.length, result: Object.fromEntries(after.map((a) => [a.status, a._count._all])) });
  })
);
einvoiceRouter.post(
  "/documents/:id/returns",
  (0, import_auth.requirePerm)("einvoice.return"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({
      reason: import_zod.z.string().trim().min(3, "\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0633\u0628\u0628 \u0627\u0644\u0625\u0631\u062C\u0627\u0639").max(300),
      lines: import_zod.z.array(import_zod.z.object({ lineId: import_zod.z.coerce.number().int().min(1), quantity: import_zod.z.coerce.number().min(0) })).min(1)
    }), req.body);
    const id = await import_prisma.prisma.$transaction((tx) => (0, import_service.createReturn)(tx, req.ctx, req.params.id, body.lines, body.reason));
    await (0, import_service.flushDocs)([id]);
    const d = await import_prisma.prisma.eInvoice.findUniqueOrThrow({ where: { id }, select: { id: true, docNumber: true, status: true, lastError: true } });
    res.status(201).json(d);
  })
);
einvoiceRouter.get(
  "/companies",
  (0, import_auth.requireAnyPerm)("einvoice.settings", "insurance.company.manage"),
  (0, import_http.ah)(async (_req, res) => res.json(await import_prisma.prisma.insuranceCompany.findMany({ orderBy: { nameAr: "asc" }, select: { id: true, nameAr: true, taxNumber: true, einvoiceMode: true, isActive: true } })))
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  einvoiceRouter
});
