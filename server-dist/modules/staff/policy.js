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
var policy_exports = {};
__export(policy_exports, {
  assertOpen: () => assertOpen,
  display: () => display,
  empPolicies: () => empPolicies,
  empPolicySchema: () => empPolicySchema,
  evaluateFor: () => evaluateFor,
  getPolicy: () => getPolicy,
  graceOf: () => graceOf,
  readEmpPolicy: () => readEmpPolicy,
  reevaluate: () => reevaluate,
  shiftAt: () => shiftAt
});
module.exports = __toCommonJS(policy_exports);
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_settings = require("../../lib/settings");
var import_errors = require("../../lib/errors");
var import_dates = require("../../lib/dates");
var import_attendance = require("./attendance");
const empPolicySchema = import_zod.z.object({
  lateExempt: import_zod.z.boolean().optional(),
  graceMinutes: import_zod.z.number().int().min(0).max(120).optional(),
  dailyHours: import_zod.z.number().min(1).max(24).optional(),
  hourValue: import_zod.z.number().min(0).max(1e4).optional(),
  overtimeEligible: import_zod.z.boolean().optional(),
  overtimeMultiplier: import_zod.z.number().min(1).max(5).optional(),
  overtimeNeedsApproval: import_zod.z.boolean().optional()
});
const readEmpPolicy = (v) => {
  const p = empPolicySchema.safeParse(v ?? {});
  return p.success ? p.data : {};
};
const getPolicy = (db = import_prisma.prisma) => (0, import_settings.getSetting)("attendance", db);
async function empPolicies(db, userIds) {
  const rows = await db.salaryProfile.findMany({ where: { userId: { in: userIds } }, select: { userId: true, policy: true } });
  return new Map(rows.map((r) => [r.userId, readEmpPolicy(r.policy)]));
}
const graceOf = (p, e) => e.graceMinutes ?? p.graceMinutes;
async function context(db, userId, a) {
  if (!a) return { nextStart: null, extensionMinutes: 0 };
  const { start } = (0, import_attendance.shiftWindow)(a);
  const others = await db.shiftAssignment.findMany({ where: { userId, id: { not: a.id }, date: { gte: a.date, lte: (0, import_dates.addDays)(a.date, 2) } }, select: { date: true, startTime: true, endTime: true } });
  const nexts = others.map((o) => (0, import_attendance.shiftWindow)(o).start).filter((s) => s > start).sort((x, y) => x.getTime() - y.getTime());
  const ext = await db.shiftHandover.aggregate({ where: { prevAssignmentId: a.id }, _sum: { extendedMinutes: true } });
  return { nextStart: nexts[0] ?? null, extensionMinutes: ext._sum.extendedMinutes ?? 0 };
}
async function evaluateFor(db, userId, a, checkIn, checkOut, p, e) {
  const policy = p ?? await getPolicy(db);
  const emp = e ?? (await empPolicies(db, [userId])).get(userId) ?? {};
  const ctx = await context(db, userId, a);
  return (0, import_attendance.evaluateAttendance)(a, checkIn, checkOut, { graceMinutes: graceOf(policy, emp), method: policy.method === "CLOCK" ? "CLOCK" : "SCHEDULE", requireCheckout: policy.overtime.requireCheckout, ...ctx });
}
async function shiftAt(db, userId, at) {
  const day = (0, import_dates.dateOnly)(at);
  const list = await db.shiftAssignment.findMany({ where: { userId, date: { gte: (0, import_dates.addDays)(day, -1), lte: (0, import_dates.addDays)(day, 1) } }, orderBy: [{ date: "asc" }, { startTime: "asc" }] });
  const open = list.filter((x) => {
    const w = (0, import_attendance.shiftWindow)(x);
    return at >= new Date(w.start.getTime() - 3 * 36e5) && at <= w.end;
  });
  return open.sort((x, y) => Math.abs((0, import_attendance.shiftWindow)(x).start.getTime() - at.getTime()) - Math.abs((0, import_attendance.shiftWindow)(y).start.getTime() - at.getTime()))[0] ?? null;
}
async function assertOpen(db, dates, p) {
  const policy = p ?? await getPolicy(db);
  if (!policy.payroll.lockOnApproval) return;
  const months = [...new Set(dates.map((d) => (0, import_dates.dateOnlyStr)(d).slice(0, 7)))];
  const locked = await db.payrollRun.findFirst({ where: { month: { in: months }, status: { in: ["APPROVED", "PAID"] } } });
  if (locked) throw (0, import_errors.badRequest)(`\u0631\u0648\u0627\u062A\u0628 \u0634\u0647\u0631 ${locked.month} ${locked.status === "PAID" ? "\u0645\u0635\u0631\u0648\u0641\u0629" : "\u0645\u0639\u062A\u0645\u062F\u0629"}\u061B \u0633\u062C\u0644\u0627\u062A \u062F\u0648\u0627\u0645 \u0647\u0630\u0627 \u0627\u0644\u0634\u0647\u0631 \u0645\u0642\u0641\u0644\u0629${locked.status === "PAID" ? "" : ". \u0623\u0639\u062F \u0641\u062A\u062D \u0643\u0634\u0641 \u0627\u0644\u0631\u0648\u0627\u062A\u0628 \u0623\u0648\u0644\u0627\u064B"}`);
}
function display(r, p, e, now = /* @__PURE__ */ new Date()) {
  let state;
  if (r.status === "LEAVE" || r.status === "ABSENT" || r.status === "NO_RECORD") state = r.status;
  else if (r.checkIn && !r.checkOut) {
    const ended = r.shiftAssignment ? (0, import_attendance.shiftWindow)(r.shiftAssignment).end < now : (0, import_dates.dateOnlyStr)(r.date) < (0, import_dates.dateOnlyStr)((0, import_dates.dateOnly)(now));
    state = ended ? "NO_CHECKOUT" : r.lateMinutes ? "LATE" : "PRESENT";
  } else if (r.lateMinutes) state = "LATE";
  else if (r.earlyLeaveMinutes) state = "EARLY_LEAVE";
  else state = "COMPLETE";
  const pending = [];
  if ((state === "NO_RECORD" || state === "NO_CHECKOUT") && !r.reviewedAt) pending.push(state);
  if (r.lateExcuseStatus === "PENDING") pending.push("EXCUSE");
  if (r.lateMinutes && p.late.deduct && p.late.mode === "APPROVAL" && !r.lateDecision && !e.lateExempt && r.lateExcuseStatus !== "ACCEPTED") pending.push("LATE");
  const otApproval = e.overtimeNeedsApproval ?? p.overtime.needsApproval;
  if (r.overtimeMinutes >= p.overtime.minMinutes && r.overtimeMinutes > 0 && p.overtime.enabled && e.overtimeEligible !== false && otApproval && !r.overtimeDecision) pending.push("OVERTIME");
  const review = r.reviewedAt && !pending.length ? "APPROVED" : pending.length ? "NEEDS_REVIEW" : "OK";
  return { state, review, pending };
}
async function reevaluate(db, userIds, from, to, p, emp) {
  const recs = await db.attendance.findMany({ where: { userId: { in: userIds }, date: { gte: from, lte: to }, checkIn: { not: null } }, include: { shiftAssignment: true } });
  for (const r of recs) {
    const a = r.shiftAssignment && r.shiftAssignment.userId === r.userId ? r.shiftAssignment : null;
    const ev = await evaluateFor(db, r.userId, a, r.checkIn, r.checkOut, p, emp.get(r.userId) ?? {});
    const status = ["PRESENT", "LATE", "EARLY_LEAVE", "LATE_AND_EARLY"].includes(r.status) ? ev.status : r.status;
    if (status !== r.status || ev.lateMinutes !== r.lateMinutes || ev.earlyLeaveMinutes !== r.earlyLeaveMinutes || ev.workedMinutes !== r.workedMinutes || ev.overtimeMinutes !== r.overtimeMinutes) {
      await db.attendance.update({ where: { id: r.id }, data: { status, lateMinutes: ev.lateMinutes, earlyLeaveMinutes: ev.earlyLeaveMinutes, workedMinutes: ev.workedMinutes, overtimeMinutes: ev.overtimeMinutes } });
    }
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  assertOpen,
  display,
  empPolicies,
  empPolicySchema,
  evaluateFor,
  getPolicy,
  graceOf,
  readEmpPolicy,
  reevaluate,
  shiftAt
});
