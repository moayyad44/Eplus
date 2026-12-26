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
  insuranceRouter: () => insuranceRouter,
  patientInsuranceSummary: () => patientInsuranceSummary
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
var import_counters = require("../../lib/counters");
var import_dates = require("../../lib/dates");
var import_money = require("../../lib/money");
var import_context = require("../../auth/context");
var import_link = require("../accounting/link");
var import_coverage = require("./coverage");
const insuranceRouter = (0, import_express.Router)();
const money = (max = 1e6) => import_zod.z.coerce.number().min(0).max(max);
const pct = import_zod.z.coerce.number().min(0, "\u0627\u0644\u0646\u0633\u0628\u0629 \u0628\u064A\u0646 0 \u0648 100").max(100, "\u0627\u0644\u0646\u0633\u0628\u0629 \u0628\u064A\u0646 0 \u0648 100");
const optMoney = import_zod.z.preprocess((v) => v === "" || v === void 0 ? null : v, money().nullable());
const optPct = import_zod.z.preprocess((v) => v === "" || v === void 0 ? null : v, pct.nullable());
const dateOnlyOpt = import_http.optionalDate.transform((v) => v ? (0, import_dates.dateOnly)(v) : v);
const companyBody = import_zod.z.object({
  code: (0, import_http.nullableStr)(20),
  nameAr: import_zod.z.string().trim().min(2, "\u0627\u0633\u0645 \u0627\u0644\u0634\u0631\u0643\u0629 \u0645\u0637\u0644\u0648\u0628").max(150),
  nameEn: (0, import_http.nullableStr)(150),
  phone: (0, import_http.nullableStr)(40),
  email: (0, import_http.nullableStr)(120),
  address: (0, import_http.nullableStr)(300),
  contactPerson: (0, import_http.nullableStr)(120),
  contractNumber: (0, import_http.nullableStr)(60),
  contractStart: dateOnlyOpt,
  contractEnd: dateOnlyOpt,
  openingBalance: money().default(0),
  taxNumber: import_zod.z.string().trim().regex(/^\d{0,20}$/, "\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0636\u0631\u064A\u0628\u064A: \u0623\u0631\u0642\u0627\u0645 \u0641\u0642\u0637").nullish().transform((v) => v || null),
  /** National e-invoicing: what is sent for this company's invoices. */
  einvoiceMode: import_zod.z.enum(["PATIENT_SHARE", "FULL_TO_PATIENT", "PATIENT_AND_COMPANY", "NONE"]).default("NONE"),
  isActive: import_zod.z.boolean().default(true),
  notes: (0, import_http.nullableStr)(1e3),
  /** Its receivable account in the books (users holding the accounting settings permission only). */
  accountId: import_zod.z.string().uuid().nullable().optional()
});
insuranceRouter.get(
  "/companies",
  (0, import_auth.requireAnyPerm)("insurance.view", "insurance.create", "insurance.update", "invoices.create", "queue.manage"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ active: import_zod.z.enum(["true", "false"]).optional() }), req.query);
    const companies = await import_prisma.prisma.insuranceCompany.findMany({
      where: q.active === "true" ? { isActive: true } : {},
      orderBy: { nameAr: "asc" },
      include: {
        contracts: { orderBy: { name: "asc" }, select: { id: true, name: true, contractNumber: true, isActive: true, startDate: true, endDate: true, coveragePercent: true, annualLimit: true } },
        _count: { select: { memberships: { where: { deletedAt: null } }, claims: true } }
      }
    });
    const outstanding = await import_prisma.prisma.insuranceClaim.groupBy({ by: ["companyId"], where: { status: { not: "CANCELLED" } }, _sum: { outstandingAmount: true } });
    res.json(companies.map((c) => ({ ...c, outstanding: (0, import_money.D)(outstanding.find((o) => o.companyId === c.id)?._sum.outstandingAmount).add(c.openingBalance).toNumber() })));
  })
);
insuranceRouter.get(
  "/companies/:id",
  (0, import_auth.requirePerm)("insurance.view"),
  (0, import_http.ah)(async (req, res) => {
    const c = await import_prisma.prisma.insuranceCompany.findUnique({
      where: { id: req.params.id },
      include: { contracts: { orderBy: { name: "asc" }, include: { rules: { include: { service: { select: { id: true, name: true, code: true, category: true, price: true } } } }, _count: { select: { memberships: { where: { deletedAt: null } } } } } } }
    });
    if (!c) throw (0, import_errors.notFound)("\u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    res.json(c);
  })
);
insuranceRouter.post(
  "/companies",
  (0, import_auth.requirePerm)("insurance.company.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { accountId, ...body } = (0, import_validate.parse)(companyBody, req.body);
    const c = await import_prisma.prisma.$transaction(async (tx) => {
      const code = body.code || `IC-${(0, import_counters.pad)(await (0, import_counters.nextCounter)(tx, "insurance-company"), 3)}`;
      if (await tx.insuranceCompany.findUnique({ where: { code } })) throw (0, import_errors.badRequest)("\u0631\u0645\u0632 \u0627\u0644\u0634\u0631\u0643\u0629 \u0645\u0633\u062A\u062E\u062F\u0645");
      const created = await tx.insuranceCompany.create({ data: { ...body, code } });
      if (accountId !== void 0 && (0, import_context.can)(req.ctx, "accounting.settings")) await (0, import_link.setMapping)(tx, "insuranceAccounts", created.id, accountId).catch((e) => {
        throw (0, import_errors.badRequest)(e.message);
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.company.create", entityType: "insurance_company", entityId: created.id, summary: `\u0625\u0636\u0627\u0641\u0629 \u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 ${created.nameAr}`, after: created });
      return created;
    });
    await import_prisma.prisma.$transaction((tx) => (0, import_link.ensureInsuranceAccounts)(tx)).catch((e) => console.error("[insurance accounts]", e));
    res.status(201).json(c);
  })
);
insuranceRouter.put(
  "/companies/:id",
  (0, import_auth.requirePerm)("insurance.company.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { accountId, ...body } = (0, import_validate.parse)(companyBody, req.body);
    let remapped = false;
    const c = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.insuranceCompany.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      const code = body.code || before.code;
      if (code !== before.code && await tx.insuranceCompany.findUnique({ where: { code } })) throw (0, import_errors.badRequest)("\u0631\u0645\u0632 \u0627\u0644\u0634\u0631\u0643\u0629 \u0645\u0633\u062A\u062E\u062F\u0645");
      const updated = await tx.insuranceCompany.update({ where: { id: before.id }, data: { ...body, code } });
      if (accountId !== void 0 && (0, import_context.can)(req.ctx, "accounting.settings")) remapped = await (0, import_link.setMapping)(tx, "insuranceAccounts", before.id, accountId).catch((e) => {
        throw (0, import_errors.badRequest)(e.message);
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.company.update", entityType: "insurance_company", entityId: before.id, summary: `\u062A\u0639\u062F\u064A\u0644 \u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 ${updated.nameAr}`, before, after: updated });
      return updated;
    });
    if (remapped) await (0, import_link.retryFailed)().catch((e) => console.error("[accounting link]", e));
    res.json(c);
  })
);
const ruleSchema = import_zod.z.object({
  serviceId: import_zod.z.string().uuid().nullable().optional(),
  category: import_zod.z.nativeEnum(import_client.ServiceCategory).nullable().optional(),
  covered: import_zod.z.boolean().default(true),
  coveragePercent: optPct.optional(),
  patientFixed: optMoney.optional(),
  maxAmount: optMoney.optional(),
  price: optMoney.optional(),
  requiresApproval: import_zod.z.boolean().default(false),
  requiresReport: import_zod.z.boolean().default(false),
  notes: (0, import_http.nullableStr)(300)
}).refine((r) => !!r.serviceId !== !!r.category, "\u0643\u0644 \u0642\u0627\u0639\u062F\u0629 \u062A\u062E\u0635 \u062E\u062F\u0645\u0629 \u0648\u0627\u062D\u062F\u0629 \u0623\u0648 \u062A\u0635\u0646\u064A\u0641\u0627\u064B \u0648\u0627\u062D\u062F\u0627\u064B");
const contractBody = import_zod.z.object({
  name: import_zod.z.string().trim().min(2, "\u0627\u0633\u0645 \u0627\u0644\u0639\u0642\u062F / \u0627\u0644\u0628\u0631\u0646\u0627\u0645\u062C \u0645\u0637\u0644\u0648\u0628").max(150),
  contractNumber: (0, import_http.nullableStr)(60),
  startDate: dateOnlyOpt,
  endDate: dateOnlyOpt,
  isActive: import_zod.z.boolean().default(true),
  terms: (0, import_http.nullableStr)(4e3),
  coveragePercent: pct.default(80),
  annualLimit: optMoney.optional(),
  coveredServices: (0, import_http.nullableStr)(2e3),
  excludedServices: (0, import_http.nullableStr)(2e3),
  notes: (0, import_http.nullableStr)(1e3),
  rules: import_zod.z.array(ruleSchema).max(500).default([])
}).refine((c) => !c.startDate || !c.endDate || c.endDate >= c.startDate, { message: "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0646\u0647\u0627\u064A\u0629 \u0642\u0628\u0644 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0628\u062F\u0627\u064A\u0629", path: ["endDate"] });
function checkRules(rules) {
  const keys = rules.map((r) => r.serviceId ?? `cat:${r.category}`);
  if (new Set(keys).size !== keys.length) throw (0, import_errors.badRequest)("\u062A\u0648\u062C\u062F \u0642\u0627\u0639\u062F\u0629 \u062A\u063A\u0637\u064A\u0629 \u0645\u0643\u0631\u0631\u0629 \u0644\u0646\u0641\u0633 \u0627\u0644\u062E\u062F\u0645\u0629 \u0623\u0648 \u0627\u0644\u062A\u0635\u0646\u064A\u0641");
}
const contractInclude = { rules: { include: { service: { select: { id: true, name: true, code: true, category: true, price: true } } } }, company: { select: { id: true, nameAr: true } } };
insuranceRouter.get(
  "/contracts/:id",
  (0, import_auth.requireAnyPerm)("insurance.view", "insurance.contract.manage"),
  (0, import_http.ah)(async (req, res) => {
    const c = await import_prisma.prisma.insuranceContract.findUnique({ where: { id: req.params.id }, include: contractInclude });
    if (!c) throw (0, import_errors.notFound)("\u0627\u0644\u0639\u0642\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    res.json(c);
  })
);
insuranceRouter.post(
  "/companies/:id/contracts",
  (0, import_auth.requirePerm)("insurance.contract.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { rules, ...body } = (0, import_validate.parse)(contractBody, req.body);
    checkRules(rules);
    const c = await import_prisma.prisma.$transaction(async (tx) => {
      const company = await tx.insuranceCompany.findUnique({ where: { id: req.params.id } });
      if (!company) throw (0, import_errors.notFound)("\u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
      const created = await tx.insuranceContract.create({ data: { ...body, companyId: company.id, rules: { create: rules } }, include: contractInclude });
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.contract.create", entityType: "insurance_contract", entityId: created.id, summary: `\u0639\u0642\u062F \u062C\u062F\u064A\u062F "${created.name}" \u0644\u0634\u0631\u0643\u0629 ${company.nameAr}`, after: { ...body, rules } });
      return created;
    });
    res.status(201).json(c);
  })
);
insuranceRouter.put(
  "/contracts/:id",
  (0, import_auth.requirePerm)("insurance.contract.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { rules, ...body } = (0, import_validate.parse)(contractBody, req.body);
    checkRules(rules);
    const c = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.insuranceContract.findUnique({ where: { id: req.params.id }, include: { rules: true } });
      if (!before) throw (0, import_errors.notFound)();
      await tx.insuranceCoverageRule.deleteMany({ where: { contractId: before.id } });
      const updated = await tx.insuranceContract.update({ where: { id: before.id }, data: { ...body, rules: { create: rules } }, include: contractInclude });
      const plain = (r) => ({ target: r.serviceId ?? r.category, covered: r.covered, pct: r.coveragePercent == null ? null : Number(r.coveragePercent), fixed: r.patientFixed == null ? null : Number(r.patientFixed), max: r.maxAmount == null ? null : Number(r.maxAmount), price: r.price == null ? null : Number(r.price), approval: r.requiresApproval });
      const { rules: oldRules, ...oldContract } = before;
      await (0, import_audit.audit)(tx, req.ctx, {
        action: "insurance.contract.update",
        entityType: "insurance_contract",
        entityId: before.id,
        summary: `\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0639\u0642\u062F "${updated.name}" (${rules.length} \u0642\u0627\u0639\u062F\u0629 \u062A\u063A\u0637\u064A\u0629)`,
        before: { ...oldContract, rules: oldRules.map(plain) },
        after: { ...body, rules: rules.map(plain) }
      });
      return updated;
    });
    res.json(c);
  })
);
const membershipBody = import_zod.z.object({
  contractId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0639\u0642\u062F / \u0627\u0644\u0628\u0631\u0646\u0627\u0645\u062C"),
  priority: import_zod.z.nativeEnum(import_client.InsurancePriority).default("PRIMARY"),
  cardNumber: (0, import_http.nullableStr)(60),
  policyNumber: (0, import_http.nullableStr)(60),
  memberId: import_zod.z.string().trim().min(1, "\u0631\u0642\u0645 \u0627\u0644\u0639\u0636\u0648\u064A\u0629 \u0645\u0637\u0644\u0648\u0628").max(60),
  subscriberName: (0, import_http.nullableStr)(150),
  relation: import_zod.z.enum(["SELF", "SPOUSE", "CHILD", "PARENT", "OTHER"]).default("SELF"),
  startDate: dateOnlyOpt,
  endDate: dateOnlyOpt,
  status: import_zod.z.nativeEnum(import_client.InsuranceStatus).default("ACTIVE"),
  coveragePercent: optPct.optional(),
  annualLimit: optMoney.optional(),
  network: (0, import_http.nullableStr)(120),
  notes: (0, import_http.nullableStr)(1e3)
}).refine((m) => !m.startDate || !m.endDate || m.endDate >= m.startDate, { message: "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0627\u0646\u062A\u0647\u0627\u0621 \u0642\u0628\u0644 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0628\u062F\u0627\u064A\u0629", path: ["endDate"] });
async function patientInsuranceSummary(patientId) {
  const today = (0, import_dates.dateOnly)();
  const [patient, memberships] = await Promise.all([
    import_prisma.prisma.patient.findFirst({ where: { id: patientId, deletedAt: null }, select: { id: true, fullName: true, payerType: true } }),
    import_prisma.prisma.patientInsurance.findMany({
      where: { patientId, deletedAt: null },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
      include: {
        company: { select: { id: true, nameAr: true, nameEn: true, isActive: true } },
        contract: { select: { id: true, name: true, contractNumber: true, coveragePercent: true, annualLimit: true, isActive: true, endDate: true, coveredServices: true, excludedServices: true } },
        attachments: { where: { deletedAt: null }, select: { id: true, fileName: true, mimeType: true, description: true, createdAt: true } }
      }
    })
  ]);
  if (!patient) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const verifierIds = memberships.map((m) => m.verifiedById).filter(Boolean);
  const verifiers = await import_prisma.prisma.user.findMany({ where: { id: { in: verifierIds } }, select: { id: true, fullName: true } });
  const items = await Promise.all(memberships.map(async (m) => {
    const [usage, lastClaim, lastVisit] = await Promise.all([
      (0, import_coverage.annualUsage)(import_prisma.prisma, m),
      import_prisma.prisma.insuranceClaim.findFirst({ where: { patientInsuranceId: m.id }, orderBy: { createdAt: "desc" }, select: { id: true, claimNumber: true, status: true, insuranceAmount: true, createdAt: true } }),
      import_prisma.prisma.visit.findFirst({ where: { patientInsuranceId: m.id, status: { not: "CANCELLED" } }, orderBy: { arrivedAt: "desc" }, select: { id: true, visitNumber: true, arrivedAt: true } })
    ]);
    const coverage = (0, import_money.D)(m.coveragePercent ?? m.contract.coveragePercent);
    return {
      ...m,
      effectiveStatus: (0, import_coverage.effectiveStatus)(m, today),
      daysToExpiry: (0, import_coverage.daysToExpiry)(m.endDate, today),
      // Stored overrides (null → the contract's values), for editing.
      ownCoveragePercent: m.coveragePercent,
      ownAnnualLimit: m.annualLimit,
      coveragePercent: coverage.toNumber(),
      patientPercent: (0, import_money.D)(100).sub(coverage).toNumber(),
      annualLimit: usage.limit,
      used: usage.used,
      remaining: usage.remaining,
      periodStart: usage.periodStart,
      lastClaim,
      lastVisit,
      verifiedByName: verifiers.find((u) => u.id === m.verifiedById)?.fullName ?? null
    };
  }));
  const primary = items.find((m) => m.priority === "PRIMARY") ?? null;
  return { patientId: patient.id, payerType: patient.payerType, memberships: items, primary, active: items.find((m) => m.effectiveStatus === "ACTIVE") ?? null };
}
insuranceRouter.get(
  "/patients/:patientId",
  (0, import_auth.requireAnyPerm)("insurance.view", "insurance.create", "insurance.update"),
  (0, import_http.ah)(async (req, res) => res.json(await patientInsuranceSummary(req.params.patientId)))
);
insuranceRouter.put(
  "/patients/:patientId/payer-type",
  (0, import_auth.requirePerm)("insurance.update"),
  (0, import_http.ah)(async (req, res) => {
    const { payerType } = (0, import_validate.parse)(import_zod.z.object({ payerType: import_zod.z.nativeEnum(import_client.PayerType) }), req.body);
    await import_prisma.prisma.$transaction(async (tx) => {
      const p = await tx.patient.findFirst({ where: { id: req.params.patientId, deletedAt: null } });
      if (!p) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      await tx.patient.update({ where: { id: p.id }, data: { payerType } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.patient.payer_type", entityType: "patient", entityId: p.id, summary: `\u062D\u0627\u0644\u0629 \u0627\u0644\u062F\u0641\u0639 \u0644\u0644\u0645\u0631\u064A\u0636 ${p.fullName}`, before: { payerType: p.payerType }, after: { payerType } });
    });
    res.json(await patientInsuranceSummary(req.params.patientId));
  })
);
async function keepSinglePrimary(tx, patientId, keepId) {
  await tx.patientInsurance.updateMany({ where: { patientId, deletedAt: null, priority: "PRIMARY", id: { not: keepId } }, data: { priority: "SECONDARY" } });
}
insuranceRouter.post(
  "/patients/:patientId/memberships",
  (0, import_auth.requirePerm)("insurance.create"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(membershipBody, req.body);
    await import_prisma.prisma.$transaction(async (tx) => {
      const p = await tx.patient.findFirst({ where: { id: req.params.patientId, deletedAt: null } });
      if (!p) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      const contract = await tx.insuranceContract.findUnique({ where: { id: body.contractId }, include: { company: true } });
      if (!contract) throw (0, import_errors.badRequest)("\u0627\u0644\u0639\u0642\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      const count = await tx.patientInsurance.count({ where: { patientId: p.id, deletedAt: null } });
      const m = await tx.patientInsurance.create({ data: { ...body, priority: count === 0 ? "PRIMARY" : body.priority, patientId: p.id, companyId: contract.companyId, createdById: req.ctx.userId } });
      if (m.priority === "PRIMARY") await keepSinglePrimary(tx, p.id, m.id);
      if (p.payerType === "SELF_PAY") await tx.patient.update({ where: { id: p.id }, data: { payerType: "INSURANCE" } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.membership.create", entityType: "patient_insurance", entityId: m.id, summary: `\u0625\u0636\u0627\u0641\u0629 \u062A\u0623\u0645\u064A\u0646 ${contract.company.nameAr} (${contract.name}) \u0644\u0644\u0645\u0631\u064A\u0636 ${p.fullName} \u2014 \u0639\u0636\u0648\u064A\u0629 ${m.memberId}`, after: m });
    });
    res.status(201).json(await patientInsuranceSummary(req.params.patientId));
  })
);
insuranceRouter.put(
  "/memberships/:id",
  (0, import_auth.requirePerm)("insurance.update"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(membershipBody, req.body);
    const patientId = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.patientInsurance.findFirst({ where: { id: req.params.id, deletedAt: null } });
      if (!before) throw (0, import_errors.notFound)("\u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      const contract = await tx.insuranceContract.findUnique({ where: { id: body.contractId } });
      if (!contract) throw (0, import_errors.badRequest)("\u0627\u0644\u0639\u0642\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      const m = await tx.patientInsurance.update({ where: { id: before.id }, data: { ...body, companyId: contract.companyId } });
      if (m.priority === "PRIMARY") await keepSinglePrimary(tx, m.patientId, m.id);
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.membership.update", entityType: "patient_insurance", entityId: m.id, summary: `\u062A\u0639\u062F\u064A\u0644 \u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0645\u0631\u064A\u0636 (\u0639\u0636\u0648\u064A\u0629 ${m.memberId})`, before, after: m });
      return m.patientId;
    });
    res.json(await patientInsuranceSummary(patientId));
  })
);
insuranceRouter.post(
  "/memberships/:id/verify",
  (0, import_auth.requirePerm)("insurance.verify"),
  (0, import_http.ah)(async (req, res) => {
    const { notes } = (0, import_validate.parse)(import_zod.z.object({ notes: (0, import_http.nullableStr)(300) }), req.body);
    const m = await import_prisma.prisma.patientInsurance.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!m) throw (0, import_errors.notFound)("\u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    let problem = null;
    try {
      await (0, import_coverage.usableMembership)(import_prisma.prisma, m.patientId, m.id);
    } catch (e) {
      problem = e.message;
    }
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.patientInsurance.update({ where: { id: m.id }, data: { verifiedAt: /* @__PURE__ */ new Date(), verifiedById: req.ctx.userId } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.membership.verify", entityType: "patient_insurance", entityId: m.id, summary: `\u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 (\u0639\u0636\u0648\u064A\u0629 ${m.memberId}): ${problem ?? "\u0633\u0627\u0631\u064A"}${notes ? ` \u2014 ${notes}` : ""}` });
    });
    res.json({ valid: !problem, problem, summary: await patientInsuranceSummary(m.patientId) });
  })
);
insuranceRouter.delete(
  "/memberships/:id",
  (0, import_auth.requirePerm)("insurance.delete"),
  (0, import_http.ah)(async (req, res) => {
    const patientId = await import_prisma.prisma.$transaction(async (tx) => {
      const m = await tx.patientInsurance.findFirst({ where: { id: req.params.id, deletedAt: null } });
      if (!m) throw (0, import_errors.notFound)("\u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      await tx.patientInsurance.update({ where: { id: m.id }, data: { deletedAt: /* @__PURE__ */ new Date() } });
      if (m.priority === "PRIMARY") {
        const next = await tx.patientInsurance.findFirst({ where: { patientId: m.patientId, deletedAt: null }, orderBy: { createdAt: "asc" } });
        if (next) await tx.patientInsurance.update({ where: { id: next.id }, data: { priority: "PRIMARY" } });
      }
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.membership.archive", entityType: "patient_insurance", entityId: m.id, summary: `\u0623\u0631\u0634\u0641\u0629 \u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0645\u0631\u064A\u0636 (\u0639\u0636\u0648\u064A\u0629 ${m.memberId}). \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0627\u062A \u0627\u0644\u0633\u0627\u0628\u0642\u0629 \u062A\u0628\u0642\u0649 \u0643\u0645\u0627 \u0647\u064A`, before: m });
      return m.patientId;
    });
    res.json(await patientInsuranceSummary(patientId));
  })
);
insuranceRouter.get(
  "/alerts",
  (0, import_auth.requireAnyPerm)("insurance.view", "insurance.update"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ days: import_zod.z.coerce.number().int().min(1).max(120).default(30) }), req.query);
    const today = (0, import_dates.dateOnly)();
    const list = await import_prisma.prisma.patientInsurance.findMany({
      where: { deletedAt: null, status: "ACTIVE", endDate: { not: null, lte: new Date(today.getTime() + q.days * 864e5) } },
      orderBy: { endDate: "asc" },
      take: 200,
      include: { patient: { select: { id: true, fullName: true, phone: true } }, company: { select: { nameAr: true } } }
    });
    res.json(list.map((m) => ({ ...m, effectiveStatus: (0, import_coverage.effectiveStatus)(m, today), daysToExpiry: (0, import_coverage.daysToExpiry)(m.endDate, today) })));
  })
);
const authInclude = {
  patient: { select: { id: true, fullName: true, phone: true, fileNumber: true } },
  company: { select: { id: true, nameAr: true } },
  contract: { select: { id: true, name: true } },
  patientInsurance: { select: { id: true, memberId: true, cardNumber: true } },
  service: { select: { id: true, name: true, code: true, price: true } },
  visit: { select: { id: true, visitNumber: true } },
  _count: { select: { invoiceItems: true } }
};
const authView = (a) => ({
  ...a,
  effectiveStatus: (a.status === "APPROVED" || a.status === "PARTIALLY_APPROVED") && a.validUntil && a.validUntil < (0, import_dates.dateOnly)() ? "EXPIRED" : a.status
});
insuranceRouter.get(
  "/authorizations",
  (0, import_auth.requirePerm)("insurance.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ status: import_zod.z.nativeEnum(import_client.AuthorizationStatus).optional(), patientId: import_zod.z.string().uuid().optional(), visitId: import_zod.z.string().uuid().optional(), companyId: import_zod.z.string().uuid().optional() }), req.query);
    const where = {
      ...q.status && { status: q.status },
      ...q.patientId && { patientId: q.patientId },
      ...q.visitId && { visitId: q.visitId },
      ...q.companyId && { companyId: q.companyId },
      ...q.q && { OR: [{ requestNumber: { contains: q.q, mode: "insensitive" } }, { approvalNumber: { contains: q.q, mode: "insensitive" } }, { patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { patient: { phone: { contains: q.q } } }] }
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.insuranceAuthorization.findMany({ where, include: authInclude, orderBy: { requestedAt: "desc" }, ...(0, import_http.paginate)(q) }),
      import_prisma.prisma.insuranceAuthorization.count({ where })
    ]);
    res.json((0, import_http.paged)(items.map(authView), total, q));
  })
);
const authBody = import_zod.z.object({
  patientInsuranceId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0645\u0631\u064A\u0636"),
  visitId: import_zod.z.string().uuid().nullable().optional(),
  serviceId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062E\u062F\u0645\u0629"),
  quantity: import_zod.z.coerce.number().positive().max(1e3).default(1),
  diagnosis: (0, import_http.nullableStr)(500),
  reason: (0, import_http.nullableStr)(1e3),
  medicalReportId: import_zod.z.string().uuid().nullable().optional(),
  notes: (0, import_http.nullableStr)(1e3)
});
const decisionBody = import_zod.z.object({
  status: import_zod.z.enum(["APPROVED", "PARTIALLY_APPROVED", "REJECTED"]),
  approvalNumber: (0, import_http.nullableStr)(60),
  approvedQuantity: import_zod.z.preprocess((v) => v === "" ? null : v, import_zod.z.coerce.number().positive().nullable().optional()),
  approvedAmount: optMoney.optional(),
  validUntil: dateOnlyOpt,
  rejectReason: (0, import_http.nullableStr)(500),
  notes: (0, import_http.nullableStr)(1e3)
}).refine((d) => d.status !== "REJECTED" || !!d.rejectReason, { message: "\u0627\u0630\u0643\u0631 \u0633\u0628\u0628 \u0627\u0644\u0631\u0641\u0636", path: ["rejectReason"] }).refine((d) => d.status === "REJECTED" || !!d.approvalNumber, { message: "\u0631\u0642\u0645 \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 \u0645\u0646 \u0627\u0644\u0634\u0631\u0643\u0629 \u0645\u0637\u0644\u0648\u0628", path: ["approvalNumber"] });
async function decide(tx, ctx, id, d) {
  const before = await tx.insuranceAuthorization.findUnique({ where: { id } });
  if (!before) throw (0, import_errors.notFound)();
  if (["CANCELLED"].includes(before.status)) throw (0, import_errors.badRequest)("\u0627\u0644\u0637\u0644\u0628 \u0645\u0644\u063A\u0649");
  const a = await tx.insuranceAuthorization.update({
    where: { id },
    data: {
      status: d.status,
      approvalNumber: d.approvalNumber ?? null,
      approvedQuantity: d.status === "REJECTED" ? null : d.approvedQuantity ?? before.quantity,
      approvedAmount: d.status === "REJECTED" ? null : d.approvedAmount ?? null,
      validUntil: d.validUntil ?? null,
      rejectReason: d.status === "REJECTED" ? d.rejectReason : null,
      notes: d.notes ?? before.notes,
      decidedAt: /* @__PURE__ */ new Date(),
      decidedById: ctx.userId,
      submittedAt: before.submittedAt ?? /* @__PURE__ */ new Date()
    }
  });
  await (0, import_audit.audit)(tx, ctx, { action: "insurance.authorization.decide", entityType: "insurance_authorization", entityId: id, summary: `\u0631\u062F\u0651 \u0627\u0644\u0634\u0631\u0643\u0629 \u0639\u0644\u0649 \u0627\u0644\u0637\u0644\u0628 ${a.requestNumber}: ${d.status}${d.approvalNumber ? ` (${d.approvalNumber})` : ""}`, before, after: a });
  return a;
}
insuranceRouter.post(
  "/authorizations",
  (0, import_auth.requirePerm)("insurance.authorization.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(authBody.extend({ submit: import_zod.z.boolean().default(false), decision: decisionBody.nullable().optional() }), req.body);
    const id = await import_prisma.prisma.$transaction(async (tx) => {
      const pi = await tx.patientInsurance.findFirst({ where: { id: body.patientInsuranceId, deletedAt: null } });
      if (!pi) throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      await (0, import_coverage.usableMembership)(tx, pi.patientId, pi.id);
      const service = await tx.service.findFirst({ where: { id: body.serviceId, deletedAt: null } });
      if (!service) throw (0, import_errors.badRequest)("\u0627\u0644\u062E\u062F\u0645\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
      let doctorId = null;
      let diagnosis = body.diagnosis ?? null;
      if (body.visitId) {
        const v = await tx.visit.findUnique({ where: { id: body.visitId }, include: { diagnoses: { where: { deletedAt: null } } } });
        if (!v || v.patientId !== pi.patientId) throw (0, import_errors.badRequest)("\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0644\u0627 \u062A\u062E\u0635 \u0647\u0630\u0627 \u0627\u0644\u0645\u0631\u064A\u0636");
        doctorId = v.doctorId;
        diagnosis = diagnosis ?? (v.diagnoses.map((d) => [d.icd10Code, d.description].filter(Boolean).join(" \u2014 ")).join("\u061B ") || null);
      }
      const n = await (0, import_counters.nextCounter)(tx, "insurance-authorization");
      const a = await tx.insuranceAuthorization.create({
        data: {
          requestNumber: `PA-${(0, import_counters.pad)(n, 6)}`,
          patientId: pi.patientId,
          patientInsuranceId: pi.id,
          companyId: pi.companyId,
          contractId: pi.contractId,
          visitId: body.visitId ?? null,
          doctorId,
          serviceId: service.id,
          quantity: body.quantity,
          diagnosis,
          reason: body.reason ?? null,
          medicalReportId: body.medicalReportId ?? null,
          notes: body.notes ?? null,
          createdById: req.ctx.userId,
          status: body.submit || body.decision ? "SUBMITTED" : "PENDING",
          submittedAt: body.submit || body.decision ? /* @__PURE__ */ new Date() : null
        }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.authorization.create", entityType: "insurance_authorization", entityId: a.id, summary: `\u0637\u0644\u0628 \u0645\u0648\u0627\u0641\u0642\u0629 \u0645\u0633\u0628\u0642\u0629 ${a.requestNumber} \u0644\u062E\u062F\u0645\u0629 ${service.name}`, after: a });
      if (body.decision) await decide(tx, req.ctx, a.id, body.decision);
      return a.id;
    });
    res.status(201).json(authView(await import_prisma.prisma.insuranceAuthorization.findUniqueOrThrow({ where: { id }, include: authInclude })));
  })
);
insuranceRouter.post(
  "/authorizations/:id/submit",
  (0, import_auth.requirePerm)("insurance.authorization.manage"),
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.$transaction(async (tx) => {
      const a = await tx.insuranceAuthorization.findUnique({ where: { id: req.params.id } });
      if (!a) throw (0, import_errors.notFound)();
      if (a.status !== "PENDING") throw (0, import_errors.badRequest)("\u0627\u0644\u0637\u0644\u0628 \u0623\u064F\u0631\u0633\u0644 \u0645\u0633\u0628\u0642\u0627\u064B");
      await tx.insuranceAuthorization.update({ where: { id: a.id }, data: { status: "SUBMITTED", submittedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.authorization.submit", entityType: "insurance_authorization", entityId: a.id, summary: `\u0625\u0631\u0633\u0627\u0644 \u0637\u0644\u0628 \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 ${a.requestNumber}` });
    });
    res.json(authView(await import_prisma.prisma.insuranceAuthorization.findUniqueOrThrow({ where: { id: req.params.id }, include: authInclude })));
  })
);
insuranceRouter.post(
  "/authorizations/:id/decide",
  (0, import_auth.requirePerm)("insurance.authorization.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(decisionBody, req.body);
    await import_prisma.prisma.$transaction((tx) => decide(tx, req.ctx, req.params.id, body));
    res.json(authView(await import_prisma.prisma.insuranceAuthorization.findUniqueOrThrow({ where: { id: req.params.id }, include: authInclude })));
  })
);
insuranceRouter.post(
  "/authorizations/:id/cancel",
  (0, import_auth.requirePerm)("insurance.authorization.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(3, "\u0627\u0630\u0643\u0631 \u0627\u0644\u0633\u0628\u0628").max(300) }), req.body);
    await import_prisma.prisma.$transaction(async (tx) => {
      const a = await tx.insuranceAuthorization.findUnique({ where: { id: req.params.id }, include: { _count: { select: { invoiceItems: { where: { invoice: { status: { not: "CANCELLED" } } } } } } } });
      if (!a) throw (0, import_errors.notFound)();
      if (a._count.invoiceItems) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 \u0645\u0633\u062A\u062E\u062F\u0645\u0629 \u0641\u064A \u0641\u0627\u062A\u0648\u0631\u0629 \u0648\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0624\u0647\u0627");
      await tx.insuranceAuthorization.update({ where: { id: a.id }, data: { status: "CANCELLED", notes: [a.notes, `\u0625\u0644\u063A\u0627\u0621: ${reason}`].filter(Boolean).join("\n") } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "insurance.authorization.cancel", entityType: "insurance_authorization", entityId: a.id, summary: `\u0625\u0644\u063A\u0627\u0621 \u0637\u0644\u0628 \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 ${a.requestNumber}: ${reason}`, before: { status: a.status }, after: { status: "CANCELLED" } });
    });
    res.json(authView(await import_prisma.prisma.insuranceAuthorization.findUniqueOrThrow({ where: { id: req.params.id }, include: authInclude })));
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  insuranceRouter,
  patientInsuranceSummary
});
