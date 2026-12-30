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
var link_exports = {};
__export(link_exports, {
  EDIT_REVERSAL: () => EDIT_REVERSAL,
  L: () => L,
  REVENUE_DEFAULT: () => REVENUE_DEFAULT,
  ROLES: () => ROLES,
  apply: () => apply,
  enqueue: () => enqueue,
  enqueueInvoicePayments: () => enqueueInvoicePayments,
  ensureInsuranceAccounts: () => ensureInsuranceAccounts,
  kick: () => kick,
  loadMapping: () => loadMapping,
  nonZero: () => nonZero,
  pinMappings: () => pinMappings,
  postDoc: () => postDoc,
  processPending: () => processPending,
  repostSupplier: () => repostSupplier,
  resyncFrom: () => resyncFrom,
  retryFailed: () => retryFailed,
  setMapping: () => setMapping
});
module.exports = __toCommonJS(link_exports);
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_settings = require("../../lib/settings");
var import_dates = require("../../lib/dates");
var import_money = require("../../lib/money");
var import_notify = require("../../lib/notify");
var import_journal = require("./journal");
var import_docs = require("./docs");
var import_visa = require("./visa");
const EDIT_REVERSAL = "\u062A\u0639\u062F\u064A\u0644 \u0641\u0627\u062A\u0648\u0631\u0629";
async function enqueue(tx, kind, sourceId) {
  const sourceKey = `${kind}:${sourceId}`;
  await tx.accountingEvent.upsert({
    where: { sourceKey },
    create: { sourceKey, kind, sourceId },
    update: { status: "PENDING", queuedAt: /* @__PURE__ */ new Date(), lastError: null, note: null }
  });
  kick();
}
async function enqueueInvoicePayments(tx, invoiceId) {
  const ps = await tx.payment.findMany({ where: { invoiceId }, select: { id: true } });
  for (const p of ps) await enqueue(tx, "payment", p.id);
}
let timer = null;
function kick() {
  if (process.env.NODE_ENV === "test" || timer) return;
  timer = setTimeout(() => {
    timer = null;
    processPending().catch((e) => console.error("[accounting link]", e));
  }, 300);
}
const ROLES = [
  "CASH_MAIN",
  "VISA_CLEARING",
  "AR_PATIENTS",
  "AR_INSURANCE",
  "PATIENT_CREDITS",
  "DISCOUNTS_GIVEN",
  "SALES_TAX",
  "AP_SUPPLIERS",
  "INVENTORY",
  "COGS",
  "EXP_MEDICAL_SUPPLIES",
  "EXP_PURCHASES",
  "COUNT_DIFFERENCES",
  "BAD_DEBTS",
  "OPENING_BALANCES",
  "CHEQUES_ON_HAND",
  "CHEQUES_UNDER_COLLECTION",
  "CHEQUES_ISSUED",
  "AR_OTHER",
  "BANK_CHARGES",
  "VISA_FEES",
  "SALARIES",
  "SALARIES_PAYABLE",
  "EMPLOYEE_ADVANCES",
  "DEPRECIATION",
  "ACCUM_DEPRECIATION",
  "GAIN_ON_DISPOSAL",
  "LOSS_ON_DISPOSAL",
  "RETAINED_EARNINGS",
  "EXP_LAB_COST",
  "AP_LAB",
  "SS_PAYABLE",
  "SS_EXPENSE"
];
const ROLE_FALLBACK = { GAIN_ON_DISPOSAL: "REV_OTHER", LOSS_ON_DISPOSAL: "EXP_OTHER", SS_PAYABLE: "OTHER_LIABILITIES", SS_EXPENSE: "SALARIES" };
const REVENUE_DEFAULT = {
  EXAMINATION: "REV_CONSULTATION",
  CONSULTATION: "REV_CONSULTATION",
  PROCEDURE: "REV_SERVICES",
  LAB: "REV_LAB",
  // Radiology and physiotherapy have no account in the starting chart: «إيرادات أخرى» until one is chosen in the settings.
  RADIOLOGY: "REV_OTHER",
  PHYSIOTHERAPY: "REV_OTHER",
  NURSING: "REV_SERVICES",
  MEDICATION: "REV_MEDICATION",
  OTHER: "REV_OTHER"
};
const METHOD_DEFAULT = { CASH: "CASH_MAIN", VISA: "VISA_CLEARING" };
async function insuranceBase(db, cfg) {
  const id = cfg.accountMap.AR_INSURANCE ?? (await db.account.findUnique({ where: { systemKey: "AR_INSURANCE" }, select: { id: true } }))?.id;
  return id ? db.account.findUnique({ where: { id } }) : null;
}
const norm = (s) => s.replace(/[\s\u0640]+/g, " ").replace(/[أإآ]/g, "\u0627").replace(/ة/g, "\u0647").replace(/ى/g, "\u064A").trim().toLowerCase();
async function ensureInsuranceAccounts(db = import_prisma.prisma) {
  const cfg = await (0, import_settings.getSetting)("accounting", db);
  const base = await insuranceBase(db, cfg);
  if (!base?.isGroup) return 0;
  const [companies, children] = await Promise.all([
    db.insuranceCompany.findMany({ select: { id: true, nameAr: true }, orderBy: { code: "asc" } }),
    db.account.findMany({ where: { parentId: base.id } })
  ]);
  const map = { ...cfg.insuranceAccounts };
  const usable = (id) => children.find((a) => a.id === id && !a.isGroup && a.isActive) ?? null;
  const taken = new Set(Object.values(map));
  let added = 0;
  for (const c of companies) {
    if (map[c.id] && (usable(map[c.id]) || await db.account.count({ where: { id: map[c.id], isGroup: false, isActive: true } }))) continue;
    let acc = children.find((a) => !a.isGroup && a.isActive && !taken.has(a.id) && (norm(a.name).includes(norm(c.nameAr)) || norm(c.nameAr).includes(norm(a.name))));
    if (!acc) {
      const nums = children.map((a) => a.code).filter((x) => x.startsWith(base.code) && /^\d+$/.test(x.slice(base.code.length))).map((x) => Number(x.slice(base.code.length)));
      let n = (nums.length ? Math.max(...nums) : 0) + 1, code = "";
      do {
        code = `${base.code}${String(n++).padStart(2, "0")}`;
      } while (await db.account.findUnique({ where: { code } }));
      acc = await db.account.create({ data: { code, name: c.nameAr, type: base.type, nature: base.nature, parentId: base.id, description: "\u062D\u0633\u0627\u0628 \u0630\u0645\u0645 \u0634\u0631\u0643\u0629 \u062A\u0623\u0645\u064A\u0646 (\u0623\u064F\u0646\u0634\u0626 \u062A\u0644\u0642\u0627\u0626\u064A\u0627\u064B)" } });
      children.push(acc);
    }
    map[c.id] = acc.id;
    taken.add(acc.id);
    added++;
  }
  if (added) {
    const value = { ...cfg, insuranceAccounts: map };
    await db.setting.update({ where: { key: "accounting" }, data: { value } });
    await db.auditLog.create({ data: { userName: "\u0627\u0644\u0646\u0638\u0627\u0645", action: "accounting.insurance_accounts", entityType: "setting", entityId: "accounting", summary: `\u0631\u0628\u0637 ${added} \u0634\u0631\u0643\u0629 \u062A\u0623\u0645\u064A\u0646 \u0628\u062D\u0633\u0627\u0628\u0627\u062A \u0641\u0631\u0639\u064A\u0629 \u062A\u062D\u062A \xAB${base.name}\xBB` } });
  }
  return added;
}
async function pinMappings(db = import_prisma.prisma) {
  const cfg = await (0, import_settings.getSetting)("accounting", db);
  if (cfg.mappingPinned) return cfg;
  const keyed = new Map((await db.account.findMany({ where: { systemKey: { not: null } }, select: { id: true, systemKey: true } })).map((a) => [a.systemKey, a.id]));
  const role = (k) => cfg.accountMap[k] ?? keyed.get(k);
  const [methods, cats] = await Promise.all([db.paymentMethod.findMany({ select: { id: true, code: true } }), db.expenseCategory.findMany({ select: { id: true } })]);
  const methodAccounts = { ...cfg.methodAccounts }, expenseAccounts = { ...cfg.expenseAccounts };
  for (const x of methods) {
    const a = methodAccounts[x.id] ?? role(METHOD_DEFAULT[x.code] ?? "EPAY_CLEARING");
    if (a) methodAccounts[x.id] = a;
  }
  for (const x of cats) {
    const a = expenseAccounts[x.id] ?? role("EXP_OTHER");
    if (a) expenseAccounts[x.id] = a;
  }
  const value = { ...cfg, methodAccounts, expenseAccounts, mappingPinned: true };
  await db.setting.upsert({ where: { key: "accounting" }, create: { key: "accounting", value }, update: { value } });
  await db.auditLog.create({ data: { userName: "\u0627\u0644\u0646\u0638\u0627\u0645", action: "accounting.mapping_pinned", entityType: "setting", entityId: "accounting", summary: `\u062A\u062B\u0628\u064A\u062A \u0631\u0628\u0637 ${methods.length} \u0637\u0631\u064A\u0642\u0629 \u062F\u0641\u0639 \u0648${cats.length} \u062A\u0635\u0646\u064A\u0641 \u0645\u0635\u0631\u0648\u0641 \u0639\u0644\u0649 \u062D\u0633\u0627\u0628\u0627\u062A\u0647\u0627 \u0627\u0644\u062D\u0627\u0644\u064A\u0629\u061B \u0623\u064A \u0637\u0631\u064A\u0642\u0629 \u0623\u0648 \u062A\u0635\u0646\u064A\u0641 \u062C\u062F\u064A\u062F \u064A\u062D\u062A\u0627\u062C \u0631\u0628\u0637\u0627\u064B \u0642\u0628\u0644 \u0627\u0644\u062A\u0631\u062D\u064A\u0644` } });
  return value;
}
async function setMapping(db, map, key, accountId) {
  const cfg = await (0, import_settings.getSetting)("accounting", db);
  if (accountId) {
    const a = await db.account.findUnique({ where: { id: accountId } });
    if (!a) throw Object.assign(new Error("\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u062E\u062A\u0627\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F"), { status: 400 });
    if (a.isGroup) throw Object.assign(new Error(`\xAB${a.name}\xBB \u062D\u0633\u0627\u0628 \u0631\u0626\u064A\u0633\u064A\u061B \u0627\u062E\u062A\u0631 \u062D\u0633\u0627\u0628\u0627\u064B \u0641\u0631\u0639\u064A\u0627\u064B`), { status: 400 });
    if (!a.isActive) throw Object.assign(new Error(`\u0627\u0644\u062D\u0633\u0627\u0628 \xAB${a.name}\xBB \u0645\u0648\u0642\u0648\u0641`), { status: 400 });
  }
  const next = { ...cfg[map] };
  if (accountId) next[key] = accountId;
  else delete next[key];
  if (JSON.stringify(next) === JSON.stringify(cfg[map])) return false;
  await db.setting.update({ where: { key: "accounting" }, data: { value: { ...cfg, [map]: next } } });
  return true;
}
async function loadMapping(db = import_prisma.prisma) {
  const cfg = await pinMappings(db);
  const insBase = await insuranceBase(db, cfg);
  const cats = await db.expenseCategory.findMany({ select: { id: true, name: true } });
  const keyed = await db.account.findMany({ where: { systemKey: { not: null } }, select: { id: true, systemKey: true } });
  const byKey = new Map(keyed.map((a) => [a.systemKey, a.id]));
  const methods = await db.paymentMethod.findMany({ select: { id: true, code: true, name: true } });
  const role = (k) => {
    const id = cfg.accountMap[k] ?? byKey.get(k) ?? (ROLE_FALLBACK[k] ? byKey.get(ROLE_FALLBACK[k]) : void 0);
    if (!id) throw new Error(`\u0644\u0645 \u064A\u064F\u062D\u062F\u064E\u0651\u062F \u062D\u0633\u0627\u0628 \u0644\u0644\u062F\u0648\u0631 ${k} \u0641\u064A \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0631\u0628\u0637`);
    return id;
  };
  return {
    cfg,
    role,
    /** The method's own account. A method without one is not posted (no silent default): map it in the settings. */
    method: (methodId) => {
      if (!methodId) return role("CASH_MAIN");
      if (cfg.methodAccounts[methodId]) return cfg.methodAccounts[methodId];
      throw new Error(`\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639 \xAB${methods.find((m) => m.id === methodId)?.name ?? methodId}\xBB \u063A\u064A\u0631 \u0645\u0631\u0628\u0648\u0637\u0629 \u0628\u062D\u0633\u0627\u0628\u061B \u0627\u0631\u0628\u0637\u0647\u0627 \u0645\u0646 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u064A`);
    },
    expense: (categoryId) => {
      if (cfg.expenseAccounts[categoryId]) return cfg.expenseAccounts[categoryId];
      throw new Error(`\u062A\u0635\u0646\u064A\u0641 \u0627\u0644\u0645\u0635\u0631\u0648\u0641 \xAB${cats.find((c) => c.id === categoryId)?.name ?? categoryId}\xBB \u063A\u064A\u0631 \u0645\u0631\u0628\u0648\u0637 \u0628\u062D\u0633\u0627\u0628\u061B \u0627\u0631\u0628\u0637\u0647 \u0645\u0646 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u064A`);
    },
    revenue: (cat) => cfg.revenueAccounts[cat] ?? role(REVENUE_DEFAULT[cat]),
    methodName: (methodId) => methods.find((m) => m.id === methodId)?.name ?? "",
    /** The employee's own current account, if one is set. */
    employee: (userId) => cfg.employeeAccounts[userId] ?? null,
    /** The supplier's own payable account, or «الموردون» when none is set. */
    supplier: (supplierId) => cfg.supplierAccounts[supplierId] ?? role("AP_SUPPLIERS"),
    /** The insurance company's own receivable account (one account for all while «ذمم شركات التأمين» has no sub-accounts). */
    insurer: (companyId) => {
      if (companyId && cfg.insuranceAccounts[companyId]) return cfg.insuranceAccounts[companyId];
      if (!insBase?.isGroup || !companyId) return role("AR_INSURANCE");
      throw new Error(`\u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u0644\u064A\u0633 \u0644\u0647\u0627 \u062D\u0633\u0627\u0628 \u0641\u0631\u0639\u064A \u062A\u062D\u062A \xAB${insBase.name}\xBB\u061B \u062D\u062F\u062F\u0647 \u0641\u064A \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u064A`);
    }
  };
}
const L = (accountId, debit, credit, extra = {}) => ({ accountId, debit: (0, import_money.r3)((0, import_money.D)(debit)), credit: (0, import_money.r3)((0, import_money.D)(credit)), ...extra });
const nonZero = (lines) => lines.filter((l) => (0, import_money.D)(l.debit).gt(0) || (0, import_money.D)(l.credit).gt(0));
async function paymentSplits(db, invoiceId) {
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  const pays = await db.payment.findMany({ where: { invoiceId, voidedAt: null }, orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }] });
  const owed = (0, import_money.D)(inv.patientShare).add(inv.transferredFromInsurance);
  let settled = (0, import_money.D)(0), credit = (0, import_money.D)(0);
  const out = /* @__PURE__ */ new Map();
  for (const p of pays) {
    const a = (0, import_money.D)(p.amount);
    if (p.type === "PAYMENT") {
      const toAR = import_client.Prisma.Decimal.min(a, import_client.Prisma.Decimal.max(owed.sub(settled), 0));
      settled = settled.add(toAR);
      credit = credit.add(a.sub(toAR));
      out.set(p.id, { toAR, toCredit: a.sub(toAR), fromCredit: (0, import_money.D)(0), toAllowance: (0, import_money.D)(0) });
    } else {
      const fromCredit = import_client.Prisma.Decimal.min(a, credit);
      credit = credit.sub(fromCredit);
      out.set(p.id, { toAR: (0, import_money.D)(0), toCredit: (0, import_money.D)(0), fromCredit, toAllowance: a.sub(fromCredit) });
    }
  }
  return out;
}
async function plan(db, kind, id, m) {
  const perpetual = m.cfg.inventoryMethod === "PERPETUAL";
  switch (kind) {
    case "invoice": {
      const inv = await db.invoice.findUnique({ where: { id }, include: { items: true, patient: { select: { fullName: true } }, insuranceCompany: { select: { nameAr: true } } } });
      if (!inv || !inv.issuedAt || inv.status === "DRAFT") return { do: "skip", note: "\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0635\u0627\u062F\u0631\u0629" };
      const patient = { partyType: "PATIENT", partyId: inv.patientId, partyName: inv.patient.fullName };
      const lines = [];
      const byCat = /* @__PURE__ */ new Map();
      for (const it of inv.items) byCat.set(it.category, (byCat.get(it.category) ?? (0, import_money.D)(0)).add((0, import_money.D)(it.unitPrice).mul(it.quantity)));
      for (const [cat, v] of byCat) lines.push(L(m.revenue(cat), 0, v, { doctorId: inv.doctorId, description: "\u0625\u064A\u0631\u0627\u062F \u062E\u062F\u0645\u0627\u062A" }));
      lines.push(L(m.role("DISCOUNTS_GIVEN"), inv.discountTotal, 0, { ...patient, description: "\u062E\u0635\u0645" }));
      lines.push(L(m.role("SALES_TAX"), 0, inv.taxTotal));
      lines.push(L(m.role("AR_PATIENTS"), inv.patientShare, 0, { ...patient, description: "\u062D\u0635\u0629 \u0627\u0644\u0645\u0631\u064A\u0636" }));
      if ((0, import_money.D)(inv.insuranceShare).gt(0)) lines.push(L(m.insurer(inv.insuranceCompanyId), inv.insuranceShare, 0, { partyType: "INSURANCE", partyId: inv.insuranceCompanyId, partyName: inv.insuranceCompany?.nameAr ?? null, description: "\u062D\u0635\u0629 \u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646" }));
      if (perpetual) {
        const sold = await db.inventoryTransaction.findMany({ where: { referenceType: "invoice", referenceId: inv.id, OR: [{ type: "SALE" }, { type: "SALE_REVERSAL", reason: EDIT_REVERSAL }] }, include: { item: { select: { purchasePrice: true } } } });
        const cost = (0, import_money.r3)(sold.reduce((t, s) => t.sub((0, import_money.D)(s.quantity).mul(s.unitCost ?? s.item.purchasePrice)), (0, import_money.D)(0)));
        lines.push(L(m.role("COGS"), cost, 0, { description: "\u062A\u0643\u0644\u0641\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641 \u0627\u0644\u0645\u0628\u0627\u0639\u0629" }), L(m.role("INVENTORY"), 0, cost));
      }
      const real = nonZero(lines);
      if (!real.length) return { do: "skip", note: "\u0641\u0627\u062A\u0648\u0631\u0629 \u0628\u0642\u064A\u0645\u0629 \u0635\u0641\u0631" };
      return { do: "post", date: (0, import_dates.ymd)(inv.issuedAt), type: "REVENUE", description: `\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber} \u2014 ${inv.patient.fullName}`, reference: inv.invoiceNumber, lines: real };
    }
    case "invoice-cancel": {
      const inv = await db.invoice.findUnique({ where: { id } });
      if (!inv || inv.status !== "CANCELLED" || !inv.cancelledAt) return { do: "undo", why: "\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0644\u063A\u0627\u0629" };
      const orig = await db.journalEntry.findUnique({ where: { sourceKey: `invoice:${id}` }, include: { lines: true } });
      if (!orig || orig.status === "DELETED") return { do: "skip", note: "\u0644\u0627 \u064A\u0648\u062C\u062F \u0642\u064A\u062F \u0644\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (\u0635\u062F\u0631\u062A \u0642\u0628\u0644 \u0628\u062F\u0621 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u0629): \u0639\u0627\u0644\u062C \u0623\u062B\u0631 \u0627\u0644\u0625\u0644\u063A\u0627\u0621 \u064A\u062F\u0648\u064A\u0627\u064B \u0625\u0646 \u0644\u0632\u0645" };
      const lines = orig.lines.map((l) => L(l.accountId, l.credit, l.debit, { partyType: l.partyType, partyId: l.partyId, partyName: l.partyName, doctorId: l.doctorId, description: "\u0639\u0643\u0633 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0645\u0644\u063A\u0627\u0629" }));
      const splits = await paymentSplits(db, id);
      const allowance = [...splits.values()].reduce((t, s) => t.add(s.toAllowance), (0, import_money.D)(0));
      lines.push(L(m.role("AR_PATIENTS"), allowance, 0, { partyType: "PATIENT", partyId: inv.patientId }), L(m.role("DISCOUNTS_GIVEN"), 0, allowance));
      return { do: "post", date: (0, import_dates.ymd)(inv.cancelledAt), type: "CORRECTION", description: `\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber}${inv.cancelReason ? `: ${inv.cancelReason}` : ""}`, reference: inv.invoiceNumber, lines: nonZero(lines) };
    }
    case "payment": {
      const p = await db.payment.findUnique({ where: { id }, include: { invoice: { select: { id: true, invoiceNumber: true, issuedAt: true } }, patient: { select: { fullName: true } } } });
      if (!p) return { do: "undo", why: "\u0627\u0644\u062F\u0641\u0639\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" };
      if (p.voidedAt) return { do: "undo", why: "\u062F\u0641\u0639\u0629 \u0645\u0644\u063A\u0627\u0629" };
      const s = (await paymentSplits(db, p.invoiceId)).get(p.id);
      const party = { partyType: "PATIENT", partyId: p.patientId, partyName: p.patient.fullName };
      const cash = m.method(p.methodId);
      const desc = `${p.type === "PAYMENT" ? "\u0642\u0628\u0636" : "\u0625\u0631\u062C\u0627\u0639"} \u2014 ${p.patient.fullName} \u2014 \u0625\u064A\u0635\u0627\u0644 ${p.receiptNumber} \u2014 \u0641\u0627\u062A\u0648\u0631\u0629 ${p.invoice.invoiceNumber ?? ""}`;
      const onCash = { description: `${desc} (${m.methodName(p.methodId)})` };
      const lines = p.type === "PAYMENT" ? [L(cash, p.amount, 0, onCash), L(m.role("AR_PATIENTS"), 0, s.toAR, party), L(m.role("PATIENT_CREDITS"), 0, s.toCredit, { ...party, description: "\u0645\u0628\u0644\u063A \u0645\u062F\u0641\u0648\u0639 \u0628\u0627\u0644\u0632\u064A\u0627\u062F\u0629" })] : [L(m.role("PATIENT_CREDITS"), s.fromCredit, 0, { ...party, description: "\u0625\u0631\u062C\u0627\u0639 \u0627\u0644\u0632\u064A\u0627\u062F\u0629" }), L(m.role("DISCOUNTS_GIVEN"), s.toAllowance, 0, { ...party, description: "\u0645\u0631\u062A\u062C\u0639 \u0644\u0644\u0645\u0631\u064A\u0636" }), L(cash, 0, p.amount, onCash)];
      return { do: "post", date: (0, import_dates.ymd)(p.paidAt), type: p.type === "PAYMENT" ? "RECEIPT" : "PAYMENT", description: desc, reference: p.receiptNumber, lines: nonZero(lines) };
    }
    case "expense": {
      const e = await db.expense.findUnique({ where: { id }, include: { category: { select: { name: true } } } });
      if (!e || e.voidedAt) return { do: "undo", why: "\u0645\u0635\u0631\u0648\u0641 \u0645\u0644\u063A\u0649" };
      const desc = `\u0645\u0635\u0631\u0648\u0641: ${e.category.name} \u2014 ${e.description}`;
      return {
        do: "post",
        date: (0, import_dates.dateOnlyStr)(e.expenseDate),
        type: "EXPENSE",
        description: desc,
        reference: e.reference,
        lines: [L(m.expense(e.categoryId), e.amount, 0, { description: e.description }), L(m.method(e.paymentMethodId), 0, e.amount, { description: `${desc} (${m.methodName(e.paymentMethodId) || "\u0646\u0642\u062F\u0627\u064B"})` })]
      };
    }
    case "supplier-payment": {
      const p = await db.supplierPayment.findUnique({ where: { id }, include: { supplier: { select: { name: true } } } });
      if (!p || p.voidedAt) return { do: "undo", why: "\u062F\u0641\u0639\u0629 \u0645\u0648\u0631\u062F \u0645\u0644\u063A\u0627\u0629" };
      const party = { partyType: "SUPPLIER", partyId: p.supplierId, partyName: p.supplier.name };
      return { do: "post", date: (0, import_dates.ymd)(p.paidAt), type: "PAYMENT", description: `\u062F\u0641\u0639\u0629 \u0644\u0644\u0645\u0648\u0631\u062F ${p.supplier.name}`, reference: p.reference, lines: [L(m.supplier(p.supplierId), p.amount, 0, party), L(m.method(p.methodId), 0, p.amount, { description: `\u062F\u0641\u0639\u0629 \u0644\u0644\u0645\u0648\u0631\u062F ${p.supplier.name}${p.reference ? ` \u2014 ${p.reference}` : ""} (${m.methodName(p.methodId)})` })] };
    }
    case "po": {
      const po = await db.purchaseOrder.findUnique({ where: { id }, include: { supplier: { select: { name: true } } } });
      if (!po || po.status !== "RECEIVED" || !po.receivedAt) return { do: "undo", why: "\u0623\u0645\u0631 \u0634\u0631\u0627\u0621 \u063A\u064A\u0631 \u0645\u0633\u062A\u0644\u0645" };
      const party = { partyType: "SUPPLIER", partyId: po.supplierId, partyName: po.supplier.name };
      return { do: "post", date: (0, import_dates.ymd)(po.receivedAt), type: "PURCHASE", description: `\u0627\u0633\u062A\u0644\u0627\u0645 \u0623\u0645\u0631 \u0627\u0644\u0634\u0631\u0627\u0621 ${po.poNumber} \u2014 ${po.supplier.name}`, reference: po.poNumber, lines: nonZero([L(m.role(perpetual ? "INVENTORY" : "EXP_PURCHASES"), po.total, 0), L(m.supplier(po.supplierId), 0, po.total, party)]) };
    }
    case "inv-move": {
      if (!perpetual) return { do: "skip", note: "\u0627\u0644\u062C\u0631\u062F \u0627\u0644\u062F\u0648\u0631\u064A: \u0644\u0627 \u062A\u064F\u0642\u064A\u064E\u0651\u062F \u062D\u0631\u0643\u0627\u062A \u0627\u0644\u0645\u062E\u0632\u0648\u0646" };
      const t = await db.inventoryTransaction.findUnique({ where: { id }, include: { item: { select: { name: true, purchasePrice: true } }, warehouse: { select: { name: true } } } });
      if (!t) return { do: "undo", why: "\u062D\u0631\u0643\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" };
      const value = (0, import_money.r3)((0, import_money.D)(t.quantity).abs().mul(t.unitCost ?? t.item.purchasePrice));
      if (value.eq(0)) return { do: "skip", note: "\u0642\u064A\u0645\u0629 \u0627\u0644\u062D\u0631\u0643\u0629 \u0635\u0641\u0631 (\u0644\u0627 \u064A\u0648\u062C\u062F \u0633\u0639\u0631 \u0634\u0631\u0627\u0621 \u0644\u0644\u0635\u0646\u0641)" };
      const inv = m.role("INVENTORY");
      const other = ["CONSUMPTION", "ISSUE", "RETURN"].includes(t.type) ? m.role("EXP_MEDICAL_SUPPLIES") : ["RECEIPT", "ADJUSTMENT", "STOCK_COUNT"].includes(t.type) ? m.role("COUNT_DIFFERENCES") : null;
      if (!other) return { do: "skip", note: "\u062D\u0631\u0643\u0629 \u0644\u0627 \u062A\u064F\u0642\u064A\u064E\u0651\u062F \u0645\u0646\u0641\u0635\u0644\u0629" };
      const into = (0, import_money.D)(t.quantity).gt(0);
      return {
        do: "post",
        date: (0, import_dates.ymd)(t.createdAt),
        type: "ADJUSTMENT",
        description: `\u0645\u062E\u0632\u0648\u0646: ${t.item.name} (${t.warehouse.name}) ${(0, import_money.D)(t.quantity).toNumber()}${t.reason ? ` \u2014 ${t.reason}` : ""}`,
        reference: t.reference,
        lines: into ? [L(inv, value, 0), L(other, 0, value)] : [L(other, value, 0), L(inv, 0, value)]
      };
    }
    case "lab-order": {
      const o = await db.labOrder.findUnique({ where: { id }, include: { items: { include: { labTest: { select: { labCost: true } } } }, patient: { select: { fullName: true } } } });
      if (!o || o.status === "CANCELLED") return { do: "undo", why: "\u0637\u0644\u0628 \u062A\u062D\u0627\u0644\u064A\u0644 \u0645\u0644\u063A\u0649" };
      if (!o.collectedAt) return { do: "undo", why: "\u0644\u0645 \u062A\u064F\u0631\u0633\u0644 \u0627\u0644\u0639\u064A\u0646\u0629 \u0628\u0639\u062F" };
      const cost = (0, import_money.r3)(o.items.reduce((t, i) => t.add((0, import_money.D)(i.labCost ?? i.labTest.labCost ?? 0)), (0, import_money.D)(0)));
      if (cost.eq(0)) return { do: "skip", note: "\u0644\u0627 \u0643\u0644\u0641\u0629 \u0645\u062E\u062A\u0628\u0631 \u0639\u0644\u0649 \u062A\u062D\u0627\u0644\u064A\u0644 \u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628" };
      const unpriced = o.items.filter((i) => i.labCost == null && i.labTest.labCost == null).length;
      const party = { partyType: "LAB", partyId: null, partyName: "\u0627\u0644\u0645\u062E\u062A\u0628\u0631 \u0627\u0644\u062E\u0627\u0631\u062C\u064A" };
      return {
        do: "post",
        date: (0, import_dates.ymd)(o.collectedAt),
        type: "PURCHASE",
        description: `\u062A\u062D\u0627\u0644\u064A\u0644 \u0627\u0644\u0645\u062E\u062A\u0628\u0631 \u0627\u0644\u062E\u0627\u0631\u062C\u064A \u2014 \u0637\u0644\u0628 ${o.orderNumber} (${o.patient.fullName})${unpriced ? ` \u2014 ${unpriced} \u062A\u062D\u0644\u064A\u0644 \u0628\u0644\u0627 \u0643\u0644\u0641\u0629` : ""}`,
        reference: o.orderNumber,
        lines: [L(m.role("EXP_LAB_COST"), cost, 0, { description: `${o.items.length} \u062A\u062D\u0644\u064A\u0644` }), L(m.role("AP_LAB"), 0, cost, party)]
      };
    }
    case "ins-payment": {
      const p = await db.insurancePayment.findUnique({ where: { id }, include: { company: { select: { nameAr: true } } } });
      if (!p || p.voidedAt) return { do: "undo", why: "\u062F\u0641\u0639\u0629 \u0634\u0631\u0643\u0629 \u062A\u0623\u0645\u064A\u0646 \u0645\u0644\u063A\u0627\u0629" };
      const party = { partyType: "INSURANCE", partyId: p.companyId, partyName: p.company.nameAr };
      return { do: "post", date: (0, import_dates.ymd)(p.paidAt), type: "RECEIPT", description: `\u062F\u0641\u0639\u0629 \u0645\u0646 ${p.company.nameAr} \u2014 ${p.receiptNumber}`, reference: p.reference ?? p.receiptNumber, lines: [L(m.method(p.methodId), p.amount, 0, { description: `\u062F\u0641\u0639\u0629 \u0645\u0646 ${p.company.nameAr} \u2014 ${p.receiptNumber} (${m.methodName(p.methodId)})` }), L(m.insurer(p.companyId), 0, p.amount, party)] };
    }
    case "voucher":
    case "transfer":
    case "cash-count":
    case "visa-settlement":
    case "cheque-event":
    case "advance":
    case "payroll":
    case "payroll-pay":
    case "asset":
    case "depreciation":
    case "asset-disposal":
    case "year-close":
      return (0, import_docs.planDoc)(db, kind, id, m);
    case "claim-event": {
      const ev = await db.insuranceClaimEvent.findUnique({ where: { id }, include: { claim: { include: { invoice: { select: { invoiceNumber: true, patientId: true, patient: { select: { fullName: true } } } }, company: { select: { nameAr: true } } } } } });
      if (!ev || ev.voidedAt) return { do: "undo", why: "\u062D\u0631\u0643\u0629 \u0645\u0637\u0627\u0644\u0628\u0629 \u0645\u0644\u063A\u0627\u0629" };
      const c = ev.claim;
      const ins = { partyType: "INSURANCE", partyId: c.companyId, partyName: c.company.nameAr };
      if (ev.type === "TRANSFER_TO_PATIENT" && (0, import_money.D)(ev.dTransferred).gt(0))
        return { do: "post", date: (0, import_dates.ymd)(ev.createdAt), type: "ADJUSTMENT", description: `\u062A\u062D\u0648\u064A\u0644 \u0645\u0631\u0641\u0648\u0636 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} \u0639\u0644\u0649 \u0627\u0644\u0645\u0631\u064A\u0636`, reference: c.invoice.invoiceNumber, lines: [L(m.role("AR_PATIENTS"), ev.dTransferred, 0, { partyType: "PATIENT", partyId: c.invoice.patientId, partyName: c.invoice.patient.fullName }), L(m.insurer(c.companyId), 0, ev.dTransferred, ins)] };
      if (ev.type === "WRITE_OFF" && (0, import_money.D)(ev.dWrittenOff).gt(0))
        return { do: "post", date: (0, import_dates.ymd)(ev.createdAt), type: "ADJUSTMENT", description: `\u0634\u0637\u0628 \u0645\u0646 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber}${ev.reason ? `: ${ev.reason}` : ""}`, reference: c.invoice.invoiceNumber, lines: [L(m.role("BAD_DEBTS"), ev.dWrittenOff, 0), L(m.insurer(c.companyId), 0, ev.dWrittenOff, ins)] };
      return { do: "skip", note: "\u062D\u0631\u0643\u0629 \u0645\u0637\u0627\u0644\u0628\u0629 \u0628\u0644\u0627 \u0623\u062B\u0631 \u0645\u0627\u0644\u064A" };
    }
  }
}
async function apply(tx, key, kind, sourceId, p, startDate) {
  const existing = await tx.journalEntry.findUnique({ where: { sourceKey: key } });
  const remove = async (why) => {
    if (!existing || existing.status === "DELETED") return null;
    const period = await tx.fiscalPeriod.findFirst({ where: { startDate: { lte: existing.date }, endDate: { gte: existing.date } } });
    if (period?.status !== "CLOSED") {
      await (0, import_journal.deleteEntry)(tx, null, existing.id, { fromSource: true });
      return existing.id;
    }
    const revKey = `${key}:reversal`;
    if (await tx.journalEntry.findUnique({ where: { sourceKey: revKey } })) return existing.id;
    const lines = await tx.journalLine.findMany({ where: { entryId: existing.id } });
    const r = await (0, import_journal.createEntry)(tx, null, { date: (0, import_dates.ymd)(/* @__PURE__ */ new Date()), type: "CORRECTION", description: `\u0639\u0643\u0633 ${existing.number}: ${why}`, reference: existing.reference, lines: lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit })) }, { post: true, sourceType: kind, sourceId, sourceKey: revKey });
    return r.id;
  };
  if (p.do === "undo") return { status: "DONE", note: p.why, entryId: await remove(p.why) };
  if (p.do === "skip") {
    await remove(p.note);
    return { status: "SKIPPED", note: p.note };
  }
  if (p.date < startDate && !existing) return { status: "SKIPPED", note: `\u0642\u0628\u0644 \u062A\u0627\u0631\u064A\u062E \u0628\u062F\u0621 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u0629 (${startDate}): \u0636\u0645\u0646 \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629` };
  const input = { date: p.date, type: p.type, description: p.description, reference: p.reference ?? null, lines: p.lines };
  if (!existing) {
    await (0, import_journal.ensureOpenPeriod)(tx, (0, import_journal.dayOf)(p.date));
    const e2 = await (0, import_journal.createEntry)(tx, null, input, { post: true, sourceType: kind, sourceId, sourceKey: key });
    return { status: "DONE", entryId: e2.id };
  }
  const e = await (0, import_journal.updateEntry)(tx, null, existing.id, input, { fromSource: true });
  return { status: "DONE", entryId: e.id };
}
let chain = Promise.resolve();
function processPending(limit = 500) {
  const run = chain.then(() => runQueue(limit), () => runQueue(limit));
  chain = run.catch(() => void 0);
  return run;
}
async function runQueue(limit) {
  let done = 0, failed = 0;
  try {
    const cfg = await (0, import_settings.getSetting)("accounting");
    if (!cfg.startDate) return { done, failed };
    await import_prisma.prisma.$transaction((tx) => ensureInsuranceAccounts(tx)).catch((e) => console.error("[insurance accounts]", e));
    const events = await import_prisma.prisma.accountingEvent.findMany({ where: { status: "PENDING" }, orderBy: { queuedAt: "asc" }, take: limit });
    const m = await loadMapping();
    for (const ev of events) {
      try {
        const r = await import_prisma.prisma.$transaction(async (tx) => {
          const cur = await tx.$queryRaw`SELECT status, "queuedAt" FROM acc_events WHERE id = ${ev.id} FOR UPDATE`;
          if (cur[0]?.status !== "PENDING") return null;
          const p = await plan(tx, ev.kind, ev.sourceId, m);
          const res = await apply(tx, ev.sourceKey, ev.kind, ev.sourceId, p, cfg.startDate);
          const still = (await tx.accountingEvent.findUniqueOrThrow({ where: { id: ev.id } })).queuedAt.getTime() === cur[0].queuedAt.getTime();
          await tx.accountingEvent.update({ where: { id: ev.id }, data: { status: still ? res.status : "PENDING", note: res.note ?? null, entryId: res.entryId ?? void 0, lastError: null, processedAt: /* @__PURE__ */ new Date(), attempts: { increment: 1 } } });
          return res;
        });
        if (r) done++;
      } catch (e) {
        failed++;
        const msg = e instanceof Error ? e.message.split("\n").filter(Boolean).slice(-1)[0].slice(0, 500) : String(e);
        await import_prisma.prisma.accountingEvent.update({ where: { id: ev.id }, data: { status: "FAILED", lastError: msg, attempts: { increment: 1 }, processedAt: /* @__PURE__ */ new Date() } });
      }
    }
    if (failed) await (0, import_notify.notifyPermission)("accounting.settings", { type: "SYSTEM", title: "\u062A\u0639\u0630\u0651\u0631 \u062A\u0631\u062D\u064A\u0644 \u0639\u0645\u0644\u064A\u0627\u062A \u0625\u0644\u0649 \u0627\u0644\u062F\u0641\u0627\u062A\u0631", body: `${failed} \u0639\u0645\u0644\u064A\u0629 \u0644\u0645 \u062A\u064F\u0631\u062D\u064E\u0651\u0644. \u0631\u0627\u062C\u0639 \xAB\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u0631\u0628\u0637\xBB \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u064A`, link: "/accounting/integration", dedupeKey: `acc-fail:${(/* @__PURE__ */ new Date()).toISOString().slice(0, 13)}` }).catch(() => void 0);
  } catch (e) {
    console.error("[accounting link]", e);
  }
  return { done, failed };
}
async function repostSupplier(supplierId) {
  const [pos, pays] = await Promise.all([
    import_prisma.prisma.purchaseOrder.findMany({ where: { supplierId, status: "RECEIVED" }, select: { id: true } }),
    import_prisma.prisma.supplierPayment.findMany({ where: { supplierId }, select: { id: true } })
  ]);
  let n = 0;
  for (const [kind, ids] of [["po", pos], ["supplier-payment", pays]]) {
    for (const { id } of ids) {
      if (!await import_prisma.prisma.journalEntry.findUnique({ where: { sourceKey: `${kind}:${id}` }, select: { id: true } })) continue;
      await enqueue(import_prisma.prisma, kind, id);
      n++;
    }
  }
  if (n) await processPending();
  return n;
}
async function retryFailed(ids) {
  await import_prisma.prisma.accountingEvent.updateMany({ where: { status: "FAILED", ...ids && { id: { in: ids } } }, data: { status: "PENDING", queuedAt: /* @__PURE__ */ new Date() } });
  return processPending();
}
async function resyncFrom(startDate) {
  const from = /* @__PURE__ */ new Date(`${startDate}T00:00:00`);
  const day = (0, import_journal.dayOf)(startDate);
  const q = async (kind, ids) => {
    for (const { id } of ids) await enqueue(import_prisma.prisma, kind, id);
    return ids.length;
  };
  const n = [
    await q("invoice", await import_prisma.prisma.invoice.findMany({ where: { issuedAt: { gte: from }, status: { not: "DRAFT" } }, select: { id: true } })),
    await q("invoice-cancel", await import_prisma.prisma.invoice.findMany({ where: { status: "CANCELLED", cancelledAt: { gte: from }, issuedAt: { not: null } }, select: { id: true } })),
    await q("payment", await import_prisma.prisma.payment.findMany({ where: { paidAt: { gte: from } }, select: { id: true } })),
    await q("expense", await import_prisma.prisma.expense.findMany({ where: { expenseDate: { gte: day } }, select: { id: true } })),
    await q("supplier-payment", await import_prisma.prisma.supplierPayment.findMany({ where: { paidAt: { gte: from } }, select: { id: true } })),
    await q("po", await import_prisma.prisma.purchaseOrder.findMany({ where: { status: "RECEIVED", receivedAt: { gte: from } }, select: { id: true } })),
    await q("inv-move", await import_prisma.prisma.inventoryTransaction.findMany({ where: { createdAt: { gte: from }, type: { in: ["CONSUMPTION", "ISSUE", "RETURN", "RECEIPT", "ADJUSTMENT", "STOCK_COUNT"] } }, select: { id: true } })),
    await q("ins-payment", await import_prisma.prisma.insurancePayment.findMany({ where: { paidAt: { gte: from } }, select: { id: true } })),
    await q("lab-order", await import_prisma.prisma.labOrder.findMany({ where: { collectedAt: { gte: from } }, select: { id: true } })),
    await q("claim-event", await import_prisma.prisma.insuranceClaimEvent.findMany({ where: { createdAt: { gte: from }, type: { in: ["TRANSFER_TO_PATIENT", "WRITE_OFF"] } }, select: { id: true } }))
  ].reduce((a, b) => a + b, 0);
  const visa = await import_prisma.prisma.payment.findMany({ where: { paidAt: { gte: from }, methodId: { in: await (0, import_visa.cardMethodIds)() } }, select: { id: true } });
  for (const p of visa) await import_prisma.prisma.$transaction((tx) => (0, import_visa.trackVisa)(tx, "payment", p.id));
  return n;
}
async function postDoc(tx, kind, id) {
  const m = await loadMapping(tx);
  const p = await plan(tx, kind, id, m);
  return apply(tx, `${kind}:${id}`, kind, id, p, "0000-00-00");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  EDIT_REVERSAL,
  L,
  REVENUE_DEFAULT,
  ROLES,
  apply,
  enqueue,
  enqueueInvoicePayments,
  ensureInsuranceAccounts,
  kick,
  loadMapping,
  nonZero,
  pinMappings,
  postDoc,
  processPending,
  repostSupplier,
  resyncFrom,
  retryFailed,
  setMapping
});
