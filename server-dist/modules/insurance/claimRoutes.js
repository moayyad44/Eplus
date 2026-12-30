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
var claimRoutes_exports = {};
__export(claimRoutes_exports, {
  claimsRouter: () => claimsRouter,
  insurancePaymentsRouter: () => insurancePaymentsRouter,
  insuranceReportsRouter: () => insuranceReportsRouter,
  insuranceTotals: () => insuranceTotals
});
module.exports = __toCommonJS(claimRoutes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_money = require("../../lib/money");
var import_claims = require("./claims");
const claimsRouter = (0, import_express.Router)();
const insurancePaymentsRouter = (0, import_express.Router)();
const insuranceReportsRouter = (0, import_express.Router)();
const listInclude = {
  patient: { select: { id: true, fullName: true, phone: true, fileNumber: true } },
  company: { select: { id: true, nameAr: true } },
  contract: { select: { id: true, name: true } },
  invoice: { select: { id: true, invoiceNumber: true, issuedAt: true } }
};
claimsRouter.get(
  "/",
  (0, import_auth.requirePerm)("insurance.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({
      status: import_zod.z.string().optional(),
      companyId: import_zod.z.string().uuid().optional(),
      patientId: import_zod.z.string().uuid().optional(),
      open: import_zod.z.enum(["true", "false"]).optional(),
      from: import_zod.z.string().optional(),
      to: import_zod.z.string().optional()
    }), req.query);
    const statuses = q.status?.split(",").filter((s) => Object.values(import_client.ClaimStatus).includes(s));
    const where = {
      ...statuses?.length && { status: { in: statuses } },
      ...q.companyId && { companyId: q.companyId },
      ...q.patientId && { patientId: q.patientId },
      ...q.open === "true" && { status: { notIn: ["CANCELLED", "CLOSED"] }, outstandingAmount: { gt: 0 } },
      ...q.from && { createdAt: (({ from, to }) => ({ gte: from, lte: to }))((0, import_dates.rangeFromQuery)(q.from, q.to)) },
      ...q.q && { OR: [{ claimNumber: { contains: q.q, mode: "insensitive" } }, { memberId: { contains: q.q } }, { patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { invoice: { invoiceNumber: { contains: q.q, mode: "insensitive" } } }] }
    };
    const [items, total, sums] = await Promise.all([
      import_prisma.prisma.insuranceClaim.findMany({ where, include: listInclude, orderBy: { createdAt: "desc" }, ...(0, import_http.paginate)(q) }),
      import_prisma.prisma.insuranceClaim.count({ where }),
      import_prisma.prisma.insuranceClaim.aggregate({ where: { ...where, status: where.status ?? { not: "CANCELLED" } }, _sum: { insuranceAmount: true, approvedAmount: true, rejectedAmount: true, paidAmount: true, outstandingAmount: true } })
    ]);
    res.json({ ...(0, import_http.paged)(items, total, q), sums: sums._sum });
  })
);
claimsRouter.get(
  "/:id",
  (0, import_auth.requirePerm)("insurance.view"),
  (0, import_http.ah)(async (req, res) => {
    const c = await import_prisma.prisma.insuranceClaim.findUnique({
      where: { id: req.params.id },
      include: {
        ...listInclude,
        patientInsurance: { select: { id: true, memberId: true, cardNumber: true, policyNumber: true, subscriberName: true, relation: true, endDate: true } },
        visit: { select: { id: true, visitNumber: true, arrivedAt: true, medicalReports: { select: { id: true, title: true } }, prescriptions: { select: { id: true } } } },
        invoice: { select: { id: true, invoiceNumber: true, issuedAt: true, total: true, patientShare: true, insuranceShare: true, discountTotal: true, balance: true, status: true } },
        items: { include: { invoiceItem: { select: { coverageNote: true, coveragePercent: true, authorization: { select: { requestNumber: true, approvalNumber: true } } } }, service: { select: { insRequiresReport: true } } } },
        events: { orderBy: { createdAt: "asc" } },
        allocations: { include: { payment: { select: { id: true, receiptNumber: true, paidAt: true, voidedAt: true, reference: true } } } },
        attachments: { where: { deletedAt: null } }
      }
    });
    if (!c) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    const doctor = c.doctorId ? await import_prisma.prisma.user.findUnique({ where: { id: c.doctorId }, select: { fullName: true, specialty: true } }) : null;
    const rules = await import_prisma.prisma.insuranceCoverageRule.findMany({ where: { contractId: c.contractId, requiresReport: true } });
    const needsReport = c.items.some((i) => i.service.insRequiresReport || rules.some((r) => r.serviceId === i.serviceId));
    const checks = [
      { key: "diagnosis", ok: !!c.diagnosis },
      ...needsReport ? [{ key: "report", ok: (c.visit?.medicalReports.length ?? 0) > 0 || (c.visit?.prescriptions.length ?? 0) > 0 }] : []
    ];
    res.json({ ...c, doctor, checks });
  })
);
const notes = import_zod.z.object({ notes: (0, import_http.nullableStr)(1e3) });
const amountReason = import_zod.z.object({ amount: import_zod.z.coerce.number().positive().nullable().optional(), reason: import_zod.z.string().trim().min(3, "\u0627\u0630\u0643\u0631 \u0627\u0644\u0633\u0628\u0628").max(500) });
const run = (fn) => import_prisma.prisma.$transaction(fn);
claimsRouter.post("/:id/ready", (0, import_auth.requirePerm)("insurance.claim.create"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(notes, req.body);
  res.json(await run((tx) => (0, import_claims.markReady)(tx, req.ctx, req.params.id, b.notes)));
}));
claimsRouter.post("/:id/submit", (0, import_auth.requirePerm)("insurance.claim.submit"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(notes, req.body);
  res.json(await run((tx) => (0, import_claims.submitClaim)(tx, req.ctx, req.params.id, b.notes)));
}));
claimsRouter.post("/submit-batch", (0, import_auth.requirePerm)("insurance.claim.submit"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ ids: import_zod.z.array(import_zod.z.string().uuid()).min(1).max(500), notes: (0, import_http.nullableStr)(1e3) }), req.body);
  const done = await run(async (tx) => {
    const out = [];
    for (const id of b.ids) out.push(await (0, import_claims.submitClaim)(tx, req.ctx, id, b.notes));
    return out;
  });
  res.json({ submitted: done.length });
}));
claimsRouter.post("/:id/review", (0, import_auth.requirePerm)("insurance.claim.submit"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(notes, req.body);
  res.json(await run((tx) => (0, import_claims.markUnderReview)(tx, req.ctx, req.params.id, b.notes)));
}));
claimsRouter.post("/:id/decision", (0, import_auth.requireAnyPerm)("insurance.claim.approve", "insurance.claim.reject"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({
    items: import_zod.z.array(import_zod.z.object({ claimItemId: import_zod.z.string().uuid(), approved: import_zod.z.coerce.number().min(0), rejected: import_zod.z.coerce.number().min(0), reason: (0, import_http.nullableStr)(500) })).min(1),
    approvalNumber: (0, import_http.nullableStr)(60),
    notes: (0, import_http.nullableStr)(1e3)
  }), req.body);
  res.json(await run((tx) => (0, import_claims.recordDecision)(tx, req.ctx, req.params.id, b)));
}));
claimsRouter.post("/:id/resubmission-required", (0, import_auth.requirePerm)("insurance.claim.reject"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(notes, req.body);
  res.json(await run((tx) => (0, import_claims.markResubmissionRequired)(tx, req.ctx, req.params.id, b.notes)));
}));
claimsRouter.post("/:id/resubmit", (0, import_auth.requirePerm)("insurance.claim.resubmit"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ amount: import_zod.z.coerce.number().positive().nullable().optional(), notes: (0, import_http.nullableStr)(1e3) }), req.body);
  res.json(await run((tx) => (0, import_claims.resubmitClaim)(tx, req.ctx, req.params.id, b.amount, b.notes)));
}));
claimsRouter.post("/:id/transfer", (0, import_auth.requirePerm)("insurance.claim.reject"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(amountReason, req.body);
  res.json(await run((tx) => (0, import_claims.transferToPatient)(tx, req.ctx, req.params.id, b.amount, b.reason)));
}));
claimsRouter.post("/:id/write-off", (0, import_auth.requirePerm)("insurance.claim.reject"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(amountReason.extend({ source: import_zod.z.enum(["REJECTED", "APPROVED_UNPAID"]).default("REJECTED") }), req.body);
  res.json(await run((tx) => (0, import_claims.writeOff)(tx, req.ctx, req.params.id, b.source, b.amount, b.reason)));
}));
claimsRouter.post("/:id/close", (0, import_auth.requireAnyPerm)("insurance.claim.approve", "insurance.claim.reject"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(notes, req.body);
  res.json(await run((tx) => (0, import_claims.closeClaim)(tx, req.ctx, req.params.id, b.notes)));
}));
claimsRouter.post("/:id/notes", (0, import_auth.requireAnyPerm)("insurance.claim.create", "insurance.claim.submit", "insurance.claim.approve", "insurance.claim.reject"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ notes: import_zod.z.string().trim().min(2).max(1e3) }), req.body);
  await run((tx) => (0, import_claims.addNote)(tx, req.ctx, req.params.id, b.notes));
  res.status(201).json({ ok: true });
}));
insurancePaymentsRouter.get(
  "/",
  (0, import_auth.requireAnyPerm)("insurance.payment.create", "insurance.payment.void", "insurance.report.view"),
  // company money: not for clinical staff
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ companyId: import_zod.z.string().uuid().optional(), from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }), req.query);
    const where = {
      ...q.companyId && { companyId: q.companyId },
      ...q.from && { paidAt: (({ from, to }) => ({ gte: from, lte: to }))((0, import_dates.rangeFromQuery)(q.from, q.to)) },
      ...q.q && { OR: [{ receiptNumber: { contains: q.q, mode: "insensitive" } }, { reference: { contains: q.q } }] }
    };
    const [items, total, sum] = await Promise.all([
      import_prisma.prisma.insurancePayment.findMany({ where, orderBy: { paidAt: "desc" }, ...(0, import_http.paginate)(q), include: { company: { select: { nameAr: true } }, method: { select: { name: true } }, _count: { select: { allocations: true } } } }),
      import_prisma.prisma.insurancePayment.count({ where }),
      import_prisma.prisma.insurancePayment.aggregate({ where: { ...where, voidedAt: null }, _sum: { amount: true } })
    ]);
    res.json({ ...(0, import_http.paged)(items, total, q), sum: sum._sum.amount ?? 0 });
  })
);
insurancePaymentsRouter.get(
  "/:id",
  (0, import_auth.requireAnyPerm)("insurance.payment.create", "insurance.payment.void", "insurance.report.view"),
  // company money: not for clinical staff
  (0, import_http.ah)(async (req, res) => {
    const p = await import_prisma.prisma.insurancePayment.findUnique({
      where: { id: req.params.id },
      include: { company: true, method: true, allocations: { include: { claim: { select: { id: true, claimNumber: true, patient: { select: { fullName: true } }, invoice: { select: { invoiceNumber: true } } } } } } }
    });
    if (!p) throw (0, import_errors.notFound)();
    const users = await import_prisma.prisma.user.findMany({ where: { id: { in: [p.receivedById, p.voidedById].filter(Boolean) } }, select: { id: true, fullName: true } });
    res.json({ ...p, userNames: Object.fromEntries(users.map((u) => [u.id, u.fullName])) });
  })
);
insurancePaymentsRouter.post(
  "/",
  (0, import_auth.requirePerm)("insurance.payment.create"),
  (0, import_http.ah)(async (req, res) => {
    const b = (0, import_validate.parse)(import_zod.z.object({
      companyId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646"),
      methodId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639"),
      reference: (0, import_http.nullableStr)(100),
      notes: (0, import_http.nullableStr)(1e3),
      paidAt: import_http.optionalDate,
      allocations: import_zod.z.array(import_zod.z.object({ claimId: import_zod.z.string().uuid(), amount: import_zod.z.coerce.number().min(0) })).min(1).max(1e3)
    }), req.body);
    const p = await run((tx) => (0, import_claims.recordCompanyPayment)(tx, req.ctx, b));
    res.status(201).json(p);
  })
);
insurancePaymentsRouter.post(
  "/:id/void",
  (0, import_auth.requirePerm)("insurance.payment.void"),
  (0, import_http.ah)(async (req, res) => {
    const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(3, "\u0627\u0630\u0643\u0631 \u0627\u0644\u0633\u0628\u0628").max(300) }), req.body);
    await run((tx) => (0, import_claims.voidCompanyPayment)(tx, req.ctx, req.params.id, reason));
    res.json({ ok: true });
  })
);
const period = import_zod.z.object({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional(), companyId: import_zod.z.string().uuid().optional() });
const monthStart = () => {
  const d = /* @__PURE__ */ new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};
async function insuranceTotals(from, to, companyId) {
  const company = companyId ? import_client.Prisma.sql`AND c."companyId" = ${companyId}` : import_client.Prisma.empty;
  const [billed, events, received, outstanding] = await Promise.all([
    import_prisma.prisma.insuranceClaim.aggregate({ where: { createdAt: { gte: from, lte: to }, status: { not: "CANCELLED" }, ...companyId && { companyId } }, _sum: { insuranceAmount: true }, _count: true }),
    import_prisma.prisma.$queryRaw`
      SELECT COALESCE(SUM(e."dApproved"),0) AS approved, COALESCE(SUM(CASE WHEN e.type = 'DECISION' THEN e."dRejected" END),0) AS rejected,
             COALESCE(SUM(e."dTransferred"),0) AS transferred, COALESCE(SUM(e."dWrittenOff"),0) AS written_off
      FROM insurance_claim_events e JOIN insurance_claims c ON c.id = e."claimId"
      WHERE e."voidedAt" IS NULL AND e."createdAt" BETWEEN ${from} AND ${to} ${company}`,
    import_prisma.prisma.insurancePayment.aggregate({ where: { voidedAt: null, paidAt: { gte: from, lte: to }, ...companyId && { companyId } }, _sum: { amount: true }, _count: true }),
    import_prisma.prisma.insuranceClaim.aggregate({ where: { status: { not: "CANCELLED" }, ...companyId && { companyId } }, _sum: { outstandingAmount: true } })
  ]);
  const e = events[0];
  return {
    billed: (0, import_money.num)(billed._sum.insuranceAmount),
    claimsCount: billed._count,
    approved: (0, import_money.num)(e?.approved),
    rejected: (0, import_money.num)(e?.rejected),
    transferred: (0, import_money.num)(e?.transferred),
    writtenOff: (0, import_money.num)(e?.written_off),
    received: (0, import_money.num)(received._sum.amount),
    paymentsCount: received._count,
    outstanding: (0, import_money.num)(outstanding._sum.outstandingAmount)
  };
}
insuranceReportsRouter.get(
  "/dashboard",
  (0, import_auth.requirePerm)("insurance.report.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(period, req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from ?? monthStart(), q.to ?? (0, import_dates.ymd)(/* @__PURE__ */ new Date()));
    const today = (0, import_dates.dateOnly)();
    const [totals, insured, visits, byStatus, collection, byCompany, expiring] = await Promise.all([
      insuranceTotals(from, to, q.companyId),
      import_prisma.prisma.patientInsurance.findMany({
        where: { deletedAt: null, status: "ACTIVE", OR: [{ endDate: null }, { endDate: { gte: today } }], ...q.companyId && { companyId: q.companyId } },
        distinct: ["patientId"],
        select: { patientId: true }
      }),
      import_prisma.prisma.visit.count({ where: { payerType: "INSURANCE", arrivedAt: { gte: from, lte: to }, status: { not: "CANCELLED" }, ...q.companyId && { insuranceCompanyId: q.companyId } } }),
      import_prisma.prisma.insuranceClaim.groupBy({ by: ["status"], where: { ...q.companyId && { companyId: q.companyId } }, _count: true, _sum: { insuranceAmount: true, outstandingAmount: true } }),
      import_prisma.prisma.$queryRaw`
        SELECT AVG(EXTRACT(EPOCH FROM (c."lastPaymentAt" - COALESCE(c."submittedAt", c."createdAt"))) / 86400)::float AS days
        FROM insurance_claims c WHERE c.status IN ('PAID','CLOSED') AND c."paidAmount" > 0 AND c."lastPaymentAt" BETWEEN ${from} AND ${to}
        ${q.companyId ? import_client.Prisma.sql`AND c."companyId" = ${q.companyId}` : import_client.Prisma.empty}`,
      import_prisma.prisma.insuranceClaim.groupBy({ by: ["companyId"], where: { status: { not: "CANCELLED" } }, _sum: { outstandingAmount: true, insuranceAmount: true, paidAmount: true, rejectedAmount: true } }),
      import_prisma.prisma.patientInsurance.count({ where: { deletedAt: null, status: "ACTIVE", endDate: { gte: today, lte: new Date(today.getTime() + 30 * 864e5) } } })
    ]);
    const companies = await import_prisma.prisma.insuranceCompany.findMany({ where: { id: { in: byCompany.map((b) => b.companyId) } }, select: { id: true, nameAr: true } });
    const decided = totals.approved + totals.rejected;
    const count = (s) => byStatus.filter((b) => s.includes(b.status)).reduce((t, b) => t + b._count, 0);
    res.json({
      period: { from, to },
      insuredPatients: insured.length,
      insuredVisits: visits,
      expiringSoon: expiring,
      claims: {
        total: byStatus.filter((b) => b.status !== "CANCELLED").reduce((t, b) => t + b._count, 0),
        pending: count(["DRAFT", "READY", "SUBMITTED", "UNDER_REVIEW", "RESUBMISSION_REQUIRED"]),
        approved: count(["APPROVED", "PARTIALLY_APPROVED", "PARTIALLY_PAID"]),
        rejected: count(["REJECTED"]),
        paid: count(["PAID", "CLOSED"]),
        byStatus: byStatus.map((b) => ({ status: b.status, count: b._count, amount: (0, import_money.num)(b._sum.insuranceAmount), outstanding: (0, import_money.num)(b._sum.outstandingAmount) }))
      },
      totals,
      rejectionRate: decided > 0 ? Math.round(totals.rejected / decided * 1e3) / 10 : 0,
      avgCollectionDays: collection[0]?.days != null ? Math.round(collection[0].days * 10) / 10 : null,
      byCompany: byCompany.map((b) => ({ companyId: b.companyId, name: companies.find((c) => c.id === b.companyId)?.nameAr ?? "", outstanding: (0, import_money.num)(b._sum.outstandingAmount), billed: (0, import_money.num)(b._sum.insuranceAmount), paid: (0, import_money.num)(b._sum.paidAmount), rejected: (0, import_money.num)(b._sum.rejectedAmount) })).sort((a, b) => b.outstanding - a.outstanding)
    });
  })
);
const BUCKETS = [
  { key: "current", min: 0, max: 29 },
  { key: "d30", min: 30, max: 59 },
  { key: "d60", min: 60, max: 89 },
  { key: "d90", min: 90, max: 119 },
  { key: "d120", min: 120, max: Infinity }
];
insuranceReportsRouter.get(
  "/receivables",
  (0, import_auth.requirePerm)("insurance.report.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(period.pick({ companyId: true }), req.query);
    const claims = await import_prisma.prisma.insuranceClaim.findMany({
      where: { status: { notIn: ["CANCELLED"] }, outstandingAmount: { gt: 0 }, ...q.companyId && { companyId: q.companyId } },
      orderBy: [{ companyId: "asc" }, { createdAt: "asc" }],
      include: listInclude
    });
    const now = Date.now();
    const rows = claims.map((c) => {
      const since = c.submittedAt ?? c.createdAt;
      const age = Math.floor((now - since.getTime()) / 864e5);
      return {
        id: c.id,
        claimNumber: c.claimNumber,
        status: c.status,
        company: c.company,
        patient: c.patient,
        invoice: c.invoice,
        claimDate: c.createdAt,
        submittedAt: c.submittedAt,
        amount: (0, import_money.num)(c.insuranceAmount),
        approved: (0, import_money.num)(c.approvedAmount),
        paid: (0, import_money.num)(c.paidAmount),
        rejected: (0, import_money.num)(c.rejectedAmount),
        outstanding: (0, import_money.num)(c.outstandingAmount),
        ageDays: age,
        bucket: BUCKETS.find((b) => age >= b.min && age <= b.max).key
      };
    });
    const buckets = Object.fromEntries(BUCKETS.map((b) => [b.key, rows.filter((r) => r.bucket === b.key).reduce((t, r) => t + r.outstanding, 0)]));
    res.json({ rows, buckets, total: rows.reduce((t, r) => t + r.outstanding, 0) });
  })
);
insuranceReportsRouter.get(
  "/rejected",
  (0, import_auth.requirePerm)("insurance.report.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(period, req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from ?? monthStart(), q.to ?? (0, import_dates.ymd)(/* @__PURE__ */ new Date()));
    const events = await import_prisma.prisma.insuranceClaimEvent.findMany({
      where: { type: "DECISION", dRejected: { gt: 0 }, voidedAt: null, createdAt: { gte: from, lte: to }, ...q.companyId && { claim: { companyId: q.companyId } } },
      orderBy: { createdAt: "desc" },
      include: { claim: { include: { ...listInclude, events: { where: { type: { in: ["RESUBMITTED", "TRANSFER_TO_PATIENT", "WRITE_OFF"] }, voidedAt: null }, select: { type: true, createdAt: true, dTransferred: true, dWrittenOff: true, dSubmitted: true } } } } }
    });
    const rows = events.map((e) => {
      const later = e.claim.events.filter((x) => x.createdAt > e.createdAt);
      const resolution = later.some((x) => x.type === "RESUBMITTED") ? "RESUBMITTED" : later.some((x) => x.type === "TRANSFER_TO_PATIENT") ? "TRANSFERRED" : later.some((x) => x.type === "WRITE_OFF") ? "WRITTEN_OFF" : "OPEN";
      return {
        id: e.id,
        claimId: e.claimId,
        claimNumber: e.claim.claimNumber,
        company: e.claim.company,
        patient: e.claim.patient,
        claimAmount: (0, import_money.num)(e.claim.insuranceAmount),
        rejected: (0, import_money.num)(e.dRejected),
        reason: e.reason,
        notes: e.notes,
        rejectedAt: e.createdAt,
        userName: e.userName,
        claimStatus: e.claim.status,
        resolution
      };
    });
    res.json({ rows, total: rows.reduce((t, r) => t + r.rejected, 0) });
  })
);
insuranceReportsRouter.get(
  "/companies/:id/account",
  (0, import_auth.requirePerm)("insurance.report.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(period.pick({ from: true, to: true }), req.query);
    const company = await import_prisma.prisma.insuranceCompany.findUnique({ where: { id: req.params.id } });
    if (!company) throw (0, import_errors.notFound)();
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from ?? monthStart(), q.to ?? (0, import_dates.ymd)(/* @__PURE__ */ new Date()));
    const sumClaims = async (gte, lte) => (0, import_money.D)((await import_prisma.prisma.insuranceClaim.aggregate({ where: { companyId: company.id, createdAt: { ...gte && { gte }, ...lte && { lte } } }, _sum: { insuranceAmount: true } }))._sum.insuranceAmount);
    const sumEvents = async (gte, lte) => (await import_prisma.prisma.insuranceClaimEvent.aggregate({
      where: { voidedAt: null, claim: { companyId: company.id }, createdAt: { ...gte && { gte }, ...lte && { lte } } },
      _sum: { dApproved: true, dRejected: true, dTransferred: true, dWrittenOff: true, dPaid: true, dCancelled: true, dSubmitted: true }
    }))._sum;
    const decisionsRejected = async (gte, lte) => (0, import_money.D)((await import_prisma.prisma.insuranceClaimEvent.aggregate({ where: { voidedAt: null, type: "DECISION", claim: { companyId: company.id }, createdAt: { gte, lte } }, _sum: { dRejected: true } }))._sum.dRejected);
    const resubmitted = async (gte, lte) => (0, import_money.D)((await import_prisma.prisma.insuranceClaimEvent.aggregate({ where: { voidedAt: null, type: "RESUBMITTED", claim: { companyId: company.id }, createdAt: { gte, lte } }, _sum: { dSubmitted: true } }))._sum.dSubmitted);
    const effect = (s) => (0, import_money.D)(s.dRejected).add((0, import_money.D)(s.dTransferred)).add((0, import_money.D)(s.dWrittenOff)).add((0, import_money.D)(s.dPaid)).add((0, import_money.D)(s.dCancelled)).neg();
    const beforeClaims = await sumClaims(void 0, new Date(from.getTime() - 1));
    const beforeEvents = await sumEvents(void 0, new Date(from.getTime() - 1));
    const opening = (0, import_money.D)(company.openingBalance).add(beforeClaims).add(effect(beforeEvents));
    const claims = await sumClaims(from, to);
    const ev = await sumEvents(from, to);
    const rejected = await decisionsRejected(from, to);
    const resub = await resubmitted(from, to);
    const writtenOffFromApproved = (0, import_money.D)((await import_prisma.prisma.insuranceClaimEvent.aggregate({ where: { voidedAt: null, type: "WRITE_OFF", dApproved: { lt: 0 }, claim: { companyId: company.id }, createdAt: { gte: from, lte: to } }, _sum: { dWrittenOff: true } }))._sum.dWrittenOff);
    const closing = opening.add(claims).add(effect(ev));
    const ledger = await import_prisma.prisma.insuranceClaimEvent.findMany({
      where: { voidedAt: null, claim: { companyId: company.id }, createdAt: { gte: from, lte: to }, type: { in: ["CREATED", "DECISION", "RESUBMITTED", "PAYMENT", "WRITE_OFF", "CANCELLED", "TRANSFER_TO_PATIENT"] } },
      orderBy: { createdAt: "asc" },
      include: { claim: { select: { id: true, claimNumber: true, insuranceAmount: true, patient: { select: { fullName: true } } } } }
    });
    res.json({
      company: { id: company.id, nameAr: company.nameAr, nameEn: company.nameEn },
      period: { from, to },
      openingBalance: opening.toNumber(),
      claimsSubmitted: claims.toNumber(),
      approved: (0, import_money.num)(ev.dApproved),
      rejected: rejected.toNumber(),
      resubmitted: resub.toNumber(),
      transferredToPatients: (0, import_money.num)(ev.dTransferred),
      writtenOff: (0, import_money.D)(ev.dWrittenOff).toNumber(),
      writtenOffFromApproved: writtenOffFromApproved.toNumber(),
      cancelled: (0, import_money.num)(ev.dCancelled),
      payments: (0, import_money.num)(ev.dPaid),
      closingBalance: closing.toNumber(),
      ledger: ledger.map((e) => ({
        id: e.id,
        date: e.createdAt,
        type: e.type,
        claimId: e.claim.id,
        claimNumber: e.claim.claimNumber,
        patient: e.claim.patient.fullName,
        notes: e.notes,
        reason: e.reason,
        effect: e.type === "CREATED" ? (0, import_money.num)(e.claim.insuranceAmount) : (0, import_money.D)(e.dRejected).add(e.dTransferred).add(e.dWrittenOff).add(e.dPaid).add(e.dCancelled).neg().toNumber(),
        approved: (0, import_money.num)(e.dApproved)
      })).filter((r) => r.effect !== 0 || r.approved !== 0)
    });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  claimsRouter,
  insurancePaymentsRouter,
  insuranceReportsRouter,
  insuranceTotals
});
