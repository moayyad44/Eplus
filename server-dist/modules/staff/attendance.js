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
var attendance_exports = {};
__export(attendance_exports, {
  evaluateAttendance: () => evaluateAttendance,
  shiftWindow: () => shiftWindow
});
module.exports = __toCommonJS(attendance_exports);
var import_dates = require("../../lib/dates");
function shiftWindow(a) {
  const start = (0, import_dates.atTime)(a.date, a.startTime);
  let end = (0, import_dates.atTime)(a.date, a.endTime);
  if ((0, import_dates.minutesOf)(a.endTime) <= (0, import_dates.minutesOf)(a.startTime)) end = (0, import_dates.addDays)(end, 1);
  return { start, end };
}
const mins = (a, b) => Math.round((a.getTime() - b.getTime()) / 6e4);
function evaluateAttendance(assignment, checkIn, checkOut, options) {
  const o = typeof options === "number" ? { graceMinutes: options } : options;
  const actual = checkIn && checkOut ? Math.max(0, mins(checkOut, checkIn)) : 0;
  if (!checkIn) return { status: "ABSENT", lateMinutes: 0, earlyLeaveMinutes: 0, workedMinutes: 0, overtimeMinutes: 0 };
  if (!assignment) return { status: "PRESENT", lateMinutes: 0, earlyLeaveMinutes: 0, workedMinutes: actual, overtimeMinutes: 0 };
  const { start, end } = shiftWindow(assignment);
  const late = mins(checkIn, start);
  const lateMinutes = late > o.graceMinutes ? late : 0;
  const early = checkOut ? mins(end, checkOut) : 0;
  const earlyLeaveMinutes = early > o.graceMinutes ? early : 0;
  let overtimeMinutes = 0;
  if (checkOut) {
    const stop = o.nextStart && o.nextStart < checkOut ? o.nextStart : checkOut;
    const from = checkIn > end ? checkIn : end;
    overtimeMinutes = Math.max(0, mins(stop, from));
  }
  if (o.requireCheckout === false && o.extensionMinutes) overtimeMinutes = Math.max(overtimeMinutes, o.extensionMinutes);
  let workedMinutes = actual;
  if (o.method === "SCHEDULE") {
    const from = checkIn > start ? checkIn : start;
    const to = checkOut && checkOut < end ? checkOut : end;
    workedMinutes = Math.max(0, mins(to, from)) + overtimeMinutes;
  }
  const status = lateMinutes && earlyLeaveMinutes ? "LATE_AND_EARLY" : lateMinutes ? "LATE" : earlyLeaveMinutes ? "EARLY_LEAVE" : "PRESENT";
  return { status, lateMinutes, earlyLeaveMinutes, workedMinutes, overtimeMinutes };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  evaluateAttendance,
  shiftWindow
});
