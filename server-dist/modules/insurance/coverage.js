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
var coverage_exports = {};
__export(coverage_exports, {
  annualUsage: () => annualUsage,
  computeCoverage: () => computeCoverage,
  contractPrice: () => contractPrice,
  daysToExpiry: () => daysToExpiry,
  defaultMembership: () => defaultMembership,
  effectiveStatus: () => effectiveStatus,
  policyYearStart: () => policyYearStart,
  resolveVisitPayer: () => resolveVisitPayer,
  rulesFor: () => rulesFor,
  usableMembership: () => usableMembership
});
module.exports = __toCommonJS(coverage_exports);
var import_client = require("@prisma/client");
var import_context = require("../../auth/context");
var import_errors = require("../../lib/errors");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
function effectiveStatus(m, today = (0, import_dates.dateOnly)()) {
  if (m.deletedAt) return "ARCHIVED";
  if (m.status === "SUSPENDED") return "SUSPENDED";
  if (m.status === "EXPIRED" || m.endDate && m.endDate < today) return "EXPIRED";
  if (m.startDate && m.startDate > today) return "NOT_STARTED";
  return "ACTIVE";
}
const daysToExpiry = (endDate, today = (0, import_dates.dateOnly)()) => endDate ? Math.round((endDate.getTime() - today.getTime()) / 864e5) : null;
const STATUS_MSG = {
  EXPIRED: "\u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0645\u0631\u064A\u0636 \u0645\u0646\u062A\u0647\u064A \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0629",
  SUSPENDED: "\u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0645\u0631\u064A\u0636 \u0645\u0648\u0642\u0648\u0641",
  NOT_STARTED: "\u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0645\u0631\u064A\u0636 \u0644\u0645 \u064A\u0628\u062F\u0623 \u0628\u0639\u062F",
  ARCHIVED: "\u0647\u0630\u0627 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u0645\u0624\u0631\u0634\u0641"
};
const membershipInclude = { contract: { include: { rules: true, company: true } } };
async function usableMembership(db, patientId, membershipId) {
  const m = await db.patientInsurance.findFirst({ where: { id: membershipId, patientId }, include: membershipInclude });
  if (!m) throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0645\u062D\u062F\u062F \u0644\u0627 \u064A\u062E\u0635 \u0647\u0630\u0627 \u0627\u0644\u0645\u0631\u064A\u0636");
  const st = effectiveStatus(m);
  if (st !== "ACTIVE") throw (0, import_errors.badRequest)(`${STATUS_MSG[st]}${m.endDate && st === "EXPIRED" ? ` (\u0627\u0646\u062A\u0647\u0649 ${(0, import_dates.dateOnlyStr)(m.endDate)})` : ""}. \u062D\u062F\u0651\u062B \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u0623\u0648 \u0627\u062E\u062A\u0631 \u0627\u0644\u062F\u0641\u0639 \u0627\u0644\u0646\u0642\u062F\u064A`);
  const today = (0, import_dates.dateOnly)();
  const c = m.contract;
  if (!c.company.isActive) throw (0, import_errors.badRequest)(`\u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 "${c.company.nameAr}" \u063A\u064A\u0631 \u0641\u0639\u0627\u0644\u0629`);
  if (!c.isActive || c.endDate && c.endDate < today || c.startDate && c.startDate > today) throw (0, import_errors.badRequest)(`\u0639\u0642\u062F \u0627\u0644\u062A\u0623\u0645\u064A\u0646 "${c.name}" \u063A\u064A\u0631 \u0633\u0627\u0631\u064A`);
  return m;
}
async function defaultMembership(db, patientId) {
  const list = await db.patientInsurance.findMany({ where: { patientId, deletedAt: null }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }] });
  return list.find((m) => effectiveStatus(m) === "ACTIVE") ?? null;
}
function policyYearStart(startDate, today = (0, import_dates.dateOnly)()) {
  const y = today.getUTCFullYear();
  if (!startDate) return new Date(Date.UTC(y, 0, 1));
  let s = new Date(Date.UTC(y, startDate.getUTCMonth(), startDate.getUTCDate()));
  if (s > today) s = new Date(Date.UTC(y - 1, startDate.getUTCMonth(), startDate.getUTCDate()));
  return s < startDate ? startDate : s;
}
async function annualUsage(db, m) {
  const limit = m.annualLimit ?? m.contract.annualLimit;
  const from = policyYearStart(m.startDate);
  const agg = await db.insuranceClaim.aggregate({
    where: { patientInsuranceId: m.id, status: { not: "CANCELLED" }, createdAt: { gte: from } },
    _sum: { insuranceAmount: true, rejectedAmount: true, transferredAmount: true, writtenOffAmount: true }
  });
  const s = agg._sum;
  const used = import_client.Prisma.Decimal.max((0, import_money.D)(s.insuranceAmount).sub((0, import_money.D)(s.rejectedAmount)).sub((0, import_money.D)(s.transferredAmount)).sub((0, import_money.D)(s.writtenOffAmount)), 0);
  return { limit, used, remaining: limit ? import_client.Prisma.Decimal.max((0, import_money.D)(limit).sub(used), 0) : null, periodStart: from, periodEnd: (0, import_dates.addDays)(from, 365) };
}
const rulesFor = (rules, s) => ({
  service: rules.find((r) => r.serviceId === s.id),
  category: rules.find((r) => !r.serviceId && r.category === s.category)
});
const contractPrice = (rules, s) => (0, import_money.D)(rulesFor(rules, s).service?.price ?? s.price);
async function computeCoverage(tx, ctx, m, lines, opts) {
  const today = (0, import_dates.dateOnly)();
  const warnings = [];
  const memberPercent = m.coveragePercent;
  const out = [];
  const authUse = /* @__PURE__ */ new Map();
  for (const l of lines) {
    const s = l.service;
    const { service: sr, category: cr } = rulesFor(m.contract.rules, s);
    const rule = sr ?? cr;
    const requiresApproval = Boolean(sr?.requiresApproval || cr?.requiresApproval || s.insRequiresApproval);
    const requiresReport = Boolean(sr?.requiresReport || cr?.requiresReport || s.insRequiresReport);
    let note = null;
    let percent = null;
    let ins = (0, import_money.D)(0);
    const covered = sr ? sr.covered : s.insurable && (cr ? cr.covered : true);
    if (!covered) {
      note = "\u062E\u062F\u0645\u0629 \u063A\u064A\u0631 \u0645\u0634\u0645\u0648\u0644\u0629 \u0628\u0627\u0644\u062A\u0623\u0645\u064A\u0646";
    } else {
      if (rule?.patientFixed != null) {
        ins = import_client.Prisma.Decimal.max(l.lineTotal.sub((0, import_money.r3)((0, import_money.D)(rule.patientFixed).mul(l.quantity))), 0);
        note = `\u064A\u062A\u062D\u0645\u0644 \u0627\u0644\u0645\u0631\u064A\u0636 ${(0, import_money.D)(rule.patientFixed).toNumber()} \u0644\u0643\u0644 \u0648\u062D\u062F\u0629`;
      } else {
        percent = (0, import_money.D)(rule?.coveragePercent ?? memberPercent ?? s.insCoveragePercent ?? m.contract.coveragePercent);
        ins = (0, import_money.r3)(l.lineTotal.mul(percent).div(100));
      }
      const caps = [rule?.maxAmount, s.insMaxAmount].filter((v) => v != null).map((v) => (0, import_money.r3)((0, import_money.D)(v).mul(l.quantity)));
      if (caps.length) {
        const cap = import_client.Prisma.Decimal.min(...caps);
        if (ins.gt(cap)) {
          ins = cap;
          note = `\u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0639\u0644\u0649 \u0644\u062A\u063A\u0637\u064A\u0629 \u0627\u0644\u062E\u062F\u0645\u0629 ${cap.toNumber()}`;
        }
      }
    }
    let authorizationId = null;
    let approvalMissing = false;
    if (covered && requiresApproval) {
      const auths = await tx.insuranceAuthorization.findMany({
        where: {
          patientInsuranceId: m.id,
          serviceId: s.id,
          status: { in: ["APPROVED", "PARTIALLY_APPROVED"] },
          OR: [{ validUntil: null }, { validUntil: { gte: today } }],
          ...opts.visitId ? { AND: [{ OR: [{ visitId: null }, { visitId: opts.visitId }] }] } : {}
        },
        orderBy: { decidedAt: "asc" },
        include: { invoiceItems: { where: { invoice: { status: { not: "CANCELLED" }, ...opts.excludeInvoiceId && { id: { not: opts.excludeInvoiceId } } } }, select: { quantity: true, insuranceShare: true } } }
      });
      for (const a of auths) {
        const used = authUse.get(a.id) ?? {
          qty: a.invoiceItems.reduce((t, i) => t.add(i.quantity), (0, import_money.D)(0)),
          amount: a.invoiceItems.reduce((t, i) => t.add(i.insuranceShare), (0, import_money.D)(0))
        };
        const qtyLeft = (0, import_money.D)(a.approvedQuantity ?? a.quantity).sub(used.qty);
        if (qtyLeft.lt(l.quantity)) continue;
        authorizationId = a.id;
        if (a.approvedAmount != null) {
          const amountLeft = import_client.Prisma.Decimal.max((0, import_money.D)(a.approvedAmount).sub(used.amount), 0);
          if (ins.gt(amountLeft)) {
            ins = amountLeft;
            note = `\u062D\u0633\u0628 \u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u0639\u062A\u0645\u062F \u0641\u064A \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 ${a.approvalNumber ?? a.requestNumber}`;
          }
        }
        authUse.set(a.id, { qty: used.qty.add(l.quantity), amount: used.amount.add(ins) });
        note = note ?? `\u0645\u0648\u0627\u0641\u0642\u0629 ${a.approvalNumber ?? a.requestNumber}`;
        break;
      }
      if (!authorizationId) {
        if (l.overrideApproval) {
          if (!(0, import_context.can)(ctx, "insurance.coverage.override")) throw (0, import_errors.badRequest)(`\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0639\u062A\u0645\u0627\u062F \u062A\u063A\u0637\u064A\u0629 "${s.name}" \u0628\u062F\u0648\u0646 \u0645\u0648\u0627\u0641\u0642\u0629 \u0645\u0633\u0628\u0642\u0629`);
          note = "\u062A\u063A\u0637\u064A\u0629 \u0628\u062F\u0648\u0646 \u0645\u0648\u0627\u0641\u0642\u0629 \u0645\u0633\u0628\u0642\u0629 (\u0627\u0639\u062A\u0645\u0627\u062F \u064A\u062F\u0648\u064A)";
        } else {
          approvalMissing = true;
          ins = (0, import_money.D)(0);
          note = "\u062A\u062D\u062A\u0627\u062C \u0645\u0648\u0627\u0641\u0642\u0629 \u0645\u0633\u0628\u0642\u0629 \u0645\u0646 \u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u2014 \u063A\u064A\u0631 \u0645\u063A\u0637\u0627\u0629 \u062D\u062A\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629";
          warnings.push(`"${s.name}" \u062A\u062D\u062A\u0627\u062C \u0625\u0644\u0649 \u0645\u0648\u0627\u0641\u0642\u0629 \u0645\u0633\u0628\u0642\u0629 \u0645\u0646 \u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646.`);
        }
      }
    }
    if (l.insuranceShare != null && !(0, import_money.D)(l.insuranceShare).eq(ins)) {
      if (!(0, import_context.can)(ctx, "insurance.coverage.override")) throw (0, import_errors.badRequest)(`\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u0639\u062F\u064A\u0644 \u062D\u0635\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u0639\u0644\u0649 "${s.name}"`);
      const v = (0, import_money.r3)(l.insuranceShare);
      if (v.lt(0) || v.gt(l.lineTotal)) throw (0, import_errors.badRequest)(`\u062D\u0635\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u0639\u0644\u0649 "${s.name}" \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0628\u064A\u0646 0 \u0648 ${l.lineTotal.toNumber()}`);
      ins = v;
      percent = l.lineTotal.gt(0) ? (0, import_money.r3)(v.mul(100).div(l.lineTotal)) : null;
      note = "\u062D\u0635\u0629 \u062A\u0623\u0645\u064A\u0646 \u0645\u0639\u062F\u0644\u0629 \u064A\u062F\u0648\u064A\u0627\u064B";
      approvalMissing = false;
    }
    if (requiresReport) warnings.push(`"${s.name}" \u062A\u062A\u0637\u0644\u0628 \u062A\u0642\u0631\u064A\u0631\u0627\u064B \u0637\u0628\u064A\u0627\u064B \u0623\u0648 \u0648\u0635\u0641\u0629 \u0639\u0646\u062F \u062A\u0642\u062F\u064A\u0645 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629.`);
    out.push({ coveragePercent: percent, insuranceShare: ins, patientShare: l.lineTotal.sub(ins), authorizationId, coverageNote: note, requiresApproval, requiresReport, approvalMissing });
  }
  const limit = await annualUsage(tx, m);
  if (limit.remaining) {
    let left = limit.remaining;
    for (const c of out) {
      if (c.insuranceShare.lte(left)) {
        left = left.sub(c.insuranceShare);
        continue;
      }
      const cut = c.insuranceShare.sub(left);
      c.insuranceShare = left;
      c.patientShare = c.patientShare.add(cut);
      c.coverageNote = "\u062A\u0645 \u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u062D\u062F \u0627\u0644\u0633\u0646\u0648\u064A \u0644\u0644\u062A\u063A\u0637\u064A\u0629 \u2014 \u0627\u0644\u0641\u0631\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u0631\u064A\u0636";
      left = (0, import_money.D)(0);
    }
    if (out.some((c) => c.coverageNote?.startsWith("\u062A\u0645 \u062A\u062C\u0627\u0648\u0632"))) warnings.push(`\u062A\u0645 \u0627\u0644\u0648\u0635\u0648\u0644 \u0625\u0644\u0649 \u0627\u0644\u062D\u062F \u0627\u0644\u0633\u0646\u0648\u064A \u0644\u0644\u062A\u063A\u0637\u064A\u0629 (\u0627\u0644\u0645\u062A\u0628\u0642\u064A ${limit.remaining.toNumber()}).`);
  }
  const days = daysToExpiry(m.endDate, today);
  if (days != null && days <= 30) warnings.push(`\u064A\u0646\u062A\u0647\u064A \u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0645\u0631\u064A\u0636 \u062E\u0644\u0627\u0644 ${days} \u064A\u0648\u0645.`);
  return { lines: out, warnings: [...new Set(warnings)], limit };
}
async function resolveVisitPayer(db, patientId, input) {
  const self = { payerType: "SELF_PAY", patientInsuranceId: null, insuranceCompanyId: null, insuranceContractId: null, insuranceMemberId: null };
  if (input.payerType === "SELF_PAY") return self;
  let m = null;
  if (input.patientInsuranceId) m = await usableMembership(db, patientId, input.patientInsuranceId);
  else {
    const d = await defaultMembership(db, patientId);
    if (d) {
      try {
        m = await usableMembership(db, patientId, d.id);
      } catch (e) {
        if (input.payerType === "INSURANCE") throw e;
      }
    } else if (input.payerType === "INSURANCE") throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0623\u0645\u064A\u0646 \u0633\u0627\u0631\u064A \u0644\u0647\u0630\u0627 \u0627\u0644\u0645\u0631\u064A\u0636");
  }
  if (!m) return self;
  return { payerType: "INSURANCE", patientInsuranceId: m.id, insuranceCompanyId: m.companyId, insuranceContractId: m.contractId, insuranceMemberId: m.memberId };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  annualUsage,
  computeCoverage,
  contractPrice,
  daysToExpiry,
  defaultMembership,
  effectiveStatus,
  policyYearStart,
  resolveVisitPayer,
  rulesFor,
  usableMembership
});
