"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var xlsx_exports = {};
__export(xlsx_exports, {
  JOD: () => JOD,
  addSheet: () => addSheet,
  readTable: () => readTable,
  toAmount: () => toAmount
});
module.exports = __toCommonJS(xlsx_exports);
var import_exceljs = __toESM(require("exceljs"));
const JOD = "#,##0.000;[Red]-#,##0.000";
function addSheet(wb, name, cols, rows, opts = {}) {
  const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: "frozen", ySplit: opts.title ? 2 : 1 }] });
  let headerRow = 1;
  if (opts.title) {
    ws.mergeCells(1, 1, 1, cols.length);
    const t = ws.getCell(1, 1);
    t.value = opts.title;
    t.font = { bold: true, size: 14, color: { argb: "FF0B4F6C" } };
    t.alignment = { horizontal: "center" };
    headerRow = 2;
  }
  const h = ws.getRow(headerRow);
  cols.forEach((c, i) => {
    const cell = h.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FF0B4F6C" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDDF0FB" } };
    cell.border = { bottom: { style: "thin", color: { argb: "FF7FB8D6" } } };
    ws.getColumn(i + 1).width = c.width ?? Math.max(12, c.header.length + 4);
    if (c.money) ws.getColumn(i + 1).numFmt = JOD;
    if (c.date) ws.getColumn(i + 1).numFmt = "yyyy-mm-dd";
  });
  rows.forEach((r, ri) => {
    const row = ws.getRow(headerRow + 1 + ri);
    cols.forEach((c, i) => {
      row.getCell(i + 1).value = r[c.key] ?? null;
    });
  });
  const last = headerRow + rows.length;
  ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: Math.max(last, headerRow), column: cols.length } };
  if (opts.totals?.length && rows.length) {
    const tr = ws.getRow(last + 1);
    tr.getCell(1).value = "\u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A";
    tr.font = { bold: true };
    for (const k of opts.totals) {
      const i = cols.findIndex((c) => c.key === k) + 1;
      const letter = ws.getColumn(i).letter;
      tr.getCell(i).value = { formula: `SUBTOTAL(9,${letter}${headerRow + 1}:${letter}${last})` };
    }
  }
  return ws;
}
async function readTable(buf, name) {
  const wb = new import_exceljs.default.Workbook();
  if (/\.csv$/i.test(name)) {
    const text = buf.toString("utf8").replace(/^﻿/, "");
    const rows = text.split(/\r?\n/).filter((l) => l.trim()).map(splitCsv);
    return { sheets: [{ name: "CSV", rows }] };
  }
  await wb.xlsx.load(buf);
  const sheets = wb.worksheets.map((ws) => {
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = row.values.slice(1).map((v) => {
        if (v && typeof v === "object") {
          const o = v;
          if ("result" in o) return o.result;
          if (o.richText) return o.richText.map((x) => x.text).join("");
          if (o.text) return o.text;
          if (v instanceof Date) return v.toISOString().slice(0, 10);
        }
        return v;
      });
      rows.push(vals);
    });
    return { name: ws.name, rows };
  });
  return { sheets };
}
function splitCsv(line) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
function toAmount(v) {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return v;
  let s = String(v).trim().replace(/[,\s]/g, "").replace(/[٠-٩]/g, (d) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(d)));
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  const n = Number(s);
  return Number.isFinite(n) ? neg ? -n : n : NaN;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  JOD,
  addSheet,
  readTable,
  toAmount
});
