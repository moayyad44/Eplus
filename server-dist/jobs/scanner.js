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
var scanner_exports = {};
__export(scanner_exports, {
  runScan: () => runScan,
  startJobs: () => startJobs
});
module.exports = __toCommonJS(scanner_exports);
var import_prisma = require("../lib/prisma");
var import_dates = require("../lib/dates");
var import_settings = require("../lib/settings");
var import_notify = require("../lib/notify");
var import_money = require("../lib/money");
var import_attendance = require("../modules/staff/attendance");
var import_service = require("../modules/einvoice/service");
var import_wallet = require("../modules/ecoin/wallet");
var import_penalty = require("../modules/ecoin/penalty");
var import_link = require("../modules/accounting/link");
var import_actions = require("../modules/shiftx/actions");
var import_sync = require("../modules/growth/sync");
var import_followup = require("../modules/growth/followup");
var import_cmo = require("../modules/growth/cmo");
var import_service2 = require("../modules/whatsapp/service");
async function runScan(now = /* @__PURE__ */ new Date()) {
  const today = (0, import_dates.dateOnly)(now);
  const day = (0, import_dates.ymd)(now);
  const { expiryAlertDays } = await (0, import_settings.getSetting)("inventory");
  const low = await import_prisma.prisma.$queryRaw`
    SELECT id, name, quantity FROM inventory_items WHERE "deletedAt" IS NULL AND "isActive" AND quantity <= "minQuantity"`;
  for (const i of low) {
    await (0, import_notify.notifyPermission)("inventory.view", { type: "LOW_STOCK", title: `\u0627\u0646\u062E\u0641\u0627\u0636 \u0645\u062E\u0632\u0648\u0646: ${i.name}`, body: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 ${(0, import_money.num)(i.quantity)}`, link: `/inventory/items/${i.id}`, dedupeKey: `low:${i.id}:${day}` });
  }
  const week = `${now.getFullYear()}-w${Math.floor((now.getTime() / 864e5 + 4) / 7)}`;
  const expiring = await import_prisma.prisma.inventoryItem.findMany({
    where: { deletedAt: null, isActive: true, quantity: { gt: 0 }, expiryDate: { lte: (0, import_dates.addDays)(today, expiryAlertDays) } },
    select: { id: true, name: true, expiryDate: true }
  });
  for (const i of expiring) {
    const expired = i.expiryDate < today;
    await (0, import_notify.notifyPermission)("inventory.view", {
      type: "EXPIRY",
      title: `${expired ? "\u0635\u0646\u0641 \u0645\u0646\u062A\u0647\u064A \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0629" : "\u0642\u0631\u0628 \u0627\u0646\u062A\u0647\u0627\u0621 \u0635\u0644\u0627\u062D\u064A\u0629"}: ${i.name}`,
      body: `\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0627\u0646\u062A\u0647\u0627\u0621 ${i.expiryDate.toISOString().slice(0, 10)}`,
      link: `/inventory/items/${i.id}`,
      dedupeKey: `exp:${i.id}:${week}`
    });
  }
  const overdue = await import_prisma.prisma.invoice.findMany({
    where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] }, balance: { gt: 0 }, dueDate: { lt: now } },
    select: { id: true, invoiceNumber: true, balance: true, patient: { select: { fullName: true } } }
  });
  if (overdue.length) {
    await import_prisma.prisma.invoice.updateMany({ where: { id: { in: overdue.map((o) => o.id) } }, data: { status: "OVERDUE" } });
    const finance = await (0, import_notify.usersWithPermission)("cashier.view");
    for (const o of overdue) {
      await (0, import_notify.notifyUsers)(finance, { type: "UNPAID_INVOICE", title: `\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u062A\u0623\u062E\u0631\u0629 ${o.invoiceNumber}`, body: `${o.patient.fullName} \u2014 \u0627\u0644\u0645\u062A\u0628\u0642\u064A ${(0, import_money.num)(o.balance)}`, link: `/billing/invoices/${o.id}`, dedupeKey: `overdue:${o.id}` });
    }
  }
  const soon = await import_prisma.prisma.appointment.findMany({
    where: { startAt: { gte: now, lte: new Date(now.getTime() + 60 * 6e4) }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
    include: { patient: { select: { fullName: true } } }
  });
  if (soon.length) {
    const reception = await (0, import_notify.usersWithPermission)("appointments.manage");
    for (const a of soon) {
      const t = a.startAt.toLocaleTimeString("ar-JO", { hour: "2-digit", minute: "2-digit" });
      await (0, import_notify.notifyUsers)([a.doctorId, ...reception], { type: "UPCOMING_APPOINTMENT", title: `\u0645\u0648\u0639\u062F \u0642\u0627\u062F\u0645 \u0627\u0644\u0633\u0627\u0639\u0629 ${t}`, body: a.patient.fullName, link: `/appointments?date=${(0, import_dates.ymd)(a.startAt)}`, dedupeKey: `appt:${a.id}` });
    }
  }
  const { autoAbsent, method } = await (0, import_settings.getSetting)("attendance");
  const roster = method === "ROSTER";
  const openShifts = await import_prisma.prisma.shiftAssignment.findMany({
    where: { date: { gte: (0, import_dates.addDays)(today, -1), lte: today }, userId: { not: null }, attendance: { some: { checkIn: { not: null }, checkOut: null } } },
    include: { user: { select: { id: true, fullName: true } } }
  });
  for (const a of roster ? [] : openShifts) {
    if ((0, import_attendance.shiftWindow)(a).end > now) continue;
    if (!a.userId) continue;
    await (0, import_notify.notifyUsers)([a.userId], { type: "SHIFT_ENDING", title: "\u0627\u0646\u062A\u0647\u0649 \u0627\u0644\u0634\u0641\u062A", body: "\u0644\u0627 \u062A\u0646\u0633\u064E \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0645\u063A\u0627\u062F\u0631\u0629", link: "/staff/attendance", dedupeKey: `shiftend:${a.id}` });
  }
  const yesterday = (0, import_dates.addDays)(today, -1);
  const missing = roster ? [] : await import_prisma.prisma.shiftAssignment.findMany({ where: { date: yesterday, userId: { not: null }, attendance: { none: {} } }, select: { id: true, userId: true } });
  for (const m of missing) {
    if (!m.userId) continue;
    const onLeave = await import_prisma.prisma.leave.findFirst({ where: { userId: m.userId, status: "APPROVED", startDate: { lte: yesterday }, endDate: { gte: yesterday } } });
    if (!onLeave && await import_prisma.prisma.attendance.findFirst({ where: { userId: m.userId, date: yesterday, slot: "day" } })) continue;
    await import_prisma.prisma.attendance.upsert({
      where: { userId_date_slot: { userId: m.userId, date: yesterday, slot: m.id } },
      create: { userId: m.userId, date: yesterday, slot: m.id, shiftAssignmentId: m.id, status: onLeave ? "LEAVE" : autoAbsent ? "ABSENT" : "NO_RECORD", notes: "\u062A\u0633\u062C\u064A\u0644 \u062A\u0644\u0642\u0627\u0626\u064A" },
      update: {}
    });
  }
  await (0, import_wallet.processExpiry)(now).catch((e) => console.error("[ecoin expiry]", e));
  await (0, import_actions.expireStaleRequests)(now).catch((e) => console.error("[shift requests]", e));
  await (0, import_penalty.evaluatePenalties)(now).catch((e) => console.error("[ecoin penalties]", e));
  await (0, import_link.processPending)().catch((e) => console.error("[accounting link]", e));
  const insExpiring = await import_prisma.prisma.patientInsurance.findMany({
    where: { deletedAt: null, status: "ACTIVE", endDate: { not: null, gte: (0, import_dates.addDays)(today, -30), lte: (0, import_dates.addDays)(today, 7) } },
    include: { patient: { select: { id: true, fullName: true } }, company: { select: { nameAr: true } } }
  });
  for (const m of insExpiring) {
    const days = Math.round((m.endDate.getTime() - today.getTime()) / 864e5);
    await (0, import_notify.notifyPermission)("insurance.update", {
      type: "INSURANCE",
      title: days < 0 ? `\u062A\u0623\u0645\u064A\u0646 \u0645\u0646\u062A\u0647\u064A: ${m.patient.fullName}` : `\u064A\u0646\u062A\u0647\u064A \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u062E\u0644\u0627\u0644 ${days} \u064A\u0648\u0645: ${m.patient.fullName}`,
      body: `${m.company.nameAr} \u2014 \u0639\u0636\u0648\u064A\u0629 ${m.memberId} \u2014 ${m.endDate.toISOString().slice(0, 10)}`,
      link: `/patients/${m.patient.id}?tab=insurance`,
      dedupeKey: `insexp:${m.id}:${week}`
    });
  }
  await (0, import_followup.syncLeadsWithAppointments)().catch((e) => console.error("[growth appointments]", e));
  await (0, import_followup.runFollowUps)(now).catch((e) => console.error("[growth follow-up]", e));
  void (0, import_cmo.runScheduledReports)(now).catch((e) => console.error("[growth reports]", e));
  await (0, import_sync.pruneEventLog)().catch((e) => console.error("[growth events]", e));
  await import_prisma.prisma.session.deleteMany({ where: { expiresAt: { lt: (0, import_dates.addDays)(now, -30) } } });
}
function startJobs() {
  const tick = () => runScan().catch((e) => console.error("[scanner]", e));
  setTimeout(tick, 1e4);
  const scan = setInterval(tick, 10 * 6e4);
  const einv = setInterval(() => (0, import_service.processQueue)().catch((e) => console.error("[einvoice]", e?.message)), 6e4);
  const growth = setInterval(() => (0, import_sync.runGrowthSync)().catch((e) => console.error("[growth sync]", e?.message)), 15e3);
  const wa = setInterval(() => (0, import_service2.processWaQueue)().catch((e) => console.error("[whatsapp]", e?.message)), 3e4);
  return { scan, einv, growth, wa };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  runScan,
  startJobs
});
