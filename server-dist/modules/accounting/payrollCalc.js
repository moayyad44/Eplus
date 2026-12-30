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
var payrollCalc_exports = {};
__export(payrollCalc_exports, {
  calculate: () => calculate,
  netOf: () => netOf,
  totals: () => totals,
  values: () => values
});
module.exports = __toCommonJS(payrollCalc_exports);
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_policy = require("../staff/policy");
var import_attendance = require("../staff/attendance");
const BLOCK = { MINUTE: 1, Q15: 15, Q30: 30, HOUR: 60 };
const roundUp = (m, block) => m <= 0 ? 0 : Math.ceil(m / block) * block;
const EFFECT_DAYS = { PAID: 0, HALF: 0.5, UNPAID: 1 };
function values(profile, p, e) {
  const hourly = profile.payType === "HOURLY";
  const dailyHours = e.dailyHours ?? p.payroll.dailyHours;
  const dayValue = hourly ? (0, import_money.D)(profile.hourlyRate).mul(dailyHours) : (0, import_money.D)(profile.basic).div(p.payroll.dayDivisor);
  const hourValue = e.hourValue !== void 0 ? (0, import_money.D)(e.hourValue) : hourly ? (0, import_money.D)(profile.hourlyRate) : dayValue.div(dailyHours);
  return { hourly, dailyHours, dayValue, hourValue };
}
async function calculate(tx, profile, from, to, p, e) {
  const { hourly, dayValue, hourValue } = values(profile, p, e);
  const roster = p.method === "ROSTER";
  const [allAtt, leaves, manual, shifts] = await Promise.all([
    tx.attendance.findMany({ where: { userId: profile.userId, date: { gte: from, lte: to } }, orderBy: { date: "asc" } }),
    tx.leave.findMany({ where: { userId: profile.userId, status: "APPROVED", startDate: { lte: to }, endDate: { gte: from } } }),
    tx.overtimeEntry.findMany({ where: { userId: profile.userId, date: { gte: from, lte: to } }, orderBy: { startAt: "asc" } }),
    roster ? tx.shiftAssignment.findMany({ where: { userId: profile.userId, date: { gte: from, lte: to } } }) : Promise.resolve([])
  ]);
  const att = roster ? allAtt.filter((r) => r.status === "ABSENT" && r.recordedById) : allAtt;
  const items = [];
  const zero = (0, import_money.D)(0);
  const onLeave = /* @__PURE__ */ new Set();
  for (const l of leaves) for (let d = new Date(Math.max(l.startDate.getTime(), from.getTime())); d <= l.endDate && d <= to; d = new Date(d.getTime() + 864e5)) onLeave.add((0, import_dates.dateOnlyStr)(d));
  const grace = (0, import_policy.graceOf)(p, e);
  const block = BLOCK[p.late.rounding];
  const deductFor = (minutes) => p.late.method === "FIXED" ? (0, import_money.D)(p.late.fixedAmount) : p.late.method === "PERCENT" ? dayValue.mul(p.late.percent).div(100) : hourValue.mul(minutes).div(60);
  const holiday = (d) => p.overtime.holidayEnabled && (p.overtime.holidayWeekdays.includes(d.getUTCDay()) || p.overtime.holidays.includes((0, import_dates.dateOnlyStr)(d)));
  const otRate = (d) => {
    const base = p.overtime.method === "FIXED" ? (0, import_money.D)(p.overtime.fixedRate) : hourValue;
    const factor = holiday(d) ? p.overtime.holidayMultiplier : p.overtime.method === "MULTIPLIER" ? e.overtimeMultiplier ?? p.overtime.multiplier : 1;
    return base.mul(factor);
  };
  const otNeedsApproval = e.overtimeNeedsApproval ?? p.overtime.needsApproval;
  let regularMinutes = 0, lateCount = 0, lateMinutes = 0, earlyMinutes = 0;
  const absentShift = new Set(att.map((r) => r.shiftAssignmentId));
  const worked = shifts.filter((a) => !absentShift.has(a.id) && !onLeave.has((0, import_dates.dateOnlyStr)(a.date)));
  const present = roster ? new Set(worked.map((a) => (0, import_dates.dateOnlyStr)(a.date))) : new Set(att.filter((r) => r.checkIn || r.workedMinutes > 0).map((r) => (0, import_dates.dateOnlyStr)(r.date)));
  const review = new Set(roster ? [] : att.filter((r) => !r.reviewedAt && (r.status === "NO_RECORD" || r.checkIn && !r.checkOut)).map((r) => (0, import_dates.dateOnlyStr)(r.date)));
  if (roster) for (const a of worked) {
    const w = (0, import_attendance.shiftWindow)(a);
    regularMinutes += Math.round((w.end.getTime() - w.start.getTime()) / 6e4);
  }
  const absentDays = /* @__PURE__ */ new Map();
  for (const r of att) if (r.status === "ABSENT" && !onLeave.has((0, import_dates.dateOnlyStr)(r.date))) absentDays.set((0, import_dates.dateOnlyStr)(r.date), [...absentDays.get((0, import_dates.dateOnlyStr)(r.date)) ?? [], r]);
  let absenceDays = 0;
  for (const [day, recs] of absentDays) {
    if (present.has(day)) {
      for (const r of recs) items.push({ kind: "ABSENCE", sourceType: "attendance", sourceId: r.id, date: r.date, minutes: 0, days: 0, amount: zero, state: "PARTIAL", note: "\u063A\u064A\u0627\u0628 \u0639\u0646 \u0634\u0641\u062A \u0645\u0639 \u062F\u0648\u0627\u0645 \u0634\u0641\u062A \u0622\u062E\u0631 \u0641\u064A \u0646\u0641\u0633 \u0627\u0644\u064A\u0648\u0645" });
      continue;
    }
    absenceDays++;
    const excused = recs.every((r) => r.excused);
    const effect = excused ? p.leaves.excusedAbsence : p.leaves.unexcusedAbsence;
    const days = EFFECT_DAYS[effect];
    const state = hourly ? "HOURLY" : !p.payroll.absenceAffects ? "OFF" : days ? "DEDUCTED" : "PAID";
    recs.forEach((r, i) => items.push(i === 0 ? { kind: "ABSENCE", sourceType: "attendance", sourceId: r.id, date: r.date, minutes: 0, days: 1, amount: state === "DEDUCTED" ? dayValue.mul(days) : zero, state, note: `${excused ? "\u063A\u064A\u0627\u0628 \u0645\u0628\u0631\u0631" : "\u063A\u064A\u0627\u0628 \u063A\u064A\u0631 \u0645\u0628\u0631\u0631"}${recs.length > 1 ? ` (${recs.length} \u0634\u0641\u062A\u0627\u062A\u060C \u064A\u0648\u0645 \u0648\u0627\u062D\u062F)` : ""}` } : { kind: "ABSENCE", sourceType: "attendance", sourceId: r.id, date: r.date, minutes: 0, days: 0, amount: zero, state: "SAME_DAY", note: "\u0634\u0641\u062A \u0622\u062E\u0631 \u0641\u064A \u0646\u0641\u0633 \u064A\u0648\u0645 \u0627\u0644\u063A\u064A\u0627\u0628 (\u064A\u064F\u062D\u0633\u0628 \u064A\u0648\u0645\u0627\u064B \u0648\u0627\u062D\u062F\u0627\u064B)" }));
  }
  const workDays = present.size, reviewDays = review.size;
  for (const r of roster ? [] : att) {
    const worked2 = Math.max(0, r.workedMinutes - r.overtimeMinutes);
    regularMinutes += worked2;
    if (r.lateMinutes > 0) {
      lateCount++;
      lateMinutes += r.lateMinutes;
      const minutes = roundUp(Math.max(0, r.lateMinutes - grace), block);
      let state = "DEDUCTED";
      if (hourly) state = "HOURLY";
      else if (!p.late.deduct) state = "OFF";
      else if (e.lateExempt || r.lateDecision === "EXEMPT") state = "EXEMPT";
      else if (r.lateExcuseStatus === "ACCEPTED") state = "EXCUSED";
      else if (r.lateExcuseStatus === "PENDING") state = "PENDING";
      else if (p.late.mode === "APPROVAL" && r.lateDecision !== "DEDUCT") state = "PENDING";
      items.push({ kind: "LATE", sourceType: "attendance", sourceId: r.id, date: r.date, minutes, days: 0, amount: state === "DEDUCTED" ? deductFor(minutes) : zero, state, note: `\u062A\u0623\u062E\u0631 ${r.lateMinutes} \u062F\u060C \u0633\u0645\u0627\u062D ${grace} \u062F${e.lateExempt ? "\u060C \u0627\u0644\u0645\u0648\u0638\u0641 \u0645\u0639\u0641\u0649" : ""}` });
    }
    if (r.earlyLeaveMinutes > 0) {
      earlyMinutes += r.earlyLeaveMinutes;
      const minutes = roundUp(Math.max(0, r.earlyLeaveMinutes - grace), block);
      const state = hourly ? "HOURLY" : !p.early.deduct ? "OFF" : "DEDUCTED";
      items.push({ kind: "EARLY", sourceType: "attendance", sourceId: r.id, date: r.date, minutes, days: 0, amount: state === "DEDUCTED" ? deductFor(minutes) : zero, state, note: `\u063A\u0627\u062F\u0631 \u0642\u0628\u0644 \u0646\u0647\u0627\u064A\u0629 \u0627\u0644\u0634\u0641\u062A \u0628\u0640 ${r.earlyLeaveMinutes} \u062F` });
    }
    if (r.overtimeMinutes > 0) {
      let state = "PAID";
      if (!p.overtime.enabled) state = "OFF";
      else if (e.overtimeEligible === false) state = "NOT_ELIGIBLE";
      else if (r.overtimeMinutes < p.overtime.minMinutes) state = "BELOW_MIN";
      else if (r.overtimeDecision === "REJECTED") state = "REJECTED";
      else if (otNeedsApproval && r.overtimeDecision !== "APPROVED") state = "PENDING";
      items.push({ kind: "OVERTIME", sourceType: "attendance", sourceId: r.id, date: r.date, minutes: r.overtimeMinutes, days: 0, amount: state === "PAID" ? otRate(r.date).mul(r.overtimeMinutes).div(60) : zero, state, note: holiday(r.date) ? "\u064A\u0648\u0645 \u0639\u0637\u0644\u0629" : null });
    }
  }
  let leaveDays = 0;
  for (const l of leaves) {
    for (let d = new Date(Math.max(l.startDate.getTime(), from.getTime())); d <= l.endDate && d <= to; d = new Date(d.getTime() + 864e5)) {
      leaveDays++;
      const effect = p.leaves.pay[l.type];
      const days = EFFECT_DAYS[effect];
      const state = hourly ? "HOURLY" : days ? "DEDUCTED" : "PAID";
      items.push({ kind: "LEAVE", sourceType: "leave", sourceId: `${l.id}:${(0, import_dates.dateOnlyStr)(d)}`, date: new Date(d), minutes: 0, days: 1, amount: state === "DEDUCTED" ? dayValue.mul(days) : zero, state, note: l.type });
    }
  }
  for (const m of manual) {
    const state = !p.overtime.enabled ? "OFF" : e.overtimeEligible === false ? "NOT_ELIGIBLE" : "PAID";
    items.push({ kind: "OVERTIME_MANUAL", sourceType: "overtime", sourceId: m.id, date: m.date, minutes: m.minutes, days: 0, amount: state === "PAID" ? otRate(m.date).mul(m.minutes).div(60) : zero, state, note: m.reason });
  }
  if (!hourly && profile.socialSecurity) {
    const base = profile.ssWage !== null ? (0, import_money.D)(profile.ssWage) : (0, import_money.D)(profile.basic);
    const of = profile.ssWage !== null ? "\u0627\u0644\u0631\u0627\u062A\u0628 \u0627\u0644\u062E\u0627\u0636\u0639 \u0644\u0644\u0636\u0645\u0627\u0646" : "\u0627\u0644\u0631\u0627\u062A\u0628 \u0627\u0644\u0623\u0633\u0627\u0633\u064A";
    items.push({ kind: "SS", sourceType: "profile", sourceId: "ss", date: from, minutes: 0, days: 0, amount: base.mul(p.payroll.ssEmployeeRate).div(100), state: "DEDUCTED", note: `\u062D\u0635\u0629 \u0627\u0644\u0645\u0648\u0638\u0641 ${p.payroll.ssEmployeeRate}% \u0645\u0646 ${of} ${(0, import_money.r3)(base)}` });
    items.push({ kind: "SS_EMPLOYER", sourceType: "profile", sourceId: "ss-employer", date: from, minutes: 0, days: 0, amount: base.mul(p.payroll.ssEmployerRate).div(100), state: "EMPLOYER", note: `\u062D\u0635\u0629 \u0627\u0644\u0645\u0646\u0634\u0623\u0629 ${p.payroll.ssEmployerRate}% (\u0639\u0644\u0649 \u0627\u0644\u0639\u064A\u0627\u062F\u0629\u060C \u0644\u0627 \u062A\u064F\u062E\u0635\u0645 \u0645\u0646 \u0627\u0644\u0631\u0627\u062A\u0628)` });
  }
  (profile.fixedDeductions ?? []).forEach((f, i) => {
    if (f.amount > 0) items.push({ kind: "FIXED", sourceType: "profile", sourceId: `fixed:${i}`, date: from, minutes: 0, days: 0, amount: (0, import_money.D)(f.amount), state: "DEDUCTED", note: f.name, accountId: f.accountId });
  });
  for (const i of items) i.amount = (0, import_money.r3)(i.amount);
  const hours = hourly ? (0, import_money.D)(regularMinutes).div(60).toDecimalPlaces(2) : (0, import_money.D)(0);
  return {
    items,
    fields: {
      payType: profile.payType,
      jobTitle: profile.jobTitle,
      hours,
      hourlyRate: hourly ? profile.hourlyRate : (0, import_money.D)(0),
      basic: hourly ? (0, import_money.r3)(hours.mul(profile.hourlyRate)) : (0, import_money.D)(profile.basic),
      allowances: p.payroll.autoAllowances ? (0, import_money.r3)(profile.allowances.reduce((t, a) => t.add(a.amount), (0, import_money.D)(0))) : (0, import_money.D)(0),
      workDays,
      absenceDays,
      leaveDays,
      reviewDays,
      lateCount,
      lateMinutes,
      earlyMinutes
    }
  };
}
function totals(items) {
  const sum = (kinds) => (0, import_money.r3)(items.filter((i) => kinds.includes(i.kind) && !i.waived).reduce((t, i) => t.add(i.amount), (0, import_money.D)(0)));
  return {
    absenceDeduction: sum(["ABSENCE", "LEAVE"]),
    lateDeduction: sum(["LATE"]),
    earlyDeduction: sum(["EARLY"]),
    overtime: sum(["OVERTIME", "OVERTIME_MANUAL"]),
    socialSecurity: sum(["SS"]),
    ssEmployer: sum(["SS_EMPLOYER"]),
    fixedDeductions: sum(["FIXED"]),
    overtimeMinutes: items.filter((i) => (i.kind === "OVERTIME" || i.kind === "OVERTIME_MANUAL") && i.state === "PAID" && !i.waived).reduce((t, i) => t + i.minutes, 0)
  };
}
const netOf = (s) => (0, import_money.r3)((0, import_money.D)(s.basic).add(s.allowances).add(s.commission).add(s.bonus).add(s.overtime).sub(s.absenceDeduction).sub(s.lateDeduction).sub(s.earlyDeduction).sub(s.deductions).sub(s.socialSecurity ?? 0).sub(s.fixedDeductions ?? 0).sub(s.advance));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  calculate,
  netOf,
  totals,
  values
});
