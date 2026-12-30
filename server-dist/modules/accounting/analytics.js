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
var analytics_exports = {};
__export(analytics_exports, {
  analyticsRouter: () => analyticsRouter
});
module.exports = __toCommonJS(analytics_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_exceljs = __toESM(require("exceljs"));
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_settings = require("../../lib/settings");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_journal = require("./journal");
var import_link = require("./link");
var import_ledger = require("./ledger");
var import_visa = require("./visa");
var import_xlsx = require("./xlsx");
const analyticsRouter = (0, import_express.Router)();
const day = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const today = () => (/* @__PURE__ */ new Date()).toLocaleDateString("en-CA");
const BUCKETS = ["b0_30", "b31_60", "b61_90", "b90"];
const bucket = (days) => days <= 30 ? "b0_30" : days <= 60 ? "b31_60" : days <= 90 ? "b61_90" : "b90";
analyticsRouter.get("/reports/aging", (0, import_auth.requirePerm)("accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ type: import_zod.z.enum(["patients", "insurance", "suppliers"]), asOf: day.optional() }), req.query);
  const asOf = /* @__PURE__ */ new Date(`${q.asOf ?? today()}T23:59:59`);
  const rows = /* @__PURE__ */ new Map();
  const add = (id, name, ref, date, amount) => {
    if (amount <= 5e-4) return;
    const days = Math.floor((asOf.getTime() - date.getTime()) / 864e5);
    const r = rows.get(id) ?? { id, name, total: 0, b0_30: 0, b31_60: 0, b61_90: 0, b90: 0, items: [] };
    r.total += amount;
    r[bucket(days)] += amount;
    r.items.push({ ref, date: (0, import_dates.ymd)(date), amount, days });
    rows.set(id, r);
  };
  if (q.type === "patients") {
    const inv = await import_prisma.prisma.invoice.findMany({ where: { status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] }, balance: { gt: 0 }, issuedAt: { lte: asOf } }, include: { patient: { select: { fullName: true, fileNumber: true } } } });
    for (const i of inv) add(i.patientId, `${i.patient.fullName} (${i.patient.fileNumber})`, i.invoiceNumber ?? "", i.issuedAt, (0, import_money.D)(i.balance).toNumber());
  } else if (q.type === "insurance") {
    const claims = await import_prisma.prisma.insuranceClaim.findMany({ where: { workflowStatus: { not: "CANCELLED" }, createdAt: { lte: asOf } }, include: { company: { select: { nameAr: true } } } });
    for (const c of claims) add(c.companyId, c.company.nameAr, c.claimNumber, c.submittedAt ?? c.createdAt, (0, import_money.D)(c.insuranceAmount).sub(c.paidAmount).sub(c.transferredAmount).sub(c.writtenOffAmount).toNumber());
  } else {
    const [pos, pays] = await Promise.all([
      import_prisma.prisma.purchaseOrder.findMany({ where: { status: "RECEIVED", receivedAt: { lte: asOf } }, include: { supplier: { select: { name: true } } }, orderBy: { receivedAt: "asc" } }),
      import_prisma.prisma.supplierPayment.groupBy({ by: ["supplierId"], where: { voidedAt: null, paidAt: { lte: asOf } }, _sum: { amount: true } })
    ]);
    const paid = new Map(pays.map((p) => [p.supplierId, (0, import_money.D)(p._sum.amount).toNumber()]));
    for (const po of pos) {
      let left = (0, import_money.D)(po.total).toNumber();
      const p = paid.get(po.supplierId) ?? 0;
      const used = Math.min(p, left);
      paid.set(po.supplierId, p - used);
      left -= used;
      add(po.supplierId, po.supplier.name, po.poNumber, po.receivedAt, Number(left.toFixed(3)));
    }
  }
  const list = [...rows.values()].map((r) => ({ ...r, total: Number(r.total.toFixed(3)), ...Object.fromEntries(BUCKETS.map((b) => [b, Number(r[b].toFixed(3))])) })).sort((a, b) => b.total - a.total);
  const totals = Object.fromEntries(["total", ...BUCKETS].map((k) => [k, Number(list.reduce((s, r) => s + r[k], 0).toFixed(3))]));
  res.json({ asOf: q.asOf ?? today(), rows: list, totals });
}));
analyticsRouter.get("/reports/revenue", (0, import_auth.requirePerm)("accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ from: day.optional(), to: day.optional(), by: import_zod.z.enum(["doctor", "category", "method", "day", "month", "payer"]).default("category"), doctorId: import_zod.z.string().uuid().optional() }), req.query);
  const from = /* @__PURE__ */ new Date(`${q.from ?? `${today().slice(0, 8)}01`}T00:00:00`), to = /* @__PURE__ */ new Date(`${q.to ?? today()}T23:59:59.999`);
  const doc = q.doctorId ? import_client.Prisma.sql`AND i."doctorId" = ${q.doctorId}` : import_client.Prisma.empty;
  let rows;
  if (q.by === "method") {
    rows = await import_prisma.prisma.$queryRaw`SELECT m.code AS key, m.name AS label, SUM(CASE WHEN p.type = 'PAYMENT' THEN p.amount ELSE -p.amount END) AS amount, COUNT(*) AS count
      FROM payments p JOIN payment_methods m ON m.id = p."methodId" JOIN invoices i ON i.id = p."invoiceId" WHERE p."voidedAt" IS NULL AND p."paidAt" BETWEEN ${from} AND ${to} ${doc} GROUP BY 1, 2 ORDER BY 3 DESC`;
  } else if (q.by === "category") {
    rows = await import_prisma.prisma.$queryRaw`SELECT ii.category::text AS key, ii.category::text AS label, SUM(ii."lineTotal") AS amount, COUNT(DISTINCT i.id) AS count
      FROM invoice_items ii JOIN invoices i ON i.id = ii."invoiceId" WHERE i.status NOT IN ('DRAFT','CANCELLED') AND i."issuedAt" BETWEEN ${from} AND ${to} ${doc} GROUP BY 1, 2 ORDER BY 3 DESC`;
  } else {
    const key = q.by === "doctor" ? import_client.Prisma.sql`i."doctorId"` : q.by === "payer" ? import_client.Prisma.sql`i."payerType"::text` : q.by === "day" ? import_client.Prisma.sql`to_char(i."issuedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Amman', 'YYYY-MM-DD')` : import_client.Prisma.sql`to_char(i."issuedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Amman', 'YYYY-MM')`;
    rows = await import_prisma.prisma.$queryRaw`SELECT ${key} AS key, ${key} AS label, SUM(i.total) AS amount, COUNT(*) AS count, SUM(i."paidAmount" - i."refundedAmount") AS paid, SUM(i.balance) AS outstanding
      FROM invoices i WHERE i.status NOT IN ('DRAFT','CANCELLED') AND i."issuedAt" BETWEEN ${from} AND ${to} ${doc} GROUP BY 1 ORDER BY ${q.by === "day" || q.by === "month" ? import_client.Prisma.sql`1` : import_client.Prisma.sql`3 DESC`}`;
    if (q.by === "doctor") {
      const users = await import_prisma.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.key).filter(Boolean) } }, select: { id: true, fullName: true } });
      rows = rows.map((r) => ({ ...r, label: users.find((u) => u.id === r.key)?.fullName ?? "\u0628\u062F\u0648\u0646 \u0637\u0628\u064A\u0628" }));
    }
  }
  const out = rows.map((r) => ({ key: r.key, label: r.label, amount: (0, import_money.D)(r.amount).toNumber(), count: Number(r.count), paid: r.paid != null ? (0, import_money.D)(r.paid).toNumber() : void 0, outstanding: r.outstanding != null ? (0, import_money.D)(r.outstanding).toNumber() : void 0 }));
  res.json({ from: (0, import_dates.ymd)(from), to: (0, import_dates.ymd)(to), by: q.by, rows: out, total: Number(out.reduce((s, r) => s + r.amount, 0).toFixed(3)) });
}));
analyticsRouter.get("/reports/cash-flow", (0, import_auth.requirePerm)("accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ from: day.optional(), to: day.optional() }), req.query);
  const from = (0, import_journal.dayOf)(q.from ?? `${today().slice(0, 8)}01`), to = (0, import_journal.dayOf)(q.to ?? today());
  const accounts = await import_prisma.prisma.account.findMany();
  const groups = accounts.filter((a) => a.systemKey === "CASH_GROUP" || a.systemKey === "BANK_GROUP").map((a) => a.id);
  const cash = /* @__PURE__ */ new Set();
  for (let grew = true; grew; ) {
    grew = false;
    for (const a of accounts) if (!cash.has(a.id) && (groups.includes(a.parentId ?? "") || cash.has(a.parentId ?? ""))) {
      cash.add(a.id);
      grew = true;
    }
  }
  if (!cash.size) return res.json({ opening: 0, closing: 0, sections: [] });
  const ids = [...cash];
  const [op] = await import_prisma.prisma.$queryRaw`SELECT SUM(l.debit - l.credit) v FROM acc_journal_lines l JOIN acc_journal_entries e ON e.id = l."entryId" WHERE e.status = 'POSTED' AND e.date < ${from} AND l."accountId" IN (${import_client.Prisma.join(ids)})`;
  const entries = await import_prisma.prisma.journalEntry.findMany({ where: { status: "POSTED", date: { gte: from, lte: to }, lines: { some: { accountId: { in: ids } } } }, include: { lines: true } });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const section = (accId) => {
    const a = byId.get(accId);
    if (!a) return "operating";
    let cur = a;
    while (cur) {
      if (cur.systemKey === "FIXED_ASSETS_GROUP") return "investing";
      cur = cur.parentId ? byId.get(cur.parentId) : void 0;
    }
    if (a.type === "EQUITY") return "financing";
    return "operating";
  };
  const lines = /* @__PURE__ */ new Map();
  let transfers = 0;
  for (const e of entries) {
    const cashNet = e.lines.filter((l) => cash.has(l.accountId)).reduce((t, l) => t + (0, import_money.D)(l.debit).sub(l.credit).toNumber(), 0);
    const others = e.lines.filter((l) => !cash.has(l.accountId));
    if (!others.length) {
      transfers++;
      continue;
    }
    const totalOther = others.reduce((t, l) => t + (0, import_money.D)(l.debit).add(l.credit).toNumber(), 0) || 1;
    for (const o of others) {
      const share = cashNet * ((0, import_money.D)(o.debit).add(o.credit).toNumber() / totalOther);
      const a = byId.get(o.accountId);
      const k = o.accountId;
      const r = lines.get(k) ?? { section: section(o.accountId), accountId: k, name: `${a.code} ${a.name}`, inflow: 0, outflow: 0 };
      if (share >= 0) r.inflow += share;
      else r.outflow -= share;
      lines.set(k, r);
    }
  }
  const all = [...lines.values()].map((r) => ({ ...r, inflow: Number(r.inflow.toFixed(3)), outflow: Number(r.outflow.toFixed(3)), net: Number((r.inflow - r.outflow).toFixed(3)) }));
  const sections = ["operating", "investing", "financing"].map((s) => {
    const rs = all.filter((r) => r.section === s).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
    return { key: s, rows: rs, net: Number(rs.reduce((t, r) => t + r.net, 0).toFixed(3)) };
  });
  const opening = (0, import_money.D)(op?.v).toNumber();
  const change = sections.reduce((t, s) => t + s.net, 0);
  res.json({ from: (0, import_dates.dateOnlyStr)(from), to: (0, import_dates.dateOnlyStr)(to), opening, sections, change: Number(change.toFixed(3)), closing: Number((opening + change).toFixed(3)), internalTransfers: transfers });
}));
analyticsRouter.get("/dashboard", (0, import_auth.requirePerm)("accounting.access"), (0, import_http.ah)(async (_req, res) => {
  await (0, import_visa.syncCardPayments)();
  const cfg = await (0, import_settings.getSetting)("accounting");
  const t = today(), y = t.slice(0, 4), ms = `${t.slice(0, 8)}01`;
  const rowsY = await (0, import_ledger.accountBalances)((0, import_journal.dayOf)(`${y}-01-01`), (0, import_journal.dayOf)(t));
  const rowsD = await (0, import_ledger.accountBalances)((0, import_journal.dayOf)(t), (0, import_journal.dayOf)(t));
  const rowsM = await (0, import_ledger.accountBalances)((0, import_journal.dayOf)(ms), (0, import_journal.dayOf)(t));
  const k = (rows, key) => rows.find((r) => r.systemKey === key);
  const pl = (rows, type) => Number(rows.filter((x) => x.type === type && x.level === 0).reduce((t2, r) => t2 + (type === "REVENUE" ? r.credit - r.debit : r.debit - r.credit), 0).toFixed(3));
  const monthly = await import_prisma.prisma.$queryRaw`
    SELECT to_char(e.date, 'YYYY-MM') m, a.type::text type, SUM(l.credit - l.debit) v FROM acc_journal_lines l JOIN acc_journal_entries e ON e.id = l."entryId" JOIN acc_accounts a ON a.id = l."accountId"
    WHERE e.status = 'POSTED' AND a.type IN ('REVENUE','EXPENSE') AND e.date >= ${(0, import_journal.dayOf)(`${Number(y) - 1}-${t.slice(5, 7)}-01`)} AND e.type <> 'CLOSING' GROUP BY 1, 2 ORDER BY 1`;
  const months = [...new Set(monthly.map((r) => r.m))].sort().slice(-12).map((m2) => {
    const rev = (0, import_money.D)(monthly.find((r) => r.m === m2 && r.type === "REVENUE")?.v).toNumber(), exp = -(0, import_money.D)(monthly.find((r) => r.m === m2 && r.type === "EXPENSE")?.v).toNumber();
    return { month: m2, revenue: rev, expense: exp, profit: Number((rev - exp).toFixed(3)) };
  });
  const from = /* @__PURE__ */ new Date(`${ms}T00:00:00`);
  const [byMethod, byDoctor, byCat] = await Promise.all([
    import_prisma.prisma.$queryRaw`SELECT m.name label, SUM(CASE WHEN p.type='PAYMENT' THEN p.amount ELSE -p.amount END) v FROM payments p JOIN payment_methods m ON m.id = p."methodId" WHERE p."voidedAt" IS NULL AND p."paidAt" >= ${from} GROUP BY 1 ORDER BY 2 DESC`,
    import_prisma.prisma.$queryRaw`SELECT "doctorId" id, SUM(total) v FROM invoices WHERE status NOT IN ('DRAFT','CANCELLED') AND "issuedAt" >= ${from} GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
    import_prisma.prisma.$queryRaw`SELECT ii.category::text label, SUM(ii."lineTotal") v FROM invoice_items ii JOIN invoices i ON i.id = ii."invoiceId" WHERE i.status NOT IN ('DRAFT','CANCELLED') AND i."issuedAt" >= ${from} GROUP BY 1 ORDER BY 2 DESC`
  ]);
  const docs = await import_prisma.prisma.user.findMany({ where: { id: { in: byDoctor.map((d) => d.id).filter(Boolean) } }, select: { id: true, fullName: true } });
  const late = (0, import_dates.addDays)(/* @__PURE__ */ new Date(), -cfg.visaLateDays);
  const todayD = (0, import_journal.dayOf)(t);
  const [visaOpen, visaLate, visaFees, chq, chqDue, chqOver, chqCollect, failed, waiting, countsPending, overdueInv, payable, vis] = await Promise.all([
    import_prisma.prisma.visaTransaction.aggregate({ where: { status: { in: ["PENDING", "PARTIAL"] } }, _sum: { amount: true, settled: true }, _count: true }),
    import_prisma.prisma.visaTransaction.count({ where: { status: { in: ["PENDING", "PARTIAL"] }, date: { lt: late } } }),
    import_prisma.prisma.visaSettlement.aggregate({ where: { status: "ACTIVE", date: { gte: (0, import_journal.dayOf)(`${y}-01-01`) } }, _sum: { fee: true, net: true } }),
    import_prisma.prisma.cheque.groupBy({ by: ["direction", "status"], _sum: { amount: true }, _count: true }),
    import_prisma.prisma.cheque.count({ where: { OR: [{ direction: "IN", status: { in: ["RECEIVED", "IN_SAFE", "READY"] } }, { direction: "OUT", status: { in: ["ISSUED", "DELIVERED", "DUE"] } }], dueDate: { gte: todayD, lte: (0, import_dates.addDays)(todayD, cfg.chequeDueDays) } } }),
    import_prisma.prisma.cheque.count({ where: { OR: [{ direction: "IN", status: { in: ["RECEIVED", "IN_SAFE", "READY"] } }, { direction: "OUT", status: { in: ["ISSUED", "DELIVERED", "DUE"] } }], dueDate: { lt: todayD } } }),
    import_prisma.prisma.cheque.count({ where: { status: "UNDER_COLLECTION", updatedAt: { lt: (0, import_dates.addDays)(/* @__PURE__ */ new Date(), -cfg.collectionLateDays) } } }),
    import_prisma.prisma.accountingEvent.count({ where: { status: "FAILED" } }),
    import_prisma.prisma.journalEntry.count({ where: { status: "DRAFT" } }),
    import_prisma.prisma.cashCount.count({ where: { status: "PENDING" } }),
    import_prisma.prisma.invoice.count({ where: { status: "OVERDUE" } }),
    import_prisma.prisma.payrollRun.count({ where: { status: "APPROVED" } }),
    import_prisma.prisma.visaTransaction.count({ where: { status: "REVIEW" } })
  ]);
  const cs = (dir, st) => chq.filter((c) => c.direction === dir && st.includes(c.status)).reduce((t2, c) => t2 + (0, import_money.D)(c._sum.amount).toNumber(), 0);
  const bounced = chq.filter((c) => c.status === "BOUNCED").reduce((t2, c) => t2 + c._count, 0);
  const alerts = [
    visaLate && { level: "warning", key: "visaLate", n: visaLate, link: "/accounting/visa?late=true" },
    vis && { level: "warning", key: "visaReview", n: vis, link: "/accounting/visa" },
    chqDue && { level: "info", key: "chequesDue", n: chqDue, link: "/accounting/cheques?alert=due" },
    chqOver && { level: "danger", key: "chequesOverdue", n: chqOver, link: "/accounting/cheques?alert=overdue" },
    chqCollect && { level: "warning", key: "chequesCollecting", n: chqCollect, link: "/accounting/cheques?alert=collecting" },
    bounced && { level: "danger", key: "chequesBounced", n: bounced, link: "/accounting/cheques?alert=bounced" },
    countsPending && { level: "warning", key: "cashCounts", n: countsPending, link: "/accounting/treasury?tab=counts" },
    overdueInv && { level: "info", key: "overdueInvoices", n: overdueInv, link: "/accounting/aging?type=patients" },
    failed && { level: "danger", key: "linkFailed", n: failed, link: "/accounting/integration?status=FAILED" },
    waiting && { level: "warning", key: "draftEntries", n: waiting, link: "/accounting/journal?status=DRAFT" },
    payable && { level: "info", key: "payrollUnpaid", n: payable, link: "/accounting/payroll" },
    !cfg.startDate && { level: "info", key: "notStarted", n: 0, link: "/accounting/settings" }
  ].filter(Boolean);
  const m = await (0, import_link.loadMapping)().catch(() => null);
  const rowById = new Map(rowsY.map((r) => [r.id, r]));
  const sumOf = (ids, side = "DEBIT") => {
    const set = new Set(ids.filter(Boolean));
    const inside = (id) => {
      for (let p = rowById.get(id)?.parentId; p; p = rowById.get(p)?.parentId) if (set.has(p)) return true;
      return false;
    };
    const dr = [...set].filter((id) => !inside(id)).reduce((t2, id) => {
      const r = rowById.get(id);
      return t2 + (r ? r.nature === "DEBIT" ? r.closing : -r.closing : 0);
    }, 0);
    return Number((side === "DEBIT" ? dr : -dr).toFixed(3)) || 0;
  };
  const roleIds = (key) => {
    let mapped;
    try {
      mapped = m?.role(key);
    } catch {
    }
    return [k(rowsY, key)?.id, mapped];
  };
  const [treasuries, holds, assets, stock, poSum, supPaid] = await Promise.all([
    import_prisma.prisma.treasury.findMany({ select: { kind: true, accountId: true } }),
    import_prisma.prisma.cheque.findMany({ where: { holdAccountId: { not: null } }, distinct: ["direction", "holdAccountId"], select: { direction: true, holdAccountId: true } }),
    import_prisma.prisma.fixedAsset.findMany({ select: { accountId: true, cost: true, status: true, depreciations: { select: { amount: true } } } }),
    import_prisma.prisma.$queryRaw`SELECT SUM(quantity * "purchasePrice") AS v FROM inventory_items WHERE "deletedAt" IS NULL AND "isActive"`,
    import_prisma.prisma.purchaseOrder.aggregate({ where: { status: "RECEIVED" }, _sum: { total: true } }),
    import_prisma.prisma.supplierPayment.aggregate({ where: { voidedAt: null }, _sum: { amount: true } })
  ]);
  const liveAssets = assets.filter((a) => a.status !== "SOLD" && a.status !== "DISPOSED");
  const registers = {
    ap: (0, import_money.D)(poSum._sum.total).sub((0, import_money.D)(supPaid._sum.amount)).toNumber(),
    inventory: Number((0, import_money.D)(stock[0]?.v).toFixed(3)),
    fixedAssets: Number(liveAssets.reduce((t2, a) => t2.add(a.cost).sub(a.depreciations.reduce((x, d) => x.add(d.amount), (0, import_money.D)(0))), (0, import_money.D)(0)).toFixed(3)),
    visaClearing: Number((0, import_money.D)(visaOpen._sum.amount).sub((0, import_money.D)(visaOpen._sum.settled)).toFixed(3)),
    chequesOnHand: cs("IN", ["RECEIVED", "IN_SAFE", "READY"]),
    chequesCollecting: cs("IN", ["DEPOSITED", "UNDER_COLLECTION"]),
    chequesIssued: cs("OUT", ["ISSUED", "DELIVERED", "DUE"])
  };
  const hold = (dir) => holds.filter((h) => h.direction === dir).map((h) => h.holdAccountId);
  const cfgMaps = m?.cfg;
  res.json({
    revenue: { today: pl(rowsD, "REVENUE"), month: pl(rowsM, "REVENUE"), year: pl(rowsY, "REVENUE") },
    expense: { today: pl(rowsD, "EXPENSE"), month: pl(rowsM, "EXPENSE"), year: pl(rowsY, "EXPENSE") },
    balances: {
      cash: sumOf(treasuries.filter((x) => x.kind === "CASH").map((x) => x.accountId)),
      banks: sumOf(treasuries.filter((x) => x.kind === "BANK").map((x) => x.accountId)),
      visaClearing: sumOf([...roleIds("VISA_CLEARING")]),
      arPatients: sumOf([...roleIds("AR_PATIENTS")]),
      arInsurance: sumOf([...roleIds("AR_INSURANCE"), ...Object.values(cfgMaps?.insuranceAccounts ?? {})]),
      ap: sumOf([...roleIds("AP_SUPPLIERS"), ...Object.values(cfgMaps?.supplierAccounts ?? {})], "CREDIT"),
      salariesPayable: sumOf([...roleIds("SALARIES_PAYABLE")], "CREDIT"),
      inventory: sumOf([...roleIds("INVENTORY")]),
      // The fixed-asset group, every account an asset was booked to (wherever it sits) and accumulated depreciation.
      fixedAssets: sumOf([k(rowsY, "FIXED_ASSETS_GROUP")?.id, ...new Set(assets.map((a) => a.accountId)), ...roleIds("ACCUM_DEPRECIATION")]),
      chequesOnHand: sumOf([...roleIds("CHEQUES_ON_HAND"), ...hold("IN")]),
      chequesCollecting: sumOf([...roleIds("CHEQUES_UNDER_COLLECTION")]),
      chequesIssued: sumOf([...roleIds("CHEQUES_ISSUED"), ...hold("OUT")], "CREDIT")
    },
    registers,
    visa: { notReached: (0, import_money.D)(visaOpen._sum.amount).sub((0, import_money.D)(visaOpen._sum.settled)).toNumber(), count: visaOpen._count, fees: (0, import_money.D)(visaFees._sum.fee).toNumber(), reached: (0, import_money.D)(visaFees._sum.net).toNumber() },
    cheques: {
      inReceived: cs("IN", ["RECEIVED", "IN_SAFE", "READY", "DEPOSITED", "UNDER_COLLECTION", "COLLECTED", "BOUNCED"]),
      inSafe: cs("IN", ["RECEIVED", "IN_SAFE", "READY"]),
      collecting: cs("IN", ["DEPOSITED", "UNDER_COLLECTION"]),
      collected: cs("IN", ["COLLECTED"]),
      bounced: cs("IN", ["BOUNCED"]),
      outUnpaid: cs("OUT", ["ISSUED", "DELIVERED", "DUE"])
    },
    charts: {
      months,
      byMethod: byMethod.map((r) => ({ label: r.label, value: (0, import_money.D)(r.v).toNumber() })),
      byCategory: byCat.map((r) => ({ label: r.label, value: (0, import_money.D)(r.v).toNumber() })),
      byDoctor: byDoctor.map((r) => ({ label: docs.find((d) => d.id === r.id)?.fullName ?? "\u0628\u062F\u0648\u0646 \u0637\u0628\u064A\u0628", value: (0, import_money.D)(r.v).toNumber() }))
    },
    alerts,
    startDate: cfg.startDate
  });
}));
analyticsRouter.post("/export/xlsx", (0, import_auth.requirePerm)("accounting.export"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({
    title: import_zod.z.string().max(150),
    sheet: import_zod.z.string().max(31).optional(),
    fileName: import_zod.z.string().max(80).optional(),
    columns: import_zod.z.array(import_zod.z.object({ header: import_zod.z.string().max(80), key: import_zod.z.string().max(40), money: import_zod.z.boolean().optional(), date: import_zod.z.boolean().optional(), width: import_zod.z.number().optional() })).min(1).max(40),
    rows: import_zod.z.array(import_zod.z.record(import_zod.z.string(), import_zod.z.union([import_zod.z.string(), import_zod.z.number(), import_zod.z.null(), import_zod.z.boolean()]))).max(5e4),
    totals: import_zod.z.array(import_zod.z.string()).optional()
  }), req.body);
  const wb = new import_exceljs.default.Workbook();
  wb.creator = "EmergencyPlus Accounting";
  (0, import_xlsx.addSheet)(wb, (b.sheet ?? "\u062A\u0642\u0631\u064A\u0631").replace(/[\\/?*[\]:]/g, " "), b.columns, b.rows, { title: `${b.title} \u2014 ${today()}`, totals: b.totals });
  await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "accounting.export", entityType: "report", entityId: b.fileName ?? "export", summary: `\u062A\u0635\u062F\u064A\u0631 Excel: ${b.title} (${b.rows.length} \u0635\u0641)` });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent((b.fileName ?? "report").replace(/[^\w.-]/g, "_"))}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));
analyticsRouter.post("/fiscal-years/:id/close", (0, import_auth.requirePerm)("accounting.periods.manage"), (0, import_http.ah)(async (req, res) => {
  const r = await import_prisma.prisma.$transaction(async (tx) => {
    const y = await tx.fiscalYear.findUnique({ where: { id: req.params.id }, include: { periods: true } });
    if (!y) throw (0, import_errors.notFound)("\u0627\u0644\u0633\u0646\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    if (y.status === "CLOSED") throw (0, import_errors.badRequest)("\u0627\u0644\u0633\u0646\u0629 \u0645\u0642\u0641\u0644\u0629 \u0645\u0633\u0628\u0642\u0627\u064B");
    if (await tx.journalEntry.count({ where: { status: "DRAFT", date: { gte: y.startDate, lte: y.endDate } } })) throw (0, import_errors.badRequest)("\u0641\u064A \u0627\u0644\u0633\u0646\u0629 \u0642\u064A\u0648\u062F \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F");
    const last = y.periods.find((p) => p.endDate.getTime() === y.endDate.getTime());
    if (last?.status === "CLOSED") await tx.fiscalPeriod.update({ where: { id: last.id }, data: { status: "OPEN" } });
    await tx.fiscalYear.update({ where: { id: y.id }, data: { status: "CLOSED", closedAt: /* @__PURE__ */ new Date(), closedById: req.ctx.userId } });
    const done = await (0, import_link.postDoc)(tx, "year-close", y.id);
    await tx.fiscalPeriod.updateMany({ where: { fiscalYearId: y.id }, data: { status: "CLOSED", closedAt: /* @__PURE__ */ new Date(), closedById: req.ctx.userId } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "fiscal_year.close", entityType: "fiscal_year", entityId: y.id, summary: `\u0625\u0642\u0641\u0627\u0644 ${y.name}` });
    return done;
  });
  res.json(r);
}));
analyticsRouter.post("/fiscal-years/:id/reopen", (0, import_auth.requirePerm)("accounting.periods.reopen"), (0, import_http.ah)(async (req, res) => {
  const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(3, "\u0633\u0628\u0628 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0641\u062A\u062D \u0645\u0637\u0644\u0648\u0628").max(300) }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const y = await tx.fiscalYear.findUnique({ where: { id: req.params.id }, include: { periods: true } });
    if (!y || y.status !== "CLOSED") throw (0, import_errors.badRequest)("\u0627\u0644\u0633\u0646\u0629 \u063A\u064A\u0631 \u0645\u0642\u0641\u0644\u0629");
    const last = y.periods.find((p) => p.endDate.getTime() === y.endDate.getTime());
    if (last) await tx.fiscalPeriod.update({ where: { id: last.id }, data: { status: "OPEN", reopenedAt: /* @__PURE__ */ new Date(), reopenedById: req.ctx.userId, reopenReason: reason } });
    await tx.fiscalYear.update({ where: { id: y.id }, data: { status: "OPEN", closedAt: null } });
    await (0, import_link.postDoc)(tx, "year-close", y.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "fiscal_year.reopen", entityType: "fiscal_year", entityId: y.id, summary: `\u0625\u0639\u0627\u062F\u0629 \u0641\u062A\u062D ${y.name}: ${reason}` });
  });
  res.json({ ok: true });
}));
analyticsRouter.get("/audit", (0, import_auth.requirePerm)("accounting.settings"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ page: import_zod.z.coerce.number().int().min(1).default(1), q: import_zod.z.string().optional(), from: day.optional(), to: day.optional() }), req.query);
  const types = ["journal_entry", "account", "voucher", "treasury", "treasury_transfer", "cash_count", "visa_settlement", "visa_transaction", "cheque", "cheque_count", "salary_profile", "payroll_run", "employee_advance", "fixed_asset", "fiscal_year", "fiscal_period", "bank_reconciliation", "report", "setting"];
  const where = {
    entityType: { in: types },
    ...q.q && { summary: { contains: q.q, mode: "insensitive" } },
    ...(q.from || q.to) && { createdAt: { ...q.from && { gte: /* @__PURE__ */ new Date(`${q.from}T00:00:00`) }, ...q.to && { lte: /* @__PURE__ */ new Date(`${q.to}T23:59:59.999`) } } }
  };
  const [items, total] = await Promise.all([import_prisma.prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * 50, take: 50 }), import_prisma.prisma.auditLog.count({ where })]);
  res.json({ items, total, page: q.page, pageSize: 50, pageCount: Math.max(1, Math.ceil(total / 50)) });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  analyticsRouter
});
