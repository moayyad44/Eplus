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
  billingRouter: () => billingRouter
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
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_service = require("../einvoice/service");
var import_service2 = require("./service");
var import_link = require("../accounting/link");
var import_visa = require("../accounting/visa");
const billingRouter = (0, import_express.Router)();
const itemSchema = import_zod.z.object({
  serviceId: import_zod.z.string().uuid(),
  quantity: import_zod.z.coerce.number().positive("\u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631").max(1e4),
  unitPrice: import_zod.z.coerce.number().min(0).max(1e6).nullable().optional(),
  discount: import_zod.z.coerce.number().min(0).max(1e6).nullable().optional(),
  overrideApproval: import_zod.z.boolean().optional(),
  insuranceShare: import_zod.z.coerce.number().min(0).max(1e6).nullable().optional()
});
const invoiceBody = import_zod.z.object({
  patientId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0645\u0631\u064A\u0636"),
  visitId: import_zod.z.string().uuid().nullable().optional(),
  doctorId: import_zod.z.string().uuid().nullable().optional(),
  templateId: import_zod.z.string().uuid().nullable().optional(),
  payerType: import_zod.z.enum(["SELF_PAY", "INSURANCE"]).optional(),
  patientInsuranceId: import_zod.z.string().uuid().nullable().optional(),
  items: import_zod.z.array(itemSchema).max(100),
  invoiceDiscount: import_zod.z.coerce.number().min(0).default(0),
  notes: (0, import_http.nullableStr)(1e3),
  /** Invoice date (YYYY-MM-DD). Omitted or today = the moment of issue; earlier needs invoices.backdate. */
  invoiceDate: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D").nullable().optional(),
  issue: import_zod.z.boolean().default(true),
  payment: import_zod.z.object({ amount: import_zod.z.coerce.number().positive(), methodId: import_zod.z.string().uuid(), reference: (0, import_http.nullableStr)(100), notes: (0, import_http.nullableStr)(300) }).nullable().optional()
});
const paymentBody = import_zod.z.object({
  amount: import_zod.z.coerce.number().positive("\u0627\u0644\u0645\u0628\u0644\u063A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631").max(1e6),
  methodId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639"),
  reference: (0, import_http.nullableStr)(100),
  notes: (0, import_http.nullableStr)(300),
  paidAt: import_http.optionalDate
});
const detailInclude = {
  patient: { select: { id: true, fullName: true, fileNumber: true, phone: true, gender: true, dateOfBirth: true, address: true } },
  doctor: { select: { id: true, fullName: true, specialty: true } },
  visit: { select: { id: true, visitNumber: true, arrivedAt: true, status: true } },
  template: { select: { id: true, name: true } },
  items: { orderBy: { sortOrder: "asc" }, include: { authorization: { select: { id: true, requestNumber: true, approvalNumber: true } } } },
  insuranceCompany: { select: { id: true, nameAr: true, nameEn: true } },
  insuranceContract: { select: { id: true, name: true } },
  patientInsurance: { select: { id: true, memberId: true, cardNumber: true, policyNumber: true, priority: true, endDate: true, status: true } },
  claim: { select: { id: true, claimNumber: true, status: true, workflowStatus: true, submittedAmount: true, insuranceAmount: true, approvedAmount: true, rejectedAmount: true, paidAmount: true, transferredAmount: true, writtenOffAmount: true, outstandingAmount: true } },
  payments: { orderBy: { paidAt: "asc" }, include: { method: { select: { id: true, name: true, code: true } } } }
};
async function loadInvoice(id) {
  const inv = await import_prisma.prisma.invoice.findUnique({ where: { id }, include: detailInclude });
  if (!inv) throw (0, import_errors.notFound)("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  const userIds = [inv.createdById, inv.cancelledById, ...inv.payments.flatMap((p) => [p.receivedById, p.voidedById])].filter(Boolean);
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
  const c = inv.claim;
  const claimOpen = !c || c.status === "CANCELLED" || ["DRAFT", "READY"].includes(c.workflowStatus) && [c.approvedAmount, c.rejectedAmount, c.paidAmount, c.transferredAmount, c.writtenOffAmount, c.submittedAmount].every((v) => Number(v) === 0);
  const editableIssued = inv.payerType === "INSURANCE" && !["DRAFT", "CANCELLED"].includes(inv.status) && claimOpen && !await import_prisma.prisma.eInvoice.count({ where: { invoiceId: inv.id, status: { not: "VOID" } } });
  return { ...inv, editableIssued, overpaid: (0, import_service2.overpaidOf)(inv), patient: { ...inv.patient, age: (0, import_dates.ageFrom)(inv.patient.dateOfBirth) }, userNames: Object.fromEntries(users.map((u) => [u.id, u.fullName])) };
}
billingRouter.get(
  "/invoices",
  (0, import_auth.requirePerm)("invoices.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(
      import_http.pageQuery.extend({
        status: import_zod.z.nativeEnum(import_client.InvoiceStatus).optional(),
        patientId: import_zod.z.string().uuid().optional(),
        doctorId: import_zod.z.string().uuid().optional(),
        visitId: import_zod.z.string().uuid().optional(),
        from: import_zod.z.string().optional(),
        to: import_zod.z.string().optional(),
        payerType: import_zod.z.enum(["SELF_PAY", "INSURANCE"]).optional(),
        insuranceCompanyId: import_zod.z.string().uuid().optional(),
        noVisit: import_zod.z.enum(["1"]).optional()
      }),
      req.query
    );
    const where = {
      ...q.status && { status: q.status },
      ...q.patientId && { patientId: q.patientId },
      ...q.doctorId && { doctorId: q.doctorId },
      ...q.visitId && { visitId: q.visitId },
      ...q.noVisit && { visitId: null },
      ...q.payerType && { payerType: q.payerType },
      ...q.insuranceCompanyId && { insuranceCompanyId: q.insuranceCompanyId },
      // Period filter by invoice date (drafts without one by creation date).
      ...q.from && (({ from, to }) => ({ AND: [{ OR: [{ issuedAt: { gte: from, lte: to } }, { issuedAt: null, createdAt: { gte: from, lte: to } }] }] }))((0, import_dates.rangeFromQuery)(q.from, q.to)),
      ...q.q && { OR: [{ invoiceNumber: { contains: q.q, mode: "insensitive" } }, { patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { patient: { phone: { contains: q.q } } }, { patient: { fileNumber: q.q } }] }
    };
    const [items, total, sums] = await Promise.all([
      import_prisma.prisma.invoice.findMany({
        where,
        ...(0, import_http.paginate)(q),
        orderBy: (0, import_http.sortBy)(q.sort, ["createdAt", "issuedAt", "total", "balance", "invoiceNumber"], "createdAt", q.order),
        include: { patient: { select: { id: true, fullName: true, phone: true, fileNumber: true } }, doctor: { select: { fullName: true } }, template: { select: { name: true } }, insuranceCompany: { select: { nameAr: true } } }
      }),
      import_prisma.prisma.invoice.count({ where }),
      import_prisma.prisma.invoice.aggregate({ where: { ...where, status: where.status ?? { notIn: ["CANCELLED", "DRAFT"] } }, _sum: { total: true, paidAmount: true, balance: true, insuranceShare: true, patientShare: true } })
    ]);
    res.json({ ...(0, import_http.paged)(items, total, q), sums: sums._sum });
  })
);
billingRouter.get(
  "/invoices/outstanding",
  (0, import_auth.requirePerm)("invoices.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ doctorId: import_zod.z.string().uuid().optional(), minAgeDays: import_zod.z.coerce.number().int().min(0).optional() }), req.query);
    const where = {
      status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] },
      balance: { gt: 0 },
      ...q.doctorId && { doctorId: q.doctorId },
      ...q.minAgeDays && { issuedAt: { lte: new Date(Date.now() - q.minAgeDays * 864e5) } },
      ...q.q && { OR: [{ invoiceNumber: { contains: q.q, mode: "insensitive" } }, { patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { patient: { phone: { contains: q.q } } }] }
    };
    const [items, total, sums] = await Promise.all([
      import_prisma.prisma.invoice.findMany({
        where,
        ...(0, import_http.paginate)(q),
        orderBy: (0, import_http.sortBy)(q.sort, ["issuedAt", "balance", "total"], "issuedAt", q.sort ? q.order : "asc"),
        include: {
          patient: { select: { id: true, fullName: true, phone: true, fileNumber: true } },
          doctor: { select: { fullName: true } },
          payments: { where: { voidedAt: null, type: "PAYMENT" }, orderBy: { paidAt: "desc" }, take: 1, select: { paidAt: true, amount: true } }
        }
      }),
      import_prisma.prisma.invoice.count({ where }),
      import_prisma.prisma.invoice.aggregate({ where, _sum: { total: true, paidAmount: true, balance: true } })
    ]);
    const now = Date.now();
    res.json({
      ...(0, import_http.paged)(items.map((i) => ({ ...i, ageDays: i.issuedAt ? Math.floor((now - i.issuedAt.getTime()) / 864e5) : 0, lastPayment: i.payments[0] ?? null, payments: void 0 })), total, q),
      sums: sums._sum
    });
  })
);
billingRouter.get(
  "/invoices/suggest",
  (0, import_auth.requirePerm)("invoices.create"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ visitId: import_zod.z.string().uuid(), templateId: import_zod.z.string().uuid().optional() }), req.query);
    const visit = await import_prisma.prisma.visit.findUnique({
      where: { id: q.visitId },
      include: {
        labOrders: { where: { status: { not: "CANCELLED" } }, include: { items: { include: { labTest: { include: { service: true } } } } } },
        nursingNotes: { select: { services: { where: { service: { isActive: true, deletedAt: null } }, select: { serviceId: true, quantity: true } } } }
      }
    });
    if (!visit) throw (0, import_errors.notFound)();
    const billed = await import_prisma.prisma.invoiceItem.groupBy({ by: ["serviceId"], where: { invoice: { visitId: visit.id, status: { not: "CANCELLED" } } }, _sum: { quantity: true } });
    const billedQty = new Map(billed.map((b) => [b.serviceId, Number(b._sum.quantity ?? 0)]));
    const labServices = visit.labOrders.flatMap((o) => o.items.map((i) => i.labTest.service).filter(Boolean));
    const qty = /* @__PURE__ */ new Map();
    for (const s of labServices) qty.set(s.id, 1);
    for (const s of visit.nursingNotes.flatMap((n) => n.services)) qty.set(s.serviceId, (qty.get(s.serviceId) ?? 0) + Number(s.quantity));
    const items = [...qty].map(([serviceId, q2]) => ({ serviceId, quantity: Math.round((q2 - (billedQty.get(serviceId) ?? 0)) * 100) / 100 })).filter((i) => i.quantity > 0);
    res.json({ patientId: visit.patientId, doctorId: visit.doctorId, alreadyInvoiced: billed.length > 0, items });
  })
);
billingRouter.post(
  "/invoices/preview",
  (0, import_auth.requireAnyPerm)("invoices.create", "invoices.update"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(invoiceBody.omit({ payment: true, issue: true }).extend({ draftId: import_zod.z.string().uuid().optional() }), req.body);
    const built = await import_prisma.prisma.$transaction((tx) => (0, import_service2.buildInvoice)(tx, req.ctx, { ...body, excludeInvoiceId: body.draftId }));
    res.json({ ...built.header, items: built.items, warnings: built.warnings, insurance: built.insurance });
  })
);
billingRouter.get(
  "/invoices/:id",
  (0, import_auth.requirePerm)("invoices.view"),
  (0, import_http.ah)(async (req, res) => res.json(await loadInvoice(req.params.id)))
);
billingRouter.post(
  "/invoices",
  (0, import_auth.requirePerm)("invoices.create"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(invoiceBody, req.body);
    if (body.payment && !body.issue) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0644\u062F\u0641\u0639 \u0639\u0644\u0649 \u0645\u0633\u0648\u062F\u0629");
    if (body.payment && !req.ctx.perms.has("payments.create")) throw (0, import_errors.badRequest)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u0641\u0639");
    const id = await import_prisma.prisma.$transaction(async (tx) => {
      const built = await (0, import_service2.buildInvoice)(tx, req.ctx, body);
      const issuedAt = (0, import_service2.requestedInvoiceDate)(req.ctx, body.invoiceDate);
      const inv = await tx.invoice.create({
        data: { ...built.header, issuedAt, branchId: req.ctx.branchId, createdById: req.ctx.userId, items: { create: built.items } }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "invoice.create", entityType: "invoice", entityId: inv.id, summary: `\u0641\u0627\u062A\u0648\u0631\u0629 \u062C\u062F\u064A\u062F\u0629 \u0628\u0642\u064A\u0645\u0629 ${inv.total}`, after: { ...built.header, items: built.items.map((i) => ({ d: i.description, q: i.quantity, p: i.unitPrice, t: i.lineTotal })) } });
      if (body.issue) await (0, import_service2.issueInvoice)(tx, req.ctx, inv.id);
      if (body.payment) await (0, import_service2.addPayment)(tx, req.ctx, inv.id, body.payment);
      return inv.id;
    });
    if (body.issue) await (0, import_service.flushInvoice)(id);
    res.status(201).json(await loadInvoice(id));
  })
);
billingRouter.put(
  "/invoices/:id",
  (0, import_auth.requireAnyPerm)("invoices.update", "invoices.edit_issued"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(invoiceBody.omit({ payment: true }), req.body);
    const current = await import_prisma.prisma.invoice.findUnique({ where: { id: req.params.id }, select: { status: true } });
    if (!current) throw (0, import_errors.notFound)();
    if (current.status !== "DRAFT") {
      await import_prisma.prisma.$transaction((tx) => (0, import_service2.editIssuedInvoice)(tx, req.ctx, req.params.id, body));
      res.json(await loadInvoice(req.params.id));
      return;
    }
    if (!req.ctx.perms.has("invoices.update")) throw (0, import_errors.forbidden)();
    await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.invoice.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!before) throw (0, import_errors.notFound)();
      if (before.status !== "DRAFT") throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0641\u0627\u062A\u0648\u0631\u0629 \u0635\u0627\u062F\u0631\u0629. \u064A\u0645\u0643\u0646\u0643 \u0625\u0644\u063A\u0627\u0624\u0647\u0627 \u0648\u0625\u0635\u062F\u0627\u0631 \u0641\u0627\u062A\u0648\u0631\u0629 \u062C\u062F\u064A\u062F\u0629");
      const built = await (0, import_service2.buildInvoice)(tx, req.ctx, { ...body, excludeInvoiceId: before.id });
      await tx.invoiceItem.deleteMany({ where: { invoiceId: before.id } });
      const issuedAt = (0, import_service2.requestedInvoiceDate)(req.ctx, body.invoiceDate, before.issuedAt);
      await tx.invoice.update({ where: { id: before.id }, data: { ...built.header, issuedAt, items: { create: built.items } } });
      await (0, import_audit.audit)(tx, req.ctx, {
        action: "invoice.update",
        entityType: "invoice",
        entityId: before.id,
        summary: "\u062A\u0639\u062F\u064A\u0644 \u0645\u0633\u0648\u062F\u0629 \u0641\u0627\u062A\u0648\u0631\u0629",
        before: { total: before.total, items: before.items.map((i) => ({ d: i.description, q: i.quantity, p: i.unitPrice })) },
        after: { total: built.header.total, items: built.items.map((i) => ({ d: i.description, q: i.quantity, p: i.unitPrice })) }
      });
      if (body.issue) await (0, import_service2.issueInvoice)(tx, req.ctx, before.id);
    });
    if (body.issue) await (0, import_service.flushInvoice)(req.params.id);
    res.json(await loadInvoice(req.params.id));
  })
);
billingRouter.put(
  "/invoices/:id/date",
  (0, import_auth.requirePerm)("invoices.backdate"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ date: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D"), reason: (0, import_http.nullableStr)(300) }), req.body);
    const r = await import_prisma.prisma.$transaction((tx) => (0, import_service2.changeInvoiceDate)(tx, req.ctx, req.params.id, body.date, body.reason ?? null));
    res.json({ ...r, invoice: await loadInvoice(req.params.id) });
  })
);
billingRouter.get(
  "/invoices/:id/date-history",
  (0, import_auth.requirePerm)("invoices.view"),
  (0, import_http.ah)(async (req, res) => {
    const [inv, rows] = await Promise.all([
      import_prisma.prisma.invoice.findUnique({ where: { id: req.params.id }, select: { invoiceNumber: true } }),
      import_prisma.prisma.auditLog.findMany({ where: { entityType: "invoice", entityId: req.params.id, action: "invoice.date_change" }, orderBy: { createdAt: "desc" } })
    ]);
    const day = (v) => v?.invoiceDate ?? null;
    res.json(rows.map((r) => ({
      id: r.id,
      at: r.createdAt,
      userName: r.userName,
      invoiceNumber: inv?.invoiceNumber ?? null,
      summary: r.summary,
      oldDate: day(r.before),
      newDate: day(r.after),
      reason: r.after?.reason ?? null
    })));
  })
);
billingRouter.post(
  "/invoices/:id/issue",
  (0, import_auth.requirePerm)("invoices.create"),
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.$transaction((tx) => (0, import_service2.issueInvoice)(tx, req.ctx, req.params.id));
    await (0, import_service.flushInvoice)(req.params.id);
    res.json(await loadInvoice(req.params.id));
  })
);
billingRouter.post(
  "/invoices/:id/cancel",
  (0, import_auth.requirePerm)("invoices.cancel"),
  (0, import_http.ah)(async (req, res) => {
    const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(3, "\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0633\u0628\u0628 \u0627\u0644\u0625\u0644\u063A\u0627\u0621").max(300) }), req.body);
    await import_prisma.prisma.$transaction((tx) => (0, import_service2.cancelInvoice)(tx, req.ctx, req.params.id, reason));
    await (0, import_service.flushInvoice)(req.params.id);
    res.json(await loadInvoice(req.params.id));
  })
);
billingRouter.post(
  "/invoices/:id/payments",
  (0, import_auth.requirePerm)("payments.create"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(paymentBody, req.body);
    const result = await import_prisma.prisma.$transaction((tx) => (0, import_service2.addPayment)(tx, req.ctx, req.params.id, { ...body, paidAt: body.paidAt ?? void 0 }));
    res.status(201).json(result);
  })
);
billingRouter.post(
  "/invoices/:id/refunds",
  (0, import_auth.requirePerm)("payments.refund"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(paymentBody.extend({ notes: import_zod.z.string().trim().min(3, "\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0633\u0628\u0628 \u0627\u0644\u0625\u0631\u062C\u0627\u0639").max(300) }), req.body);
    const result = await import_prisma.prisma.$transaction((tx) => (0, import_service2.addPayment)(tx, req.ctx, req.params.id, { ...body, paidAt: body.paidAt ?? void 0 }, "REFUND"));
    res.status(201).json(result);
  })
);
billingRouter.put(
  "/payments/:id/date",
  (0, import_auth.requirePerm)("payments.backdate"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ date: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D"), reason: (0, import_http.nullableStr)(300) }), req.body);
    res.json(await import_prisma.prisma.$transaction((tx) => (0, import_service2.changePaymentDate)(tx, req.ctx, req.params.id, body.date, body.reason ?? null)));
  })
);
billingRouter.get(
  "/invoices/:id/payment-date-history",
  (0, import_auth.requirePerm)("invoices.view"),
  (0, import_http.ah)(async (req, res) => {
    const payments = await import_prisma.prisma.payment.findMany({ where: { invoiceId: req.params.id }, select: { id: true, receiptNumber: true } });
    const receipt = new Map(payments.map((p) => [p.id, p.receiptNumber]));
    const rows = await import_prisma.prisma.auditLog.findMany({ where: { entityType: "payment", entityId: { in: [...receipt.keys()] }, action: "payment.date_change" }, orderBy: { createdAt: "desc" } });
    const val = (v, k) => v?.[k] ?? null;
    res.json(rows.map((r) => ({ id: r.id, at: r.createdAt, userName: r.userName, receiptNumber: receipt.get(r.entityId) ?? null, oldDate: val(r.before, "paidAt"), newDate: val(r.after, "paidAt"), reason: val(r.after, "reason") })));
  })
);
billingRouter.post(
  "/payments/:id/void",
  (0, import_auth.requirePerm)("payments.void"),
  (0, import_http.ah)(async (req, res) => {
    const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(3, "\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0627\u0644\u0633\u0628\u0628").max(300) }), req.body);
    const inv = await import_prisma.prisma.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id: req.params.id } });
      if (!p) throw (0, import_errors.notFound)();
      if (p.voidedAt) throw (0, import_errors.badRequest)("\u0627\u0644\u062F\u0641\u0639\u0629 \u0645\u0644\u063A\u0627\u0629 \u0645\u0633\u0628\u0642\u0627\u064B");
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${p.invoiceId} FOR UPDATE`;
      await tx.payment.update({ where: { id: p.id }, data: { voidedAt: /* @__PURE__ */ new Date(), voidedById: req.ctx.userId, voidReason: reason } });
      const updated = await (0, import_service2.recomputeInvoice)(tx, p.invoiceId);
      await (0, import_link.enqueueInvoicePayments)(tx, p.invoiceId);
      await (0, import_visa.trackVisa)(tx, "payment", p.id);
      await (0, import_audit.audit)(tx, req.ctx, { action: "payment.void", entityType: "invoice", entityId: p.invoiceId, summary: `\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0625\u064A\u0635\u0627\u0644 ${p.receiptNumber} (${p.amount}): ${reason}`, before: { status: "active" }, after: { status: "voided", invoiceStatus: updated.status } });
      return updated;
    });
    res.json(inv);
  })
);
billingRouter.get(
  "/payments",
  (0, import_auth.requireAnyPerm)("cashier.view", "payments.create"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional(), methodId: import_zod.z.string().uuid().optional(), type: import_zod.z.enum(["PAYMENT", "REFUND"]).optional(), mine: import_zod.z.enum(["true", "false"]).optional() }), req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    const where = {
      paidAt: { gte: from, lte: to },
      ...q.methodId && { methodId: q.methodId },
      ...q.type && { type: q.type },
      ...(q.mine === "true" || !req.ctx.perms.has("cashier.view")) && { receivedById: req.ctx.userId },
      ...q.q && { OR: [{ receiptNumber: { contains: q.q, mode: "insensitive" } }, { reference: { contains: q.q } }, { patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { invoice: { invoiceNumber: { contains: q.q, mode: "insensitive" } } }] }
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.payment.findMany({
        where,
        ...(0, import_http.paginate)(q),
        orderBy: { paidAt: "desc" },
        include: { method: { select: { name: true } }, patient: { select: { id: true, fullName: true } }, invoice: { select: { id: true, invoiceNumber: true } } }
      }),
      import_prisma.prisma.payment.count({ where })
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
billingRouter.get(
  "/payments/:id",
  (0, import_auth.requireAnyPerm)("invoices.view", "payments.create"),
  (0, import_http.ah)(async (req, res) => {
    const p = await import_prisma.prisma.payment.findUnique({
      where: { id: req.params.id },
      include: {
        method: true,
        patient: { select: { fullName: true, fileNumber: true, phone: true } },
        invoice: { select: { id: true, invoiceNumber: true, total: true, paidAmount: true, refundedAmount: true, patientShare: true, transferredFromInsurance: true, balance: true, status: true } }
      }
    });
    if (!p) throw (0, import_errors.notFound)();
    const receiver = p.receivedById ? await import_prisma.prisma.user.findUnique({ where: { id: p.receivedById }, select: { fullName: true } }) : null;
    res.json({ ...p, invoice: { ...p.invoice, overpaid: (0, import_service2.overpaidOf)(p.invoice) }, receivedBy: receiver?.fullName ?? null });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  billingRouter
});
