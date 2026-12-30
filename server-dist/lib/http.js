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
var http_exports = {};
__export(http_exports, {
  ah: () => ah,
  emptyToUndef: () => emptyToUndef,
  nullableStr: () => nullableStr,
  optionalDate: () => optionalDate,
  pageQuery: () => pageQuery,
  paged: () => paged,
  paginate: () => paginate,
  requiredDate: () => requiredDate,
  sortBy: () => sortBy
});
module.exports = __toCommonJS(http_exports);
var import_zod = require("zod");
const ah = (fn) => (req, res, next) => {
  fn(req, res, next).catch(next);
};
const pageQuery = import_zod.z.object({
  page: import_zod.z.coerce.number().int().min(1).default(1),
  pageSize: import_zod.z.coerce.number().int().min(1).max(200).default(20),
  q: import_zod.z.string().trim().optional(),
  sort: import_zod.z.string().optional(),
  order: import_zod.z.enum(["asc", "desc"]).default("desc")
});
const paginate = (p) => ({ skip: (p.page - 1) * p.pageSize, take: p.pageSize });
const paged = (items, total, p) => ({
  items,
  total,
  page: p.page,
  pageSize: p.pageSize,
  pageCount: Math.max(1, Math.ceil(total / p.pageSize))
});
const sortBy = (sort, allowed, fallback, order) => {
  const field = allowed.includes(sort ?? "") ? sort : fallback;
  return { [field]: order };
};
const optionalDate = import_zod.z.union([import_zod.z.string(), import_zod.z.date()]).optional().nullable().transform((v) => v ? new Date(v) : v === null ? null : void 0).refine((v) => v === void 0 || v === null || !Number.isNaN(v.getTime()), "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
const requiredDate = import_zod.z.union([import_zod.z.string().min(1), import_zod.z.date()]).transform((v) => new Date(v)).refine((v) => !Number.isNaN(v.getTime()), "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
const emptyToUndef = (s) => import_zod.z.preprocess((v) => v === "" || v === null ? void 0 : v, s.optional());
const nullableStr = (max = 500) => import_zod.z.preprocess((v) => typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v, import_zod.z.string().max(max).nullable().optional());
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ah,
  emptyToUndef,
  nullableStr,
  optionalDate,
  pageQuery,
  paged,
  paginate,
  requiredDate,
  sortBy
});
