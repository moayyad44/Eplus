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
var stateMachine_exports = {};
__export(stateMachine_exports, {
  ACTIVE_STATUSES: () => ACTIVE_STATUSES,
  FLOW: () => FLOW,
  TARGET_PERMISSIONS: () => TARGET_PERMISSIONS,
  TERMINAL: () => TERMINAL,
  checkTransition: () => checkTransition
});
module.exports = __toCommonJS(stateMachine_exports);
const FLOW = ["WAITING", "CALLED", "WITH_NURSE", "WITH_DOCTOR", "IN_LAB", "WAITING_PAYMENT", "COMPLETED"];
const ACTIVE_STATUSES = ["WAITING", "CALLED", "WITH_NURSE", "WITH_DOCTOR", "IN_LAB", "WAITING_PAYMENT"];
const TERMINAL = ["COMPLETED", "CANCELLED", "NO_SHOW"];
const TARGET_PERMISSIONS = {
  WAITING: ["queue.manage", "queue.call"],
  CALLED: ["queue.call"],
  WITH_NURSE: ["queue.call"],
  WITH_DOCTOR: ["queue.call", "consultation.manage"],
  IN_LAB: ["queue.call", "consultation.manage"],
  WAITING_PAYMENT: ["queue.call", "consultation.manage"],
  COMPLETED: ["queue.manage", "consultation.manage", "payments.create"],
  CANCELLED: ["queue.manage"],
  NO_SHOW: ["queue.manage"]
};
function checkTransition(from, to, perms) {
  if (from === to) return { ok: false, reason: "\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0628\u0627\u0644\u0641\u0639\u0644 \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u062D\u0627\u0644\u0629" };
  if (!TARGET_PERMISSIONS[to].some((p) => perms.has(p))) return { ok: false, reason: "\u0644\u064A\u0633\u062A \u0644\u062F\u064A\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0644\u0646\u0642\u0644 \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0625\u0644\u0649 \u0647\u0630\u0647 \u0627\u0644\u062D\u0627\u0644\u0629" };
  if (to === "CANCELLED" || to === "NO_SHOW") {
    if (TERMINAL.includes(from)) return { ok: false, reason: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0621 \u0632\u064A\u0627\u0631\u0629 \u0645\u0646\u062A\u0647\u064A\u0629" };
    if (to === "NO_SHOW" && !["WAITING", "CALLED"].includes(from)) return { ok: false, reason: "\u062D\u0627\u0644\u0629 \u0639\u062F\u0645 \u0627\u0644\u062D\u0636\u0648\u0631 \u0645\u062A\u0627\u062D\u0629 \u0641\u0642\u0637 \u0642\u0628\u0644 \u062F\u062E\u0648\u0644 \u0627\u0644\u0645\u0631\u064A\u0636" };
    return { ok: true, revert: false };
  }
  const fi = FLOW.indexOf(from);
  const ti = FLOW.indexOf(to);
  const normalReturn = from === "IN_LAB" && to === "WITH_DOCTOR";
  const revert = !normalReturn && (TERMINAL.includes(from) || ti < fi);
  if (revert && !perms.has("queue.revert")) return { ok: false, reason: "\u0625\u0631\u062C\u0627\u0639 \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0625\u0644\u0649 \u062D\u0627\u0644\u0629 \u0633\u0627\u0628\u0642\u0629 \u064A\u062A\u0637\u0644\u0628 \u0635\u0644\u0627\u062D\u064A\u0629 \u062E\u0627\u0635\u0629" };
  return { ok: true, revert };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ACTIVE_STATUSES,
  FLOW,
  TARGET_PERMISSIONS,
  TERMINAL,
  checkTransition
});
