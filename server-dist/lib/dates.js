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
var dates_exports = {};
__export(dates_exports, {
  addDays: () => addDays,
  ageFrom: () => ageFrom,
  atTime: () => atTime,
  dateOnly: () => dateOnly,
  dateOnlyStr: () => dateOnlyStr,
  endOfDay: () => endOfDay,
  minutesOf: () => minutesOf,
  rangeFromQuery: () => rangeFromQuery,
  startOfDay: () => startOfDay,
  ymd: () => ymd
});
module.exports = __toCommonJS(dates_exports);
const startOfDay = (d = /* @__PURE__ */ new Date()) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const endOfDay = (d = /* @__PURE__ */ new Date()) => {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
};
const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dateOnly = (d = /* @__PURE__ */ new Date()) => {
  const s = typeof d === "string" ? d.slice(0, 10) : ymd(d);
  return /* @__PURE__ */ new Date(`${s}T00:00:00.000Z`);
};
const dateOnlyStr = (d) => d.toISOString().slice(0, 10);
const rangeFromQuery = (from, to) => {
  const f = from ? startOfDay(/* @__PURE__ */ new Date(`${from}T00:00:00`)) : startOfDay();
  const t = to ? endOfDay(/* @__PURE__ */ new Date(`${to}T00:00:00`)) : endOfDay(f);
  return { from: f, to: t };
};
const minutesOf = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const atTime = (day, hhmm) => {
  const base = typeof day === "string" ? day.slice(0, 10) : dateOnlyStr(day);
  return /* @__PURE__ */ new Date(`${base}T${hhmm}:00`);
};
const ageFrom = (dob) => {
  if (!dob) return null;
  const now = /* @__PURE__ */ new Date();
  let age = now.getFullYear() - dob.getUTCFullYear();
  const m = now.getMonth() - dob.getUTCMonth();
  if (m < 0 || m === 0 && now.getDate() < dob.getUTCDate()) age--;
  return age;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  addDays,
  ageFrom,
  atTime,
  dateOnly,
  dateOnlyStr,
  endOfDay,
  minutesOf,
  rangeFromQuery,
  startOfDay,
  ymd
});
