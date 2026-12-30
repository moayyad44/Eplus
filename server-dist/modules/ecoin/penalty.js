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
var penalty_exports = {};
__export(penalty_exports, {
  evaluatePenalties: () => evaluatePenalties,
  penaltyCoverage: () => penaltyCoverage,
  refreshPenalty: () => refreshPenalty,
  slotDiscount: () => slotDiscount
});
module.exports = __toCommonJS(penalty_exports);
var import_prisma = require("../../lib/prisma");
var import_settings = require("../../lib/settings");
var import_notify = require("../../lib/notify");
var import_dates = require("../../lib/dates");
var import_attendance = require("../staff/attendance");
async function evaluatePenalties(now = /* @__PURE__ */ new Date()) {
  const cfg = await (0, import_settings.getSetting)("ecoin");
  if (!cfg.enabled) return;
  for (const p of await import_prisma.prisma.eCoinPenalty.findMany({ where: { status: "ACTIVE" } })) await refreshPenalty(import_prisma.prisma, p, now);
  const doctors = await import_prisma.prisma.user.findMany({ where: { staffType: "DOCTOR", isActive: true, deletedAt: null }, select: { id: true } });
  const lastDay = (0, import_dates.addDays)((0, import_dates.dateOnly)(now), -1);
  for (const { id: userId } of doctors) {
    const wallet = await import_prisma.prisma.eCoinWallet.upsert({ where: { userId }, create: { userId, penaltyCheckedThrough: now }, update: {} });
    if (!wallet.penaltyCheckedThrough) {
      await import_prisma.prisma.eCoinWallet.update({ where: { userId }, data: { penaltyCheckedThrough: now } });
      continue;
    }
    const since = wallet.penaltyCheckedThrough;
    const slots = await import_prisma.prisma.shiftAssignment.findMany({
      where: { userId, staffType: "DOCTOR", date: { gte: (0, import_dates.addDays)((0, import_dates.dateOnly)(since), -1), lte: lastDay } },
      orderBy: [{ date: "asc" }, { startTime: "asc" }]
    });
    const ended = slots.map((a) => ({ a, w: (0, import_attendance.shiftWindow)(a) })).filter((x) => x.w.end > since && x.w.end <= now).sort((x, y) => x.w.end.getTime() - y.w.end.getTime());
    if (!ended.length) continue;
    const days = ended.map((x) => x.a.date);
    const [absent, leaves] = await Promise.all([
      import_prisma.prisma.attendance.findMany({ where: { userId, date: { in: days }, status: { in: ["ABSENT", "LEAVE"] } }, select: { date: true, shiftAssignmentId: true } }),
      import_prisma.prisma.leave.findMany({ where: { userId, status: "APPROVED", startDate: { lte: days[days.length - 1] }, endDate: { gte: days[0] } } })
    ]);
    const missed = (a) => absent.some((x) => x.shiftAssignmentId ? x.shiftAssignmentId === a.id : x.date.getTime() === a.date.getTime()) || leaves.some((l) => l.startDate <= a.date && l.endDate >= a.date);
    const worked = ended.filter((x) => !missed(x.a));
    let through = since;
    for (let i = 0; i + cfg.penaltyWindowShifts <= worked.length; i += cfg.penaltyWindowShifts) {
      const block = worked.slice(i, i + cfg.penaltyWindowShifts);
      const windowStart = block[0].w.start, windowEnd = block[block.length - 1].w.end;
      const lots = await import_prisma.prisma.eCoinLot.findMany({ where: { userId, source: "LAB_INVOICE", activityAt: { gte: windowStart, lte: windowEnd } }, select: { amount: true, activityAt: true } });
      const coins = lots.filter((l) => block.some((b) => l.activityAt >= b.w.start && l.activityAt <= b.w.end)).reduce((t, l) => t + l.amount, 0);
      through = windowEnd;
      if (!cfg.penaltyEnabled || coins >= cfg.penaltyMinCoins) continue;
      const active = await import_prisma.prisma.eCoinPenalty.findFirst({ where: { userId, status: "ACTIVE" } });
      if (active) continue;
      const p = await import_prisma.prisma.eCoinPenalty.upsert({
        where: { userId_windowEnd: { userId, windowEnd } },
        create: {
          userId,
          windowStart,
          windowEnd,
          coinsEarned: coins,
          discount: cfg.penaltyDiscount,
          usesTotal: cfg.penaltyUses,
          usesLeft: cfg.penaltyUses,
          windowShifts: block.map((b) => ({ id: b.a.id, date: b.a.date.toISOString().slice(0, 10), start: b.a.startTime, end: b.a.endTime }))
        },
        update: {}
      });
      await (0, import_notify.notifyUsers)([userId], {
        type: "ECOIN",
        title: "\u062A\u062E\u0641\u064A\u0636 \u0633\u0639\u0631 \u0634\u0641\u062A\u0627\u062A\u0643",
        body: `\u0644\u0645 \u062A\u0643\u062A\u0633\u0628 E Coin \u062E\u0644\u0627\u0644 \u0622\u062E\u0631 ${cfg.penaltyWindowShifts} \u0634\u0641\u062A\u0627\u062A \u0639\u0645\u0644\u060C \u0644\u0630\u0644\u0643 \u064A\u0646\u062E\u0641\u0636 \u0633\u0639\u0631 \u0634\u0631\u0627\u0621 \u0634\u0641\u062A\u0627\u062A\u0643 \u0627\u0644\u0642\u0627\u062F\u0645\u0629 (${cfg.penaltyUses} \u0634\u0641\u062A\u0627\u062A) \u0628\u0645\u0642\u062F\u0627\u0631 ${cfg.penaltyDiscount} E Coin\u060C \u0641\u064A\u0633\u0647\u0644 \u0639\u0644\u0649 \u0627\u0644\u0623\u0637\u0628\u0627\u0621 \u0627\u0644\u0622\u062E\u0631\u064A\u0646 \u0634\u0631\u0627\u0624\u0647\u0627. \u0623\u0645\u0651\u0646 \u0634\u0641\u062A\u0643 \u0625\u0646 \u0623\u0631\u062F\u062A \u0627\u0644\u0627\u062D\u062A\u0641\u0627\u0638 \u0628\u0647`,
        link: "/ecoin",
        dedupeKey: `pen:${p.id}`
      });
    }
    if (through > since) await import_prisma.prisma.eCoinWallet.update({ where: { userId }, data: { penaltyCheckedThrough: through } });
  }
}
async function penaltyCoverage(db, p, now = /* @__PURE__ */ new Date()) {
  const sold = await db.eCoinTxn.findMany({ where: { type: "PURCHASE", meta: { path: ["penaltyId"], equals: p.id } }, select: { assignmentId: true } });
  const soldIds = sold.map((t) => t.assignmentId).filter((x) => !!x);
  const rows = await db.shiftAssignment.findMany({
    where: { OR: [{ userId: p.userId, staffType: "DOCTOR", date: { gte: (0, import_dates.addDays)((0, import_dates.dateOnly)(p.triggeredAt), -1) } }, { id: { in: soldIds } }] }
  });
  const list = rows.map((a) => ({ a, w: (0, import_attendance.shiftWindow)(a) })).filter((x) => x.w.start > p.triggeredAt).sort((x, y) => x.w.start.getTime() - y.w.start.getTime()).slice(0, p.usesTotal);
  const open = list.filter((x) => x.a.userId === p.userId && x.w.start > now);
  return { slotIds: new Set(open.map((x) => x.a.id)), usesLeft: p.usesTotal - (list.length - open.length), shifts: list.map((x) => x.a.id) };
}
async function refreshPenalty(db, p, now = /* @__PURE__ */ new Date()) {
  const cov = await penaltyCoverage(db, p, now);
  if (p.status !== "ACTIVE") return cov;
  const left = Math.max(0, cov.usesLeft);
  if (left !== p.usesLeft || left === 0) {
    await db.eCoinPenalty.update({ where: { id: p.id }, data: { usesLeft: left, ...left === 0 && { status: "ENDED", endedAt: now } } });
    if (left === 0) await (0, import_notify.notifyUsers)([p.userId], { type: "ECOIN", title: "\u0627\u0646\u062A\u0647\u062A \u0641\u062A\u0631\u0629 \u0627\u0644\u062A\u062E\u0641\u064A\u0636", body: "\u0639\u0627\u062F\u062A \u0623\u0633\u0639\u0627\u0631 \u0634\u0641\u062A\u0627\u062A\u0643 \u0644\u0642\u064A\u0645\u062A\u0647\u0627 \u0627\u0644\u0637\u0628\u064A\u0639\u064A\u0629", link: "/ecoin", dedupeKey: `pen-end:${p.id}` }, db);
  }
  return cov;
}
async function slotDiscount(db, a, now = /* @__PURE__ */ new Date()) {
  if (!a.userId) return null;
  const penalty = await db.eCoinPenalty.findFirst({ where: { userId: a.userId, status: "ACTIVE" } });
  if (!penalty) return null;
  const cov = await penaltyCoverage(db, penalty, now);
  return cov.slotIds.has(a.id) ? penalty : null;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  evaluatePenalties,
  penaltyCoverage,
  refreshPenalty,
  slotDiscount
});
