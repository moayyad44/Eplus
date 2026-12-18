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
var phone_exports = {};
__export(phone_exports, {
  latinDigits: () => latinDigits,
  normalizePhone: () => normalizePhone
});
module.exports = __toCommonJS(phone_exports);
const ARABIC_DIGITS = {
  "\u0660": "0",
  "\u0661": "1",
  "\u0662": "2",
  "\u0663": "3",
  "\u0664": "4",
  "\u0665": "5",
  "\u0666": "6",
  "\u0667": "7",
  "\u0668": "8",
  "\u0669": "9",
  "\u06F0": "0",
  "\u06F1": "1",
  "\u06F2": "2",
  "\u06F3": "3",
  "\u06F4": "4",
  "\u06F5": "5",
  "\u06F6": "6",
  "\u06F7": "7",
  "\u06F8": "8",
  "\u06F9": "9"
};
const latinDigits = (s) => s.replace(/[٠-٩۰-۹]/g, (d) => ARABIC_DIGITS[d] ?? d);
function normalizePhone(input) {
  let s = latinDigits(input).replace(/[^\d+]/g, "");
  if (s.startsWith("+962")) s = "0" + s.slice(4);
  else if (s.startsWith("00962")) s = "0" + s.slice(5);
  else if (s.startsWith("962") && s.length === 12) s = "0" + s.slice(3);
  if (/^7\d{8}$/.test(s)) s = "0" + s;
  return s.replace(/\+/g, "");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  latinDigits,
  normalizePhone
});
