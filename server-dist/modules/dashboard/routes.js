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
  dashboardRouter: () => dashboardRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_settings = require("../../lib/settings");
var import_cashier = require("../billing/cashier");
var import_money = require("../../lib/money");
var import_context = require("../../auth/context");
var import_env = require("../../config/env");
var import_backups = require("../system/backups");
const dashboardRouter = (0, import_express.Router)();
dashboardRouter.get(
  "/admin",
  (0, import_auth.requirePerm)("dashboard.admin"),
  (0, import_http.ah)(async (_req, res) => {
    const today = (0, import_dates.dateOnly)();
    const from = (0, import_dates.startOfDay)(), to = (0, import_dates.endOfDay)();
    const since = (0, import_dates.startOfDay)((0, import_dates.addDays)(/* @__PURE__ */ new Date(), -13));
    const { expiryAlertDays } = await (0, import_settings.getSetting)("inventory");
    const [
      visitsByStatus,
      patientsToday,
      newPatients,
      finance,
      pendingLabs,
      upcoming,
      lowStock,
      expiring,
      doctorsOnShift,
      doctorsCheckedIn,
      visitsSeries,
      revenueSeries,
      expenseSeries,
      byDoctor
    ] = await Promise.all([
      import_prisma.prisma.visit.groupBy({ by: ["status"], where: { queueDate: today }, _count: true }),
      import_prisma.prisma.visit.findMany({ where: { queueDate: today, status: { notIn: ["CANCELLED"] } }, distinct: ["patientId"], select: { patientId: true } }),
      import_prisma.prisma.patient.count({ where: { createdAt: { gte: from, lte: to }, deletedAt: null } }),
      (0, import_cashier.financialSummary)(from, to),
      import_prisma.prisma.labOrder.count({ where: { status: { in: ["REQUESTED", "SAMPLE_COLLECTED", "PROCESSING"] } } }),
      import_prisma.prisma.appointment.findMany({
        where: { startAt: { gte: /* @__PURE__ */ new Date(), lte: (0, import_dates.addDays)(to, 1) }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
        include: { patient: { select: { id: true, fullName: true, phone: true } }, doctor: { select: { fullName: true } } },
        orderBy: { startAt: "asc" },
        take: 8
      }),
      import_prisma.prisma.$queryRaw`
        SELECT id, name, quantity, "minQuantity" FROM inventory_items
        WHERE "deletedAt" IS NULL AND "isActive" AND quantity <= "minQuantity" ORDER BY quantity ASC LIMIT 8`,
      import_prisma.prisma.inventoryItem.count({ where: { deletedAt: null, isActive: true, quantity: { gt: 0 }, expiryDate: { lte: (0, import_dates.addDays)(today, expiryAlertDays) } } }),
      import_prisma.prisma.shiftAssignment.findMany({ where: { date: today, user: { staffType: "DOCTOR", isActive: true } }, select: { user: { select: { id: true, fullName: true, specialty: true } }, startTime: true, endTime: true } }),
      import_prisma.prisma.attendance.findMany({ where: { date: today, checkIn: { not: null }, checkOut: null, user: { staffType: "DOCTOR" } }, select: { userId: true } }),
      import_prisma.prisma.$queryRaw`
        SELECT to_char("queueDate", 'YYYY-MM-DD') AS day, COUNT(*) AS count FROM visits
        WHERE "queueDate" >= ${(0, import_dates.dateOnly)(since)} AND status <> 'CANCELLED' GROUP BY 1 ORDER BY 1`,
      import_prisma.prisma.$queryRaw`
        SELECT to_char(p."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE ${import_env.env.TZ}, 'YYYY-MM-DD') AS day,
               SUM(CASE WHEN p.type = 'PAYMENT' THEN p.amount ELSE -p.amount END) AS amount
        FROM payments p WHERE p."voidedAt" IS NULL AND p."paidAt" >= ${since} GROUP BY 1 ORDER BY 1`,
      import_prisma.prisma.$queryRaw`
        SELECT to_char("expenseDate", 'YYYY-MM-DD') AS day, SUM(amount) AS amount FROM expenses
        WHERE "voidedAt" IS NULL AND "expenseDate" >= ${(0, import_dates.dateOnly)(since)} GROUP BY 1
        UNION ALL
        SELECT to_char("paidAt" AT TIME ZONE 'UTC' AT TIME ZONE ${import_env.env.TZ}, 'YYYY-MM-DD') AS day, SUM(amount) AS amount FROM supplier_payments
        WHERE "voidedAt" IS NULL AND "paidAt" >= ${since} GROUP BY 1`,
      import_prisma.prisma.visit.groupBy({ by: ["doctorId"], where: { queueDate: today, status: { notIn: ["CANCELLED", "NO_SHOW"] } }, _count: true })
    ]);
    const statusCounts = Object.fromEntries(visitsByStatus.map((v) => [v.status, v._count]));
    const waiting = ["WAITING", "CALLED", "WITH_NURSE", "WITH_DOCTOR", "IN_LAB", "WAITING_PAYMENT"].reduce((a, s) => a + (statusCounts[s] ?? 0), 0);
    const checkedIn = new Set(doctorsCheckedIn.map((d) => d.userId));
    const doctorNames = await import_prisma.prisma.user.findMany({ where: { id: { in: byDoctor.map((d) => d.doctorId).filter(Boolean) } }, select: { id: true, fullName: true } });
    const days = Array.from({ length: 14 }, (_, i) => {
      const d = (0, import_dates.addDays)(since, i);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    });
    const series = days.map((day) => ({
      day,
      visits: Number(visitsSeries.find((v) => v.day === day)?.count ?? 0),
      revenue: (0, import_money.num)(revenueSeries.find((v) => v.day === day)?.amount),
      expenses: expenseSeries.filter((v) => v.day === day).reduce((a, v) => a + (0, import_money.num)(v.amount), 0)
    }));
    res.json({
      patientsToday: patientsToday.length,
      newPatientsToday: newPatients,
      visitsToday: Object.entries(statusCounts).filter(([s]) => s !== "CANCELLED").reduce((a, [, c]) => a + c, 0),
      waiting,
      completedToday: statusCounts.COMPLETED ?? 0,
      statusCounts,
      finance,
      pendingLabs,
      upcomingAppointments: upcoming,
      lowStock: lowStock.map((i) => ({ ...i, quantity: (0, import_money.num)(i.quantity), minQuantity: (0, import_money.num)(i.minQuantity) })),
      expiringCount: expiring,
      doctorsOnShift: doctorsOnShift.flatMap((d) => d.user ? [{ ...d.user, startTime: d.startTime, endTime: d.endTime, checkedIn: checkedIn.has(d.user.id) }] : []),
      visitsByDoctor: byDoctor.map((d) => ({ doctorId: d.doctorId, name: doctorNames.find((n) => n.id === d.doctorId)?.fullName ?? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F", count: d._count })),
      series
    });
  })
);
dashboardRouter.get(
  "/setup",
  (0, import_auth.requirePerm)("dashboard.admin"),
  (0, import_http.ah)(async (_req, res) => {
    const staff = { isActive: true, deletedAt: null };
    const [clinic, services, exam, doctors, others, labTests, drugs, backups] = await Promise.all([
      (0, import_settings.getSetting)("clinic"),
      import_prisma.prisma.service.count({ where: { deletedAt: null } }),
      import_prisma.prisma.service.findUnique({ where: { code: "EXAM" }, select: { createdAt: true, updatedAt: true } }),
      import_prisma.prisma.user.count({ where: { ...staff, staffType: "DOCTOR" } }),
      import_prisma.prisma.user.count({ where: { ...staff, staffType: { notIn: ["ADMIN", "DOCTOR"] } } }),
      import_prisma.prisma.labTest.count({ where: { isActive: true } }),
      import_prisma.prisma.drug.count({ where: { isActive: true } }),
      (0, import_backups.listBackups)()
    ]);
    const lastBackup = backups.items[0]?.createdAt ?? null;
    const items = [
      { key: "clinic", done: clinic.name !== "EmergencyPlus" && !!(clinic.phone || clinic.address), link: "/settings?tab=clinic" },
      { key: "prices", done: services > 1 || !!exam && exam.updatedAt.getTime() - exam.createdAt.getTime() > 2e3, link: "/settings?tab=services" },
      { key: "doctors", done: doctors > 0, link: "/staff/users" },
      { key: "staff", done: others > 0, link: "/staff/users" },
      { key: "labTests", done: labTests > 0, optional: true, link: "/settings?tab=labTests" },
      { key: "drugs", done: drugs > 0, optional: true, link: "/settings?tab=drugs" },
      {
        key: "backup",
        done: !!lastBackup && Date.now() - lastBackup.getTime() < 48 * 36e5,
        optional: !backups.enabled,
        link: "/settings?tab=backups"
      }
    ];
    res.json({ items, lastBackup, backupsEnabled: backups.enabled, backupError: backups.lastError });
  })
);
dashboardRouter.get(
  "/me",
  (0, import_http.ah)(async (req, res) => {
    const ctx = req.ctx;
    const today = (0, import_dates.dateOnly)();
    const mineOnly = !(0, import_context.can)(ctx, "queue.view_all");
    const [queue, labs, appts, results] = await Promise.all([
      (0, import_context.can)(ctx, "queue.view") ? import_prisma.prisma.visit.groupBy({ by: ["status"], where: { queueDate: today, isDirect: false, ...mineOnly && { OR: [{ doctorId: ctx.userId }, { doctorId: null }] } }, _count: true }) : [],
      (0, import_context.can)(ctx, "lab.process") ? import_prisma.prisma.labOrder.count({ where: { status: { in: ["REQUESTED", "SAMPLE_COLLECTED", "PROCESSING"] } } }) : null,
      (0, import_context.can)(ctx, "appointments.view") ? import_prisma.prisma.appointment.count({ where: { startAt: { gte: (0, import_dates.startOfDay)(), lte: (0, import_dates.endOfDay)() }, status: { in: ["SCHEDULED", "CONFIRMED"] }, ...ctx.staffType === "DOCTOR" && { doctorId: ctx.userId } } }) : null,
      ctx.staffType === "DOCTOR" ? import_prisma.prisma.labOrder.count({ where: { doctorId: ctx.userId, status: "COMPLETED", completedAt: { gte: (0, import_dates.startOfDay)() } } }) : null
    ]);
    res.json({ queue: Object.fromEntries(queue.map((q) => [q.status, q._count])), pendingLabs: labs, appointmentsToday: appts, resultsReadyToday: results });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  dashboardRouter
});
