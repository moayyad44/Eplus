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
var core_exports = {};
__export(core_exports, {
  basePrice: () => basePrice,
  closeOpenRequests: () => closeOpenRequests,
  ensureDoctor: () => ensureDoctor,
  ensureFree: () => ensureFree,
  ensureNotStarted: () => ensureNotStarted,
  fmtSlot: () => fmtSlot,
  hoursOf: () => hoursOf,
  lockSlot: () => lockSlot,
  minutesUntil: () => minutesUntil,
  purchasePrice: () => purchasePrice,
  slotInclude: () => slotInclude,
  slotState: () => slotState,
  viewerOf: () => viewerOf,
  windowOf: () => windowOf
});
module.exports = __toCommonJS(core_exports);
var import_context = require("../../auth/context");
var import_errors = require("../../lib/errors");
var import_dates = require("../../lib/dates");
var import_settings = require("../../lib/settings");
var import_attendance = require("../staff/attendance");
var import_penalty = require("../ecoin/penalty");
const slotInclude = { shift: { select: { id: true, name: true, type: true, color: true } } };
const windowOf = (a) => (0, import_attendance.shiftWindow)(a);
const hoursOf = (a) => {
  const w = windowOf(a);
  return (w.end.getTime() - w.start.getTime()) / 36e5;
};
const minutesUntil = (d, now = /* @__PURE__ */ new Date()) => (d.getTime() - now.getTime()) / 6e4;
async function lockSlot(tx, id) {
  const rows = await tx.$queryRaw`SELECT id FROM "shift_assignments" WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw (0, import_errors.notFound)("\u0627\u0644\u0634\u0641\u062A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  return tx.shiftAssignment.findUniqueOrThrow({ where: { id }, include: slotInclude });
}
function ensureNotStarted(a, leadMinutes, what, now = /* @__PURE__ */ new Date()) {
  const { start, end } = windowOf(a);
  if (end <= now) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 ${what}: \u0627\u0644\u0634\u0641\u062A \u0627\u0646\u062A\u0647\u0649`);
  if (start <= now) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 ${what}: \u0627\u0644\u0634\u0641\u062A \u0628\u062F\u0623 \u0628\u0627\u0644\u0641\u0639\u0644`);
  if (minutesUntil(start, now) <= leadMinutes) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 ${what}: \u064A\u0628\u062F\u0623 \u0627\u0644\u0634\u0641\u062A \u062E\u0644\u0627\u0644 ${leadMinutes} \u062F\u0642\u064A\u0642\u0629 \u0623\u0648 \u0623\u0642\u0644`);
}
async function ensureFree(tx, userId, a, excludeIds = []) {
  const w = windowOf(a);
  const near = await tx.shiftAssignment.findMany({
    where: { userId, date: { gte: (0, import_dates.addDays)(a.date, -1), lte: (0, import_dates.addDays)(a.date, 1) }, id: { notIn: excludeIds } },
    include: { shift: { select: { name: true } } }
  });
  const clash = near.find((o) => {
    const ow = windowOf(o);
    return ow.start < w.end && w.start < ow.end;
  });
  if (clash) throw (0, import_errors.badRequest)(`\u064A\u0648\u062C\u062F \u062A\u0639\u0627\u0631\u0636 \u0645\u0639 \u062F\u0648\u0627\u0645 \u0622\u062E\u0631 \u0644\u0644\u0645\u0648\u0638\u0641: ${clash.shift.name} \u0628\u062A\u0627\u0631\u064A\u062E ${(0, import_dates.dateOnlyStr)(clash.date)} (${clash.startTime}\u2013${clash.endTime})`);
  const leave = await tx.leave.findFirst({ where: { userId, status: "APPROVED", startDate: { lte: a.date }, endDate: { gte: a.date } } });
  if (leave) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0648\u0638\u0641 \u0641\u064A \u0625\u062C\u0627\u0632\u0629 \u0645\u0639\u062A\u0645\u062F\u0629 \u0641\u064A \u0630\u0644\u0643 \u0627\u0644\u064A\u0648\u0645");
}
async function ensureDoctor(tx, ctx) {
  if (!(0, import_context.can)(ctx, "ecoin.use")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0633\u062A\u062E\u062F\u0627\u0645 E Coin");
  const u = await tx.user.findUnique({ where: { id: ctx.userId }, select: { staffType: true } });
  if (u?.staffType !== "DOCTOR") throw (0, import_errors.forbidden)("\u0646\u0638\u0627\u0645 E Coin \u0645\u062E\u0635\u0635 \u0644\u0644\u0623\u0637\u0628\u0627\u0621 \u0641\u0642\u0637");
  const cfg = await (0, import_settings.getSetting)("ecoin", tx);
  if (!cfg.enabled) throw (0, import_errors.badRequest)("\u0646\u0638\u0627\u0645 E Coin \u0645\u062A\u0648\u0642\u0641 \u0645\u0646 \u0627\u0644\u0625\u062F\u0627\u0631\u0629");
  return cfg;
}
function basePrice(a, rules, cfg) {
  const day = (0, import_dates.dateOnlyStr)(a.date);
  const mine = rules.filter((r) => r.isActive && r.shiftId === a.shiftId);
  const byDate = mine.find((r) => r.date && (0, import_dates.dateOnlyStr)(r.date) === day);
  if (byDate) return { price: byDate.price, source: "DATE", ruleId: byDate.id };
  const byWeekday = mine.find((r) => r.weekday != null && r.weekday === a.date.getUTCDay());
  if (byWeekday) return { price: byWeekday.price, source: "WEEKDAY", ruleId: byWeekday.id };
  const h = hoursOf(a);
  const byLength = cfg.durationPrices.find((d) => Math.abs(d.hours - h) < 0.01);
  return byLength ? { price: byLength.price, source: "DURATION" } : { price: cfg.otherPrice, source: "OTHER" };
}
async function purchasePrice(tx, a, cfg) {
  const rules = await tx.shiftPriceRule.findMany({ where: { shiftId: a.shiftId, isActive: true } });
  const base = basePrice(a, rules, cfg);
  const penalty = cfg.penaltyEnabled ? await (0, import_penalty.slotDiscount)(tx, a) : null;
  const discount = penalty ? Math.min(penalty.discount, base.price) : 0;
  return { base: base.price, source: base.source, discount, price: Math.max(0, base.price - discount), penalty };
}
function slotState(a, viewer, cfg, ex, now = /* @__PURE__ */ new Date()) {
  const { start, end } = windowOf(a);
  const mine = a.userId === viewer.userId;
  const lead = minutesUntil(start, now);
  let status;
  if (end <= now) status = "ENDED";
  else if (start <= now) status = "STARTED";
  else if (a.holding === "SECURED") status = "SECURED";
  else if (a.holding === "PURCHASED") status = "PURCHASED";
  else if (lead <= cfg.purchaseLeadMinutes) status = "TOO_LATE";
  else status = a.holding === "VACANT" ? "VACANT" : "AVAILABLE";
  const doctorSlot = a.staffType === "DOCTOR";
  const ecoinOn = cfg.enabled && viewer.isDoctor && viewer.canEcoin && doctorSlot;
  let lockReason = null;
  const canBuy = ecoinOn && !mine && (status === "AVAILABLE" || status === "VACANT");
  if (!canBuy) {
    lockReason = status === "ENDED" ? "\u0627\u0646\u062A\u0647\u0649 \u0627\u0644\u0634\u0641\u062A" : status === "STARTED" ? "\u0628\u062F\u0623 \u0627\u0644\u0634\u0641\u062A \u0628\u0627\u0644\u0641\u0639\u0644" : status === "SECURED" ? mine ? "\u0634\u0641\u062A\u0643 \u0645\u0624\u0645\u064E\u0651\u0646: \u0644\u0627 \u064A\u0633\u062A\u0637\u064A\u0639 \u0623\u062D\u062F \u0634\u0631\u0627\u0621\u0647" : "\u0642\u0627\u0645 \u0635\u0627\u062D\u0628\u0647 \u0628\u062A\u0623\u0645\u064A\u0646\u0647\u060C \u0641\u0644\u0627 \u064A\u0645\u0643\u0646 \u0634\u0631\u0627\u0624\u0647" : status === "PURCHASED" ? mine ? "\u0627\u0634\u062A\u0631\u064A\u062A \u0647\u0630\u0627 \u0627\u0644\u0634\u0641\u062A \u0648\u0647\u0648 \u0645\u062D\u0645\u064A \u0628\u0627\u0633\u0645\u0643" : "\u062A\u0645 \u0634\u0631\u0627\u0624\u0647 \u0645\u0646 \u0637\u0628\u064A\u0628 \u0622\u062E\u0631 \u0648\u0623\u0635\u0628\u062D \u0645\u0644\u0643\u0627\u064B \u0644\u0647" : status === "TOO_LATE" ? `\u064A\u0628\u062F\u0623 \u062E\u0644\u0627\u0644 ${cfg.purchaseLeadMinutes} \u062F\u0642\u064A\u0642\u0629 \u0623\u0648 \u0623\u0642\u0644\u060C \u0641\u0644\u0645 \u064A\u0639\u062F \u0642\u0627\u0628\u0644\u0627\u064B \u0644\u0644\u0634\u0631\u0627\u0621` : mine ? "\u0647\u0630\u0627 \u0634\u0641\u062A\u0643: \u064A\u0645\u0643\u0646\u0643 \u062A\u0623\u0645\u064A\u0646\u0647 \u0628\u062F\u0644\u0627\u064B \u0645\u0646 \u0634\u0631\u0627\u0626\u0647" : !doctorSlot ? "\u0627\u0644\u0634\u0631\u0627\u0621 \u0628\u0627\u0644\u0639\u0645\u0644\u0627\u062A \u0644\u0634\u0641\u062A\u0627\u062A \u0627\u0644\u0623\u0637\u0628\u0627\u0621 \u0641\u0642\u0637" : !cfg.enabled ? "\u0646\u0638\u0627\u0645 E Coin \u0645\u062A\u0648\u0642\u0641" : "\u0627\u0644\u0634\u0631\u0627\u0621 \u0628\u0627\u0644\u0639\u0645\u0644\u0627\u062A \u0645\u062A\u0627\u062D \u0644\u0644\u0623\u0637\u0628\u0627\u0621 \u0641\u0642\u0637";
  }
  const notStarted = start > now;
  const changeOk = notStarted && lead > ex.changeLeadMinutes;
  return {
    status,
    start,
    end,
    mine,
    canBuy,
    lockReason,
    canSecure: ecoinOn && mine && a.holding === "ASSIGNED" && notStarted,
    canRelease: ex.releaseEnabled && viewer.canRelease && mine && changeOk,
    canSwapFrom: ex.swapEnabled && viewer.canSwap && mine && changeOk,
    canSwapWith: ex.swapEnabled && viewer.canSwap && !mine && !!a.userId && changeOk
  };
}
async function viewerOf(tx, ctx) {
  const u = await tx.user.findUnique({ where: { id: ctx.userId }, select: { staffType: true } });
  return {
    userId: ctx.userId,
    isDoctor: u?.staffType === "DOCTOR",
    canEcoin: (0, import_context.can)(ctx, "ecoin.use"),
    canSwap: (0, import_context.can)(ctx, "shifts.swap"),
    canRelease: (0, import_context.can)(ctx, "shifts.release"),
    canCover: (0, import_context.can)(ctx, "shifts.cover")
  };
}
async function closeOpenRequests(tx, slotId, why) {
  const swaps = await tx.shiftSwap.findMany({ where: { status: "PENDING", OR: [{ fromAssignmentId: slotId }, { toAssignmentId: slotId }] } });
  if (swaps.length) await tx.shiftSwap.updateMany({ where: { id: { in: swaps.map((s) => s.id) } }, data: { status: "CANCELLED", note: why, respondedAt: /* @__PURE__ */ new Date() } });
  const covers = await tx.shiftCoverage.findMany({ where: { status: "PENDING", assignmentId: slotId } });
  if (covers.length) await tx.shiftCoverage.updateMany({ where: { id: { in: covers.map((c) => c.id) } }, data: { status: "CANCELLED", note: why, respondedAt: /* @__PURE__ */ new Date() } });
  return { swaps, covers };
}
const fmtSlot = (a) => `${a.shift.name} ${(0, import_dates.dateOnlyStr)(a.date)} (${a.startTime}\u2013${a.endTime})`;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  basePrice,
  closeOpenRequests,
  ensureDoctor,
  ensureFree,
  ensureNotStarted,
  fmtSlot,
  hoursOf,
  lockSlot,
  minutesUntil,
  purchasePrice,
  slotInclude,
  slotState,
  viewerOf,
  windowOf
});
