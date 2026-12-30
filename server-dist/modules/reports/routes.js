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
  reportsRouter: () => reportsRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_money = require("../../lib/money");
var import_settings = require("../../lib/settings");
var import_cashier = require("../billing/cashier");
var import_extra = require("./extra");
var import_invoiceDetails = require("./invoiceDetails");
const reportsRouter = (0, import_express.Router)();
reportsRouter.use(import_extra.extraReportsRouter);
reportsRouter.use(import_invoiceDetails.invoiceDetailsRouter);
const rangeQuery = import_zod.z.object({
  from: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  doctorId: import_zod.z.string().uuid().optional(),
  q: import_zod.z.string().trim().optional()
});
const LIMIT = 5e3;
reportsRouter.get(
  "/patients",
  (0, import_auth.requirePerm)("reports.patients"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(rangeQuery, req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    const visitWhere = {
      queueDate: { gte: (0, import_dates.dateOnly)(q.from), lte: (0, import_dates.dateOnly)(q.to) },
      status: { notIn: ["CANCELLED", "NO_SHOW"] },
      ...q.doctorId && { doctorId: q.doctorId },
      ...q.q && { patient: { OR: [{ fullName: { contains: q.q, mode: "insensitive" } }, { phone: { contains: q.q } }] } }
    };
    const [visits, newPatients, diagnoses] = await Promise.all([
      import_prisma.prisma.visit.findMany({
        where: visitWhere,
        orderBy: { arrivedAt: "desc" },
        take: LIMIT,
        select: {
          id: true,
          visitNumber: true,
          arrivedAt: true,
          status: true,
          patient: { select: { id: true, fullName: true, phone: true, fileNumber: true, gender: true, dateOfBirth: true, createdAt: true } },
          doctor: { select: { fullName: true } },
          visitType: { select: { name: true } }
        }
      }),
      import_prisma.prisma.patient.count({ where: { createdAt: { gte: from, lte: to }, deletedAt: null } }),
      import_prisma.prisma.diagnosis.groupBy({
        by: ["description", "icd10Code"],
        where: { deletedAt: null, createdAt: { gte: from, lte: to } },
        _count: true,
        orderBy: { _count: { description: "desc" } },
        take: 10
      })
    ]);
    const patientIds = new Set(visits.map((v) => v.patient.id));
    const newIds = new Set(visits.filter((v) => v.patient.createdAt >= from).map((v) => v.patient.id));
    const byDay = /* @__PURE__ */ new Map();
    const byGender = { MALE: 0, FEMALE: 0 };
    const byType = /* @__PURE__ */ new Map();
    const ageGroups = { "0-12": 0, "13-17": 0, "18-39": 0, "40-59": 0, "60+": 0, "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F": 0 };
    const seen = /* @__PURE__ */ new Set();
    for (const v of visits) {
      const day = (0, import_dates.ymd)(v.arrivedAt);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
      byType.set(v.visitType?.name ?? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F", (byType.get(v.visitType?.name ?? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F") ?? 0) + 1);
      if (seen.has(v.patient.id)) continue;
      seen.add(v.patient.id);
      byGender[v.patient.gender]++;
      const age = (0, import_dates.ageFrom)(v.patient.dateOfBirth);
      const g = age == null ? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F" : age <= 12 ? "0-12" : age <= 17 ? "13-17" : age <= 39 ? "18-39" : age <= 59 ? "40-59" : "60+";
      ageGroups[g]++;
    }
    res.json({
      summary: { visits: visits.length, uniquePatients: patientIds.size, newPatientsRegistered: newPatients, newPatientsSeen: newIds.size, returningPatients: patientIds.size - newIds.size },
      byDay: [...byDay.entries()].sort().map(([day, count]) => ({ day, count })),
      byGender,
      ageGroups,
      byVisitType: [...byType.entries()].map(([name, count]) => ({ name, count })),
      topDiagnoses: diagnoses.map((d) => ({ description: d.description, icd10Code: d.icd10Code, count: d._count })),
      rows: visits.map((v) => ({ ...v, isNew: v.patient.createdAt >= from })),
      truncated: visits.length >= LIMIT
    });
  })
);
reportsRouter.get(
  "/doctors",
  (0, import_auth.requirePerm)("reports.doctors"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(rangeQuery, req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    const rows = await import_prisma.prisma.$queryRaw`
      SELECT u.id AS "doctorId", u."fullName", u.specialty,
             COUNT(v.id) AS visits, COUNT(DISTINCT v."patientId") AS patients,
             COUNT(v.id) FILTER (WHERE v.status = 'COMPLETED') AS completed,
             AVG(EXTRACT(EPOCH FROM (v."completedAt" - v."doctorStartedAt")) / 60) FILTER (WHERE v."completedAt" IS NOT NULL AND v."doctorStartedAt" IS NOT NULL) AS "avgMinutes"
      FROM users u
      LEFT JOIN visits v ON v."doctorId" = u.id AND v."queueDate" BETWEEN ${(0, import_dates.dateOnly)(q.from)} AND ${(0, import_dates.dateOnly)(q.to)} AND v.status NOT IN ('CANCELLED', 'NO_SHOW')
      WHERE u."staffType" = 'DOCTOR' AND u."deletedAt" IS NULL ${q.doctorId ? import_client.Prisma.sql`AND u.id = ${q.doctorId}` : import_client.Prisma.empty}
      GROUP BY u.id ORDER BY visits DESC`;
    const revenue = await import_prisma.prisma.invoice.groupBy({
      by: ["doctorId"],
      where: { status: { notIn: ["DRAFT", "CANCELLED"] }, issuedAt: { gte: from, lte: to } },
      _sum: { total: true, paidAmount: true, refundedAmount: true, balance: true },
      _count: true
    });
    res.json({
      rows: rows.map((r) => {
        const rev = revenue.find((x) => x.doctorId === r.doctorId);
        return {
          doctorId: r.doctorId,
          fullName: r.fullName,
          specialty: r.specialty,
          visits: Number(r.visits),
          patients: Number(r.patients),
          completed: Number(r.completed),
          avgMinutes: r.avgMinutes ? Math.round(Number(r.avgMinutes)) : null,
          invoices: rev?._count ?? 0,
          revenue: (0, import_money.num)(rev?._sum.total),
          collected: (0, import_money.num)(rev?._sum.paidAmount) - (0, import_money.num)(rev?._sum.refundedAmount),
          outstanding: (0, import_money.num)(rev?._sum.balance)
        };
      })
    });
  })
);
reportsRouter.get(
  "/financial",
  (0, import_auth.requirePerm)("reports.financial"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(rangeQuery, req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    const [summary, byCategory, expensesByCategory, invoices, discounts] = await Promise.all([
      (0, import_cashier.financialSummary)(from, to),
      import_prisma.prisma.$queryRaw`
        SELECT ii.category, SUM(ii."lineTotal") AS amount, SUM(ii.quantity) AS qty FROM invoice_items ii JOIN invoices i ON i.id = ii."invoiceId"
        WHERE i.status NOT IN ('DRAFT', 'CANCELLED') AND i."issuedAt" BETWEEN ${from} AND ${to} GROUP BY ii.category ORDER BY amount DESC`,
      import_prisma.prisma.$queryRaw`
        SELECT c.name, SUM(e.amount) AS amount, COUNT(*) AS count FROM expenses e JOIN expense_categories c ON c.id = e."categoryId"
        WHERE e."voidedAt" IS NULL AND e."expenseDate" BETWEEN ${(0, import_dates.dateOnly)(q.from)} AND ${(0, import_dates.dateOnly)(q.to)} GROUP BY c.name ORDER BY amount DESC`,
      import_prisma.prisma.invoice.findMany({
        where: { status: { notIn: ["DRAFT"] }, issuedAt: { gte: from, lte: to }, ...q.doctorId && { doctorId: q.doctorId } },
        orderBy: { issuedAt: "desc" },
        take: LIMIT,
        select: {
          id: true,
          invoiceNumber: true,
          issuedAt: true,
          status: true,
          subtotal: true,
          discountTotal: true,
          taxTotal: true,
          total: true,
          paidAmount: true,
          refundedAmount: true,
          balance: true,
          patient: { select: { fullName: true, fileNumber: true } },
          doctor: { select: { fullName: true } }
        }
      }),
      import_prisma.prisma.invoice.findMany({
        where: { status: { notIn: ["DRAFT", "CANCELLED"] }, issuedAt: { gte: from, lte: to }, discountTotal: { gt: 0 } },
        select: { id: true, invoiceNumber: true, issuedAt: true, discountTotal: true, subtotal: true, patient: { select: { fullName: true } }, createdById: true },
        orderBy: { discountTotal: "desc" },
        take: 200
      })
    ]);
    res.json({
      summary,
      revenueByCategory: byCategory.map((c) => ({ category: c.category, amount: (0, import_money.num)(c.amount), quantity: (0, import_money.num)(c.qty) })),
      expensesByCategory: [
        ...expensesByCategory.map((e) => ({ name: e.name, amount: (0, import_money.num)(e.amount), count: Number(e.count) })),
        ...summary.supplierPaymentCount ? [{ name: "\u062F\u0641\u0639\u0627\u062A \u0627\u0644\u0645\u0648\u0631\u062F\u064A\u0646", amount: summary.supplierPayments, count: summary.supplierPaymentCount }] : []
      ],
      invoices,
      discounts
    });
  })
);
reportsRouter.get(
  "/inventory",
  (0, import_auth.requirePerm)("reports.inventory"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(rangeQuery, req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    const { expiryAlertDays } = await (0, import_settings.getSetting)("inventory");
    const today = (0, import_dates.dateOnly)();
    const [items, movements, counts] = await Promise.all([
      import_prisma.prisma.inventoryItem.findMany({
        where: { deletedAt: null, isActive: true, ...q.q && { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { sku: { contains: q.q, mode: "insensitive" } }] } },
        include: { category: { select: { name: true } }, unit: { select: { symbol: true, name: true } }, supplier: { select: { name: true } } },
        orderBy: { name: "asc" },
        take: LIMIT
      }),
      import_prisma.prisma.inventoryTransaction.groupBy({ by: ["type"], where: { createdAt: { gte: from, lte: to } }, _sum: { quantity: true }, _count: true }),
      import_prisma.prisma.stockCount.findMany({
        where: { createdAt: { gte: from, lte: to } },
        include: { items: { where: { difference: { not: 0 } }, include: { item: { select: { name: true, purchasePrice: true } } } } },
        orderBy: { createdAt: "desc" }
      })
    ]);
    const soon = (0, import_dates.addDays)(today, expiryAlertDays);
    const rows = items.map((i) => ({
      ...i,
      value: (0, import_money.num)(i.quantity) * (0, import_money.num)(i.purchasePrice),
      isLow: (0, import_money.num)(i.quantity) <= (0, import_money.num)(i.minQuantity),
      isExpired: !!i.expiryDate && i.expiryDate < today,
      isExpiring: !!i.expiryDate && i.expiryDate >= today && i.expiryDate <= soon
    }));
    res.json({
      summary: {
        items: rows.length,
        stockValue: rows.reduce((a, r) => a + r.value, 0),
        low: rows.filter((r) => r.isLow).length,
        expired: rows.filter((r) => r.isExpired).length,
        expiring: rows.filter((r) => r.isExpiring).length
      },
      rows,
      movements: movements.map((m) => ({ type: m.type, count: m._count, quantity: (0, import_money.num)(m._sum.quantity) })),
      stockCounts: counts.map((c) => ({
        id: c.id,
        countNumber: c.countNumber,
        status: c.status,
        createdAt: c.createdAt,
        approvedAt: c.approvedAt,
        differences: c.items.map((i) => ({ name: i.item.name, system: (0, import_money.num)(i.systemQuantity), counted: (0, import_money.num)(i.countedQuantity), difference: (0, import_money.num)(i.difference), value: (0, import_money.num)(i.difference) * (0, import_money.num)(i.item.purchasePrice) }))
      }))
    });
  })
);
reportsRouter.get(
  "/attendance",
  (0, import_auth.requirePerm)("reports.attendance"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(rangeQuery.extend({ userId: import_zod.z.string().uuid().optional() }), req.query);
    const range = { gte: (0, import_dates.dateOnly)(q.from), lte: (0, import_dates.dateOnly)(q.to) };
    const [users, assignments, attendance, leaves] = await Promise.all([
      import_prisma.prisma.user.findMany({ where: { deletedAt: null, ...q.userId && { id: q.userId } }, select: { id: true, fullName: true, staffType: true }, orderBy: { fullName: "asc" } }),
      import_prisma.prisma.shiftAssignment.groupBy({ by: ["userId"], where: { date: range }, _count: true }),
      import_prisma.prisma.attendance.findMany({ where: { date: range }, select: { userId: true, status: true, lateMinutes: true, earlyLeaveMinutes: true, workedMinutes: true } }),
      import_prisma.prisma.leave.findMany({ where: { status: "APPROVED", startDate: { lte: range.lte }, endDate: { gte: range.gte } } })
    ]);
    const rows = users.map((u) => {
      const recs = attendance.filter((a) => a.userId === u.id);
      const leaveDays = leaves.filter((l) => l.userId === u.id).reduce((a, l) => {
        const s = l.startDate > range.gte ? l.startDate : range.gte;
        const e = l.endDate < range.lte ? l.endDate : range.lte;
        return a + Math.round((e.getTime() - s.getTime()) / 864e5) + 1;
      }, 0);
      return {
        userId: u.id,
        fullName: u.fullName,
        staffType: u.staffType,
        scheduled: assignments.find((a) => a.userId === u.id)?._count ?? 0,
        present: recs.filter((r) => ["PRESENT", "LATE", "EARLY_LEAVE", "LATE_AND_EARLY"].includes(r.status)).length,
        late: recs.filter((r) => r.lateMinutes > 0).length,
        lateMinutes: recs.reduce((a, r) => a + r.lateMinutes, 0),
        earlyLeave: recs.filter((r) => r.earlyLeaveMinutes > 0).length,
        earlyLeaveMinutes: recs.reduce((a, r) => a + r.earlyLeaveMinutes, 0),
        absent: recs.filter((r) => r.status === "ABSENT").length,
        leaveDays,
        workedHours: Math.round(recs.reduce((a, r) => a + r.workedMinutes, 0) / 60 * 10) / 10
      };
    }).filter((r) => q.userId || r.scheduled || r.present || r.absent || r.leaveDays);
    res.json({ rows });
  })
);
reportsRouter.get(
  "/lab-costs",
  (0, import_auth.requirePerm)("reports.financial"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(rangeQuery, req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to);
    const orders = await import_prisma.prisma.labOrder.findMany({
      where: { status: { not: "CANCELLED" }, requestedAt: { gte: from, lte: to } },
      orderBy: { requestedAt: "asc" },
      take: LIMIT,
      select: {
        id: true,
        orderNumber: true,
        requestedAt: true,
        status: true,
        patient: { select: { id: true, fullName: true, fileNumber: true } },
        items: { select: { id: true, testName: true, labCost: true, labTest: { select: { id: true, code: true, name: true, labCost: true, serviceId: true } } } }
      }
    });
    const cost = (i) => i.labCost ?? i.labTest.labCost;
    const byTest = /* @__PURE__ */ new Map();
    for (const o of orders) for (const i of o.items) {
      const r = byTest.get(i.labTest.id) ?? { labTestId: i.labTest.id, code: i.labTest.code, name: i.labTest.name, count: 0, cost: 0, unpriced: 0, serviceId: i.labTest.serviceId, revenue: 0 };
      r.count += 1;
      const c = cost(i);
      if (c == null) r.unpriced += 1;
      else r.cost += (0, import_money.num)(c);
      byTest.set(i.labTest.id, r);
    }
    const serviceIds = [...byTest.values()].map((r) => r.serviceId).filter(Boolean);
    const billed = serviceIds.length ? await import_prisma.prisma.invoiceItem.groupBy({
      by: ["serviceId"],
      where: { serviceId: { in: serviceIds }, invoice: { status: { notIn: ["DRAFT", "CANCELLED"] }, issuedAt: { gte: from, lte: to } } },
      _sum: { lineTotal: true }
    }) : [];
    for (const r of byTest.values()) r.revenue = (0, import_money.num)(billed.find((b) => b.serviceId === r.serviceId)?._sum.lineTotal);
    const tests = [...byTest.values()].map(({ serviceId, ...r }) => ({ ...r, cost: Math.round(r.cost * 1e3) / 1e3, margin: Math.round((r.revenue - r.cost) * 1e3) / 1e3 })).sort((a, b) => b.cost - a.cost);
    const rows = orders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      requestedAt: o.requestedAt,
      status: o.status,
      patient: o.patient,
      tests: o.items.map((i) => ({ name: i.testName, cost: cost(i) == null ? null : (0, import_money.num)(cost(i)) })),
      cost: Math.round(o.items.reduce((t, i) => t + (0, import_money.num)(cost(i)), 0) * 1e3) / 1e3
    }));
    const sum = (k) => Math.round(tests.reduce((t, r) => t + r[k], 0) * 1e3) / 1e3;
    res.json({ totals: { tests: sum("count"), orders: orders.length, owedToLab: sum("cost"), revenue: sum("revenue"), margin: Math.round((sum("revenue") - sum("cost")) * 1e3) / 1e3, unpriced: sum("unpriced") }, tests, orders: rows });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  reportsRouter
});
