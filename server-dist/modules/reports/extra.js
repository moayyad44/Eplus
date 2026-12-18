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
var extra_exports = {};
__export(extra_exports, {
  extraReportsRouter: () => extraReportsRouter
});
module.exports = __toCommonJS(extra_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_money = require("../../lib/money");
const extraReportsRouter = (0, import_express.Router)();
const q0 = import_zod.z.object({ from: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/), doctorId: import_zod.z.string().uuid().optional(), category: import_zod.z.string().optional() });
const r3 = (v) => Math.round(v * 1e3) / 1e3;
const LOCAL = (col) => import_client.Prisma.sql`(${col} AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Amman')`;
const names = async (ids) => {
  const u = await import_prisma.prisma.user.findMany({ where: { id: { in: [...new Set(ids.filter(Boolean))] } }, select: { id: true, fullName: true } });
  return (id) => u.find((x) => x.id === id)?.fullName ?? "\u2014";
};
extraReportsRouter.get("/services", (0, import_auth.requirePerm)("reports.financial"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(q0, req.query);
  const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
  const rows = await import_prisma.prisma.$queryRaw`
    SELECT s.id AS "serviceId", s.code, s.name, ii.category::text AS category, SUM(ii.quantity) AS qty, COUNT(DISTINCT i.id) AS invoices,
           SUM(ii.quantity * ii."unitPrice") AS gross, SUM(ii.discount) AS discount, SUM(ii."lineTotal") AS net, SUM(ii."insuranceShare") AS insurance, SUM(ii."patientShare") AS patient
    FROM invoice_items ii JOIN invoices i ON i.id = ii."invoiceId" JOIN services s ON s.id = ii."serviceId"
    WHERE i.status NOT IN ('DRAFT','CANCELLED') AND i."issuedAt" BETWEEN ${from} AND ${to}
      ${q.doctorId ? import_client.Prisma.sql`AND i."doctorId" = ${q.doctorId}` : import_client.Prisma.empty} ${q.category ? import_client.Prisma.sql`AND ii.category::text = ${q.category}` : import_client.Prisma.empty}
    GROUP BY s.id, s.code, s.name, ii.category ORDER BY net DESC`;
  const out = rows.map((r) => ({ serviceId: r.serviceId, code: r.code, name: r.name, category: r.category, quantity: (0, import_money.num)(r.qty), invoices: Number(r.invoices), gross: (0, import_money.num)(r.gross), discount: (0, import_money.num)(r.discount), net: (0, import_money.num)(r.net), insurance: (0, import_money.num)(r.insurance), patient: (0, import_money.num)(r.patient), avgPrice: (0, import_money.num)(r.qty) ? r3((0, import_money.num)(r.net) / (0, import_money.num)(r.qty)) : 0 }));
  const total = out.reduce((t, r) => t + r.net, 0);
  const byCategory = /* @__PURE__ */ new Map();
  for (const r of out) byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + r.net);
  res.json({ rows: out.map((r) => ({ ...r, share: total ? Math.round(r.net / total * 1e3) / 10 : 0 })), totals: { quantity: out.reduce((t, r) => t + r.quantity, 0), net: r3(total), discount: r3(out.reduce((t, r) => t + r.discount, 0)), services: out.length }, byCategory: [...byCategory].map(([category, amount]) => ({ category, amount: r3(amount) })).sort((a, b) => b.amount - a.amount) });
}));
extraReportsRouter.get("/collections", (0, import_auth.requirePerm)("reports.financial"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(q0, req.query);
  const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
  const pays = await import_prisma.prisma.payment.findMany({ where: { paidAt: { gte: from, lte: to } }, include: { method: { select: { name: true } }, invoice: { select: { invoiceNumber: true } }, patient: { select: { fullName: true } } }, orderBy: { paidAt: "asc" } });
  const who = await names(pays.flatMap((p) => [p.receivedById, p.voidedById]));
  const live = pays.filter((p) => !p.voidedAt);
  const sign = (p) => (p.type === "REFUND" ? -1 : 1) * (0, import_money.num)(p.amount);
  const methods = [...new Set(live.map((p) => p.method.name))];
  const days = /* @__PURE__ */ new Map();
  for (const p of live) {
    const d = (0, import_dates.ymd)(p.paidAt);
    const r = days.get(d) ?? {};
    r[p.method.name] = r3((r[p.method.name] ?? 0) + sign(p));
    days.set(d, r);
  }
  const cashiers = /* @__PURE__ */ new Map();
  for (const p of live) {
    const k = p.receivedById ?? "-";
    const c = cashiers.get(k) ?? { name: who(p.receivedById), payments: 0, refunds: 0, count: 0 };
    if (p.type === "REFUND") c.refunds += (0, import_money.num)(p.amount);
    else c.payments += (0, import_money.num)(p.amount);
    c.count++;
    cashiers.set(k, c);
  }
  res.json({
    methods,
    byDay: [...days].sort().map(([day, m]) => ({ day, ...m, total: r3(Object.values(m).reduce((a, b) => a + b, 0)) })),
    byCashier: [...cashiers.values()].map((c) => ({ ...c, payments: r3(c.payments), refunds: r3(c.refunds), net: r3(c.payments - c.refunds) })).sort((a, b) => b.net - a.net),
    totals: { payments: r3(live.filter((p) => p.type !== "REFUND").reduce((t, p) => t + (0, import_money.num)(p.amount), 0)), refunds: r3(live.filter((p) => p.type === "REFUND").reduce((t, p) => t + (0, import_money.num)(p.amount), 0)), count: live.length, voided: pays.length - live.length },
    refunds: live.filter((p) => p.type === "REFUND").map((p) => ({ id: p.id, receiptNumber: p.receiptNumber, paidAt: p.paidAt, amount: (0, import_money.num)(p.amount), method: p.method.name, invoiceNumber: p.invoice.invoiceNumber, patient: p.patient.fullName, by: who(p.receivedById), notes: p.notes }))
  });
}));
extraReportsRouter.get("/receivables", (0, import_auth.requirePerm)("reports.financial"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(q0.partial().extend({ payer: import_zod.z.enum(["patient", "insurance", "all"]).default("patient") }), req.query);
  const now = Date.now();
  const inv = await import_prisma.prisma.invoice.findMany({
    where: { status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] }, balance: { gt: 0 }, ...q.doctorId && { doctorId: q.doctorId }, ...q.to && { issuedAt: { lte: (0, import_dates.rangeFromQuery)(q.to, q.to).to } } },
    select: { id: true, invoiceNumber: true, issuedAt: true, dueDate: true, total: true, paidAmount: true, balance: true, payerType: true, patient: { select: { id: true, fullName: true, phone: true, fileNumber: true } }, doctor: { select: { fullName: true } } },
    orderBy: { issuedAt: "asc" },
    take: 5e3
  });
  const rows = inv.map((i) => ({ ...i, total: (0, import_money.num)(i.total), paidAmount: (0, import_money.num)(i.paidAmount), balance: (0, import_money.num)(i.balance), days: i.issuedAt ? Math.floor((now - i.issuedAt.getTime()) / 864e5) : 0 }));
  const b = (d) => d <= 30 ? "b0_30" : d <= 60 ? "b31_60" : d <= 90 ? "b61_90" : "b90";
  const buckets = { b0_30: 0, b31_60: 0, b61_90: 0, b90: 0 };
  for (const r of rows) buckets[b(r.days)] = r3(buckets[b(r.days)] + r.balance);
  const byPatient = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const p = byPatient.get(r.patient.id) ?? { patientId: r.patient.id, name: r.patient.fullName, phone: r.patient.phone, fileNumber: r.patient.fileNumber, invoices: 0, balance: 0, oldest: 0 };
    p.invoices++;
    p.balance = r3(p.balance + r.balance);
    p.oldest = Math.max(p.oldest, r.days);
    byPatient.set(r.patient.id, p);
  }
  res.json({ rows, buckets, total: r3(rows.reduce((t, r) => t + r.balance, 0)), byPatient: [...byPatient.values()].sort((a, b2) => b2.balance - a.balance) });
}));
extraReportsRouter.get("/control", (0, import_auth.requirePerm)("reports.financial"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(q0, req.query);
  const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
  const [cancelled, voided, discounted, backdated] = await Promise.all([
    import_prisma.prisma.invoice.findMany({ where: { status: "CANCELLED", cancelledAt: { gte: from, lte: to } }, select: { id: true, invoiceNumber: true, issuedAt: true, cancelledAt: true, cancelledById: true, cancelReason: true, total: true, createdById: true, patient: { select: { fullName: true } } }, orderBy: { cancelledAt: "desc" } }),
    import_prisma.prisma.payment.findMany({ where: { voidedAt: { gte: from, lte: to } }, select: { id: true, receiptNumber: true, type: true, amount: true, paidAt: true, voidedAt: true, voidedById: true, voidReason: true, receivedById: true, method: { select: { name: true } }, patient: { select: { fullName: true } }, invoice: { select: { invoiceNumber: true } } }, orderBy: { voidedAt: "desc" } }),
    import_prisma.prisma.invoice.findMany({ where: { status: { notIn: ["DRAFT", "CANCELLED"] }, issuedAt: { gte: from, lte: to }, discountTotal: { gt: 0 } }, select: { id: true, invoiceNumber: true, issuedAt: true, subtotal: true, discountTotal: true, createdById: true, patient: { select: { fullName: true } } }, orderBy: { discountTotal: "desc" } }),
    import_prisma.prisma.$queryRaw`
      SELECT i.id, i."invoiceNumber", i."issuedAt", i."issuedRecordedAt", i.total, i."createdById", p."fullName" AS patient FROM invoices i JOIN patients p ON p.id = i."patientId"
      WHERE i."issuedRecordedAt" BETWEEN ${from} AND ${to} AND i."issuedAt" IS NOT NULL AND ${LOCAL(import_client.Prisma.sql`i."issuedAt"`)}::date < ${LOCAL(import_client.Prisma.sql`i."issuedRecordedAt"`)}::date ORDER BY i."issuedRecordedAt" DESC`
  ]);
  const who = await names([...cancelled.flatMap((c) => [c.cancelledById, c.createdById]), ...voided.flatMap((v) => [v.voidedById, v.receivedById]), ...discounted.map((d) => d.createdById), ...backdated.map((b) => b.createdById)]);
  const byUser = /* @__PURE__ */ new Map();
  for (const d of discounted) {
    const k = d.createdById ?? "-";
    const u = byUser.get(k) ?? { name: who(d.createdById), invoices: 0, discount: 0, subtotal: 0 };
    u.invoices++;
    u.discount = r3(u.discount + (0, import_money.num)(d.discountTotal));
    u.subtotal = r3(u.subtotal + (0, import_money.num)(d.subtotal));
    byUser.set(k, u);
  }
  res.json({
    cancelled: cancelled.map((c) => ({ ...c, total: (0, import_money.num)(c.total), patient: c.patient.fullName, cancelledBy: who(c.cancelledById), createdBy: who(c.createdById) })),
    voided: voided.map((v) => ({ ...v, amount: (0, import_money.num)(v.amount), method: v.method.name, patient: v.patient.fullName, invoiceNumber: v.invoice.invoiceNumber, voidedBy: who(v.voidedById), receivedBy: who(v.receivedById) })),
    discountsByUser: [...byUser.values()].map((u) => ({ ...u, percent: u.subtotal ? Math.round(u.discount / u.subtotal * 1e3) / 10 : 0 })).sort((a, b) => b.discount - a.discount),
    discounts: discounted.slice(0, 300).map((d) => ({ ...d, subtotal: (0, import_money.num)(d.subtotal), discountTotal: (0, import_money.num)(d.discountTotal), patient: d.patient.fullName, by: who(d.createdById) })),
    backdated: backdated.map((b) => ({ ...b, total: (0, import_money.num)(b.total), by: who(b.createdById), days: Math.round((new Date((0, import_dates.ymd)(b.issuedRecordedAt)).getTime() - new Date((0, import_dates.ymd)(b.issuedAt)).getTime()) / 864e5) })),
    totals: { cancelled: cancelled.length, cancelledAmount: r3(cancelled.reduce((t, c) => t + (0, import_money.num)(c.total), 0)), voided: voided.length, voidedAmount: r3(voided.reduce((t, v) => t + (0, import_money.num)(v.amount), 0)), discount: r3(discounted.reduce((t, d) => t + (0, import_money.num)(d.discountTotal), 0)), backdated: backdated.length }
  });
}));
extraReportsRouter.get("/appointments", (0, import_auth.requirePerm)("reports.patients"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(q0, req.query);
  const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
  const appts = await import_prisma.prisma.appointment.findMany({ where: { startAt: { gte: from, lte: to }, ...q.doctorId && { doctorId: q.doctorId } }, select: { status: true, startAt: true, doctorId: true, doctor: { select: { fullName: true } } } });
  const byStatus = {};
  const byDoctor = /* @__PURE__ */ new Map();
  const byDay = /* @__PURE__ */ new Map();
  const attended = (s) => s === "ARRIVED" || s === "COMPLETED";
  for (const a of appts) {
    byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
    const d = byDoctor.get(a.doctorId) ?? { name: a.doctor.fullName, total: 0, attended: 0, noShow: 0, cancelled: 0 };
    d.total++;
    if (attended(a.status)) d.attended++;
    if (a.status === "NO_SHOW") d.noShow++;
    if (a.status === "CANCELLED") d.cancelled++;
    byDoctor.set(a.doctorId, d);
    const k = (0, import_dates.ymd)(a.startAt);
    const x = byDay.get(k) ?? { day: k, total: 0, attended: 0, noShow: 0 };
    x.total++;
    if (attended(a.status)) x.attended++;
    if (a.status === "NO_SHOW") x.noShow++;
    byDay.set(k, x);
  }
  const past = appts.filter((a) => a.status !== "CANCELLED" && a.startAt.getTime() < Date.now());
  res.json({
    total: appts.length,
    byStatus,
    attendanceRate: past.length ? Math.round(past.filter((a) => attended(a.status)).length / past.length * 1e3) / 10 : null,
    noShowRate: past.length ? Math.round(past.filter((a) => a.status === "NO_SHOW").length / past.length * 1e3) / 10 : null,
    byDoctor: [...byDoctor.values()].sort((a, b) => b.total - a.total),
    byDay: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))
  });
}));
extraReportsRouter.get("/operations", (0, import_auth.requirePerm)("reports.patients"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(q0, req.query);
  const where = import_client.Prisma.sql`v."queueDate" BETWEEN ${(0, import_dates.dateOnly)(q.from)} AND ${(0, import_dates.dateOnly)(q.to)} AND v.status NOT IN ('CANCELLED','NO_SHOW') ${q.doctorId ? import_client.Prisma.sql`AND v."doctorId" = ${q.doctorId}` : import_client.Prisma.empty}`;
  const mins = (a, b) => import_client.Prisma.sql`AVG(EXTRACT(EPOCH FROM (v.${import_client.Prisma.raw(`"${b}"`)} - v.${import_client.Prisma.raw(`"${a}"`)})) / 60) FILTER (WHERE v.${import_client.Prisma.raw(`"${b}"`)} IS NOT NULL AND v.${import_client.Prisma.raw(`"${b}"`)} >= v.${import_client.Prisma.raw(`"${a}"`)})`;
  const [[avg], heat, byDoctor] = await Promise.all([
    import_prisma.prisma.$queryRaw`
      SELECT COUNT(*) AS visits, ${mins("arrivedAt", "calledAt")} AS "toCall", ${mins("arrivedAt", "doctorStartedAt")} AS "toDoctor", ${mins("doctorStartedAt", "completedAt")} AS "withDoctor", ${mins("arrivedAt", "completedAt")} AS total FROM visits v WHERE ${where}`,
    import_prisma.prisma.$queryRaw`
      SELECT EXTRACT(DOW FROM ${LOCAL(import_client.Prisma.sql`v."arrivedAt"`)})::int AS dow, EXTRACT(HOUR FROM ${LOCAL(import_client.Prisma.sql`v."arrivedAt"`)})::int AS hour, COUNT(*) AS n FROM visits v WHERE ${where} GROUP BY 1, 2`,
    import_prisma.prisma.$queryRaw`
      SELECT u."fullName" AS name, COUNT(*) AS visits, ${mins("arrivedAt", "doctorStartedAt")} AS "toDoctor", ${mins("doctorStartedAt", "completedAt")} AS "withDoctor" FROM visits v LEFT JOIN users u ON u.id = v."doctorId" WHERE ${where} GROUP BY u."fullName" ORDER BY visits DESC`
  ]);
  const m = (v) => v == null ? null : Math.round(Number(v));
  const hours = /* @__PURE__ */ new Map(), days = /* @__PURE__ */ new Map();
  for (const h of heat) {
    hours.set(h.hour, (hours.get(h.hour) ?? 0) + Number(h.n));
    days.set(h.dow, (days.get(h.dow) ?? 0) + Number(h.n));
  }
  res.json({
    visits: Number(avg?.visits ?? 0),
    avg: { toCall: m(avg?.toCall ?? null), toDoctor: m(avg?.toDoctor ?? null), withDoctor: m(avg?.withDoctor ?? null), total: m(avg?.total ?? null) },
    heat: heat.map((h) => ({ dow: h.dow, hour: h.hour, n: Number(h.n) })),
    byHour: [...hours].sort((a, b) => a[0] - b[0]).map(([hour, n]) => ({ hour: `${String(hour).padStart(2, "0")}:00`, n })),
    byWeekday: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dow: d, n: days.get(d) ?? 0 })),
    byDoctor: byDoctor.map((d) => ({ name: d.name ?? "\u2014", visits: Number(d.visits), toDoctor: m(d.toDoctor), withDoctor: m(d.withDoctor) }))
  });
}));
extraReportsRouter.get("/lab", (0, import_auth.requirePerm)("reports.patients"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(q0, req.query);
  const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
  const orders = await import_prisma.prisma.labOrder.findMany({ where: { requestedAt: { gte: from, lte: to }, ...q.doctorId && { doctorId: q.doctorId } }, select: { status: true, priority: true, requestedAt: true, collectedAt: true, completedAt: true, doctorId: true, doctor: { select: { fullName: true } }, items: { select: { testName: true, labTestId: true, results: { select: { flag: true } } } } } });
  const byStatus = {};
  const tests = /* @__PURE__ */ new Map();
  const doctors = /* @__PURE__ */ new Map();
  const tat = [];
  let critical = 0;
  for (const o of orders) {
    byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
    if (o.completedAt) tat.push((o.completedAt.getTime() - o.requestedAt.getTime()) / 36e5);
    const d = doctors.get(o.doctorId) ?? { name: o.doctor.fullName, orders: 0, tests: 0 };
    d.orders++;
    d.tests += o.items.length;
    doctors.set(o.doctorId, d);
    if (o.status === "CANCELLED") continue;
    for (const i of o.items) {
      const t = tests.get(i.labTestId) ?? { name: i.testName, count: 0, abnormal: 0 };
      t.count++;
      if (i.results.some((r) => r.flag && r.flag !== "NORMAL")) t.abnormal++;
      if (i.results.some((r) => r.flag === "CRITICAL")) critical++;
      tests.set(i.labTestId, t);
    }
  }
  tat.sort((a, b) => a - b);
  res.json({
    orders: orders.length,
    tests: [...tests.values()].reduce((t, x) => t + x.count, 0),
    byStatus,
    critical,
    turnaroundHours: tat.length ? { avg: Math.round(tat.reduce((a, b) => a + b, 0) / tat.length * 10) / 10, median: Math.round(tat[Math.floor(tat.length / 2)] * 10) / 10, max: Math.round(tat[tat.length - 1] * 10) / 10 } : null,
    urgent: orders.filter((o) => o.priority !== "NORMAL").length,
    topTests: [...tests.values()].sort((a, b) => b.count - a.count).slice(0, 30),
    byDoctor: [...doctors.values()].sort((a, b) => b.tests - a.tests)
  });
}));
extraReportsRouter.get("/expenses", (0, import_auth.requirePerm)("reports.financial"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(q0.extend({ categoryId: import_zod.z.string().uuid().optional() }), req.query);
  const [rows, supplierPays] = await Promise.all([
    import_prisma.prisma.expense.findMany({ where: { voidedAt: null, expenseDate: { gte: (0, import_dates.dateOnly)(q.from), lte: (0, import_dates.dateOnly)(q.to) }, ...q.categoryId && { categoryId: q.categoryId } }, include: { category: { select: { name: true } }, paymentMethod: { select: { name: true } }, supplier: { select: { name: true } } }, orderBy: { expenseDate: "asc" }, take: 5e3 }),
    q.categoryId ? Promise.resolve([]) : import_prisma.prisma.supplierPayment.findMany({ where: { voidedAt: null, paidAt: { gte: (0, import_dates.rangeFromQuery)(q.from, q.to).from, lte: (0, import_dates.rangeFromQuery)(q.from, q.to).to } }, include: { supplier: { select: { name: true } }, method: { select: { name: true } } }, orderBy: { paidAt: "asc" } })
  ]);
  const who = await names(rows.map((r) => r.createdById));
  const byCat = /* @__PURE__ */ new Map(), byMonth = /* @__PURE__ */ new Map(), byMethod = /* @__PURE__ */ new Map();
  const add = (m, k, v) => m.set(k, r3((m.get(k) ?? 0) + v));
  for (const e of rows) {
    add(byCat, e.category.name, (0, import_money.num)(e.amount));
    add(byMonth, (0, import_dates.ymd)(e.expenseDate).slice(0, 7), (0, import_money.num)(e.amount));
    add(byMethod, e.paymentMethod?.name ?? "\u2014", (0, import_money.num)(e.amount));
  }
  for (const p of supplierPays) {
    add(byCat, "\u062F\u0641\u0639\u0627\u062A \u0627\u0644\u0645\u0648\u0631\u062F\u064A\u0646", (0, import_money.num)(p.amount));
    add(byMonth, (0, import_dates.ymd)(p.paidAt).slice(0, 7), (0, import_money.num)(p.amount));
    add(byMethod, p.method?.name ?? "\u2014", (0, import_money.num)(p.amount));
  }
  const list = [
    ...rows.map((e) => ({ id: e.id, date: (0, import_dates.ymd)(e.expenseDate), category: e.category.name, description: e.description, amount: (0, import_money.num)(e.amount), method: e.paymentMethod?.name ?? "\u2014", supplier: e.supplier?.name ?? null, reference: e.reference, by: who(e.createdById) })),
    ...supplierPays.map((p) => ({ id: p.id, date: (0, import_dates.ymd)(p.paidAt), category: "\u062F\u0641\u0639\u0627\u062A \u0627\u0644\u0645\u0648\u0631\u062F\u064A\u0646", description: p.notes ?? `\u062F\u0641\u0639\u0629 \u0644\u0644\u0645\u0648\u0631\u062F ${p.supplier.name}`, amount: (0, import_money.num)(p.amount), method: p.method?.name ?? "\u2014", supplier: p.supplier.name, reference: p.reference, by: "\u2014" }))
  ].sort((a, b) => a.date.localeCompare(b.date));
  const sorted = (m) => [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  res.json({ rows: list, total: r3(list.reduce((t, r) => t + r.amount, 0)), byCategory: sorted(byCat), byMethod: sorted(byMethod), byMonth: [...byMonth].sort().map(([month, amount]) => ({ month, amount })) });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  extraReportsRouter
});
