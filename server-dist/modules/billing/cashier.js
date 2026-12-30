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
var cashier_exports = {};
__export(cashier_exports, {
  cashierRouter: () => cashierRouter,
  financialSummary: () => financialSummary
});
module.exports = __toCommonJS(cashier_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_money = require("../../lib/money");
var import_env = require("../../config/env");
var import_claimRoutes = require("../insurance/claimRoutes");
var import_settings = require("../../lib/settings");
var import_link = require("../accounting/link");
var import_journal = require("../accounting/journal");
const cashierRouter = (0, import_express.Router)();
async function financialSummary(from, to, branchId) {
  const branch = branchId ? import_client.Prisma.sql`AND i."branchId" = ${branchId}` : import_client.Prisma.empty;
  const [sales, byMethod, expenses, outstanding, daily, supplierPaid] = await Promise.all([
    import_prisma.prisma.invoice.aggregate({
      where: { status: { notIn: ["DRAFT", "CANCELLED"] }, issuedAt: { gte: from, lte: to }, ...branchId && { branchId } },
      _sum: { subtotal: true, discountTotal: true, taxTotal: true, total: true, balance: true, patientShare: true, insuranceShare: true },
      _count: true
    }),
    import_prisma.prisma.$queryRaw`
      SELECT m.id AS "methodId", m.name, m.code, p.type, SUM(p.amount) AS amount, COUNT(*) AS count
      FROM payments p JOIN payment_methods m ON m.id = p."methodId" JOIN invoices i ON i.id = p."invoiceId"
      WHERE p."voidedAt" IS NULL AND p."paidAt" BETWEEN ${from} AND ${to} ${branch}
      GROUP BY m.id, m.name, m.code, p.type ORDER BY m.name`,
    import_prisma.prisma.expense.aggregate({ where: { voidedAt: null, expenseDate: { gte: (0, import_dates.dateOnly)(from), lte: (0, import_dates.dateOnly)(to) }, ...branchId && { branchId } }, _sum: { amount: true }, _count: true }),
    import_prisma.prisma.invoice.aggregate({ where: { status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] }, balance: { gt: 0 }, ...branchId && { branchId } }, _sum: { balance: true }, _count: true }),
    import_prisma.prisma.$queryRaw`
      SELECT to_char(p."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE ${import_env.env.TZ}, 'YYYY-MM-DD') AS day,
             COALESCE(SUM(CASE WHEN p.type = 'PAYMENT' THEN p.amount END), 0) AS collected,
             COALESCE(SUM(CASE WHEN p.type = 'REFUND' THEN p.amount END), 0) AS refunded
      FROM payments p JOIN invoices i ON i.id = p."invoiceId"
      WHERE p."voidedAt" IS NULL AND p."paidAt" BETWEEN ${from} AND ${to} ${branch}
      GROUP BY 1 ORDER BY 1`,
    // Money paid to suppliers leaves the clinic too: it counts with the expenses.
    import_prisma.prisma.supplierPayment.aggregate({ where: { voidedAt: null, paidAt: { gte: from, lte: to } }, _sum: { amount: true }, _count: true })
  ]);
  const methods = /* @__PURE__ */ new Map();
  for (const r of byMethod) {
    const m = methods.get(r.methodId) ?? { methodId: r.methodId, name: r.name, code: r.code, collected: 0, refunded: 0, count: 0 };
    if (r.type === "PAYMENT") {
      m.collected += (0, import_money.num)(r.amount);
      m.count += Number(r.count);
    } else m.refunded += (0, import_money.num)(r.amount);
    methods.set(r.methodId, m);
  }
  const collected = [...methods.values()].reduce((a, m) => a + m.collected, 0);
  const refunded = [...methods.values()].reduce((a, m) => a + m.refunded, 0);
  const generalExpenses = (0, import_money.num)(expenses._sum.amount);
  const supplierPayments = (0, import_money.num)(supplierPaid._sum.amount);
  const expenseTotal = (0, import_money.D)(generalExpenses).add(supplierPayments).toNumber();
  const netReceipts = (0, import_money.D)(collected).sub(refunded).toNumber();
  const ins = await (0, import_claimRoutes.insuranceTotals)(from, to);
  const cashCollected = (0, import_money.D)(netReceipts).add(ins.received).toNumber();
  return {
    period: { from, to },
    invoiceCount: sales._count,
    grossSales: (0, import_money.num)(sales._sum.subtotal),
    discounts: (0, import_money.num)(sales._sum.discountTotal),
    tax: (0, import_money.num)(sales._sum.taxTotal),
    netSales: (0, import_money.num)(sales._sum.total),
    unpaidFromPeriod: (0, import_money.num)(sales._sum.balance),
    collected,
    refunded,
    netReceipts,
    byMethod: [...methods.values()],
    expenses: expenseTotal,
    expenseCount: expenses._count + supplierPaid._count,
    generalExpenses,
    supplierPayments,
    supplierPaymentCount: supplierPaid._count,
    netIncome: (0, import_money.D)(cashCollected).sub(expenseTotal).toNumber(),
    outstandingTotal: (0, import_money.num)(outstanding._sum.balance),
    outstandingCount: outstanding._count,
    // Insurance, kept apart from patient money and from discounts.
    patientBilled: (0, import_money.num)(sales._sum.patientShare),
    insuranceBilled: (0, import_money.num)(sales._sum.insuranceShare),
    insuranceReceived: ins.received,
    cashCollected,
    patientReceivables: (0, import_money.num)(outstanding._sum.balance),
    insuranceReceivables: ins.outstanding,
    insuranceApproved: ins.approved,
    insuranceRejected: ins.rejected,
    insuranceWrittenOff: ins.writtenOff,
    insuranceTransferred: ins.transferred,
    daily: daily.map((d) => ({ day: d.day, collected: (0, import_money.num)(d.collected), refunded: (0, import_money.num)(d.refunded) }))
  };
}
cashierRouter.get(
  "/summary",
  (0, import_auth.requirePerm)("cashier.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }), req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    res.json(await financialSummary(from, to));
  })
);
cashierRouter.get(
  "/balances",
  (0, import_auth.requirePerm)("cashier.view"),
  (0, import_http.ah)(async (_req, res) => {
    const cfg = await (0, import_settings.getSetting)("accounting");
    if (!cfg.startDate) return res.json({ started: false, cash: [], visa: null });
    const today = (0, import_journal.dayOf)((/* @__PURE__ */ new Date()).toLocaleDateString("en-CA", { timeZone: import_env.env.TZ }));
    const m = await (0, import_link.loadMapping)();
    const safe = (f) => {
      try {
        return f();
      } catch {
        return null;
      }
    };
    const visaAcc = safe(() => m.role("VISA_CLEARING"));
    const cashMethods = await import_prisma.prisma.paymentMethod.findMany({ where: { code: "CASH" }, select: { id: true } });
    const mapped = [safe(() => m.role("CASH_MAIN")), ...cashMethods.map((x) => safe(() => m.method(x.id)))].filter(Boolean);
    const treasuries = await import_prisma.prisma.treasury.findMany({ where: { kind: "CASH", isActive: true } });
    const cashIds = [.../* @__PURE__ */ new Set([...mapped, ...treasuries.map((t) => t.accountId)])];
    const accounts = await import_prisma.prisma.account.findMany({ where: { id: { in: cashIds } }, select: { id: true, name: true, code: true } });
    const boxes = cashIds.map((id) => ({ id, accountId: id, name: treasuries.find((t) => t.accountId === id)?.name ?? accounts.find((a) => a.id === id)?.name ?? "", code: accounts.find((a) => a.id === id)?.code ?? "" })).sort((a, b) => a.code.localeCompare(b.code));
    const ids = [...boxes.map((b) => b.accountId), ...visaAcc ? [visaAcc] : []];
    const sums = ids.length ? await import_prisma.prisma.$queryRaw`
      SELECT l."accountId", SUM(l.debit - l.credit) bal,
        SUM(CASE WHEN e.date = ${today} THEN l.debit ELSE 0 END) din, SUM(CASE WHEN e.date = ${today} THEN l.credit ELSE 0 END) dout
      FROM acc_journal_lines l JOIN acc_journal_entries e ON e.id = l."entryId"
      WHERE e.status = 'POSTED' AND l."accountId" IN (${import_client.Prisma.join(ids)}) GROUP BY 1` : [];
    const of = (id) => sums.find((s) => s.accountId === id);
    const pending = await import_prisma.prisma.visaTransaction.aggregate({ where: { status: { in: ["PENDING", "PARTIAL"] } }, _count: true });
    res.json({
      started: true,
      startDate: cfg.startDate,
      cash: boxes.map((b) => ({ id: b.id, name: b.name, balance: (0, import_money.D)(of(b.accountId)?.bal).toNumber(), todayIn: (0, import_money.D)(of(b.accountId)?.din).toNumber(), todayOut: (0, import_money.D)(of(b.accountId)?.dout).toNumber() })),
      visa: visaAcc ? { balance: (0, import_money.D)(of(visaAcc)?.bal).toNumber(), todayIn: (0, import_money.D)(of(visaAcc)?.din).toNumber(), todayOut: (0, import_money.D)(of(visaAcc)?.dout).toNumber(), pendingCount: pending._count } : null
    });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  cashierRouter,
  financialSummary
});
