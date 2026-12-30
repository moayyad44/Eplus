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
var common_exports = {};
__export(common_exports, {
  amountInWords: () => amountInWords,
  diffFields: () => diffFields,
  docNumber: () => docNumber,
  docRevision: () => docRevision
});
module.exports = __toCommonJS(common_exports);
var import_counters = require("../../lib/counters");
async function docNumber(tx, prefix, width = 6) {
  return `${prefix}-${(0, import_counters.pad)(await (0, import_counters.nextCounter)(tx, `acc-${prefix}`), width)}`;
}
async function docRevision(tx, docType, docId, version, action, snapshot, userId, changes, reason) {
  await tx.docRevision.create({ data: { docType, docId, version, action, snapshot, changes: changes ?? void 0, reason: reason || null, userId } });
}
function diffFields(a, b) {
  return Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => ({ field: k, from: a[k] ?? null, to: b[k] ?? null }));
}
const ONES = ["", "\u0648\u0627\u062D\u062F", "\u0627\u062B\u0646\u0627\u0646", "\u062B\u0644\u0627\u062B\u0629", "\u0623\u0631\u0628\u0639\u0629", "\u062E\u0645\u0633\u0629", "\u0633\u062A\u0629", "\u0633\u0628\u0639\u0629", "\u062B\u0645\u0627\u0646\u064A\u0629", "\u062A\u0633\u0639\u0629", "\u0639\u0634\u0631\u0629", "\u0623\u062D\u062F \u0639\u0634\u0631", "\u0627\u062B\u0646\u0627 \u0639\u0634\u0631", "\u062B\u0644\u0627\u062B\u0629 \u0639\u0634\u0631", "\u0623\u0631\u0628\u0639\u0629 \u0639\u0634\u0631", "\u062E\u0645\u0633\u0629 \u0639\u0634\u0631", "\u0633\u062A\u0629 \u0639\u0634\u0631", "\u0633\u0628\u0639\u0629 \u0639\u0634\u0631", "\u062B\u0645\u0627\u0646\u064A\u0629 \u0639\u0634\u0631", "\u062A\u0633\u0639\u0629 \u0639\u0634\u0631"];
const TENS = ["", "", "\u0639\u0634\u0631\u0648\u0646", "\u062B\u0644\u0627\u062B\u0648\u0646", "\u0623\u0631\u0628\u0639\u0648\u0646", "\u062E\u0645\u0633\u0648\u0646", "\u0633\u062A\u0648\u0646", "\u0633\u0628\u0639\u0648\u0646", "\u062B\u0645\u0627\u0646\u0648\u0646", "\u062A\u0633\u0639\u0648\u0646"];
const HUNDREDS = ["", "\u0645\u0627\u0626\u0629", "\u0645\u0627\u0626\u062A\u0627\u0646", "\u062B\u0644\u0627\u062B\u0645\u0627\u0626\u0629", "\u0623\u0631\u0628\u0639\u0645\u0627\u0626\u0629", "\u062E\u0645\u0633\u0645\u0627\u0626\u0629", "\u0633\u062A\u0645\u0627\u0626\u0629", "\u0633\u0628\u0639\u0645\u0627\u0626\u0629", "\u062B\u0645\u0627\u0646\u0645\u0627\u0626\u0629", "\u062A\u0633\u0639\u0645\u0627\u0626\u0629"];
function below1000(n) {
  const h = Math.floor(n / 100), r = n % 100;
  const parts = [];
  if (h) parts.push(HUNDREDS[h]);
  if (r) parts.push(r < 20 ? ONES[r] : r % 10 ? `${ONES[r % 10]} \u0648${TENS[Math.floor(r / 10)]}` : TENS[Math.floor(r / 10)]);
  return parts.join(" \u0648");
}
function scale(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${below1000(n)} ${few}`;
  return `${below1000(n)} ${many}`;
}
function integerWords(n) {
  if (n === 0) return "\u0635\u0641\u0631";
  const m = Math.floor(n / 1e6), t = Math.floor(n % 1e6 / 1e3), r = n % 1e3;
  const parts = [];
  if (m) parts.push(scale(m, "\u0645\u0644\u064A\u0648\u0646", "\u0645\u0644\u064A\u0648\u0646\u0627\u0646", "\u0645\u0644\u0627\u064A\u064A\u0646", "\u0645\u0644\u064A\u0648\u0646"));
  if (t) parts.push(scale(t, "\u0623\u0644\u0641", "\u0623\u0644\u0641\u0627\u0646", "\u0622\u0644\u0627\u0641", "\u0623\u0644\u0641"));
  if (r) parts.push(below1000(r));
  return parts.join(" \u0648");
}
function amountInWords(v) {
  const fils = Math.round(v * 1e3);
  const d = Math.floor(fils / 1e3), f = fils % 1e3;
  const dWord = d === 0 ? "" : d === 1 ? "\u062F\u064A\u0646\u0627\u0631 \u0648\u0627\u062D\u062F" : d === 2 ? "\u062F\u064A\u0646\u0627\u0631\u0627\u0646" : `${integerWords(d)} ${d % 100 >= 3 && d % 100 <= 10 ? "\u062F\u0646\u0627\u0646\u064A\u0631" : "\u062F\u064A\u0646\u0627\u0631\u0627\u064B"}`;
  const fWord = f ? `${integerWords(f)} \u0641\u0644\u0633` : "";
  return `${[dWord, fWord].filter(Boolean).join(" \u0648") || "\u0635\u0641\u0631"} \u0641\u0642\u0637 \u0644\u0627 \u063A\u064A\u0631`;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  amountInWords,
  diffFields,
  docNumber,
  docRevision
});
