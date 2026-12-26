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
var opening_exports = {};
__export(opening_exports, {
  openingRouter: () => openingRouter
});
module.exports = __toCommonJS(opening_exports);
var import_express = require("express");
var import_multer = __toESM(require("multer"));
var import_zod = require("zod");
var import_exceljs = __toESM(require("exceljs"));
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_settings = require("../../lib/settings");
var import_money = require("../../lib/money");
var import_journal = require("./journal");
var import_xlsx = require("./xlsx");
const openingRouter = (0, import_express.Router)();
const upload = (0, import_multer.default)({ storage: import_multer.default.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const KEY = "opening-import";
async function suggestions() {
  const [ar, credits, ins, po, paid, stock] = await Promise.all([
    import_prisma.prisma.$queryRaw`SELECT SUM(balance) v FROM invoices WHERE status NOT IN ('DRAFT','CANCELLED')`,
    import_prisma.prisma.$queryRaw`SELECT SUM(GREATEST("paidAmount" - "refundedAmount" - "patientShare" - "transferredFromInsurance", 0)) v FROM invoices WHERE status NOT IN ('DRAFT','CANCELLED')`,
    import_prisma.prisma.$queryRaw`SELECT SUM(GREATEST("insuranceAmount" - "paidAmount" - "transferredAmount" - "writtenOffAmount", 0)) v FROM insurance_claims WHERE "workflowStatus" <> 'CANCELLED'`,
    import_prisma.prisma.$queryRaw`SELECT SUM(total) v FROM purchase_orders WHERE status = 'RECEIVED'`,
    import_prisma.prisma.$queryRaw`SELECT SUM(amount) v FROM supplier_payments WHERE "voidedAt" IS NULL`,
    import_prisma.prisma.$queryRaw`SELECT SUM(quantity * "purchasePrice") v FROM inventory_items WHERE "deletedAt" IS NULL`
  ]);
  const v = (x) => Number((0, import_money.D)(x[0]?.v).toFixed(3));
  const cfg = await (0, import_settings.getSetting)("accounting");
  const perCompany = await import_prisma.prisma.$queryRaw`SELECT "companyId" c, SUM(GREATEST("insuranceAmount" - "paidAmount" - "transferredAmount" - "writtenOffAmount", 0)) v FROM insurance_claims WHERE "workflowStatus" <> 'CANCELLED' GROUP BY "companyId"`;
  const byAccount = {};
  for (const r of perCompany) {
    const acc = cfg.insuranceAccounts[r.c];
    if (acc) byAccount[acc] = { debit: Number((0, import_money.D)(byAccount[acc]?.debit ?? 0).add((0, import_money.D)(r.v)).toFixed(3)) };
  }
  return {
    ...byAccount,
    AR_PATIENTS: { debit: v(ar) },
    PATIENT_CREDITS: { credit: v(credits) },
    AR_INSURANCE: { debit: v(ins) },
    AP_SUPPLIERS: { credit: Math.max(0, Number((0, import_money.D)(po[0]?.v).sub((0, import_money.D)(paid[0]?.v)).toFixed(3))) },
    INVENTORY: { debit: v(stock) }
  };
}
openingRouter.get("/opening/template", (0, import_auth.requirePerm)("accounting.import"), (0, import_http.ah)(async (_req, res) => {
  const [accounts, sug] = await Promise.all([import_prisma.prisma.account.findMany({ where: { isGroup: false, isActive: true }, orderBy: { code: "asc" } }), suggestions()]);
  const types = { ASSET: "\u0623\u0635\u0648\u0644", LIABILITY: "\u0627\u0644\u062A\u0632\u0627\u0645\u0627\u062A", EQUITY: "\u062D\u0642\u0648\u0642 \u0645\u0644\u0643\u064A\u0629", REVENUE: "\u0625\u064A\u0631\u0627\u062F\u0627\u062A", EXPENSE: "\u0645\u0635\u0631\u0648\u0641\u0627\u062A" };
  const wb = new import_exceljs.default.Workbook();
  wb.creator = "EmergencyPlus Accounting";
  (0, import_xlsx.addSheet)(
    wb,
    "\u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629",
    [
      { header: "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628", key: "code", width: 12 },
      { header: "\u0627\u0633\u0645 \u0627\u0644\u062D\u0633\u0627\u0628", key: "name", width: 36 },
      { header: "\u0627\u0644\u0646\u0648\u0639", key: "type", width: 12 },
      { header: "\u0645\u062F\u064A\u0646", key: "debit", width: 14, money: true },
      { header: "\u062F\u0627\u0626\u0646", key: "credit", width: 14, money: true },
      { header: "\u0627\u0644\u062C\u0647\u0629 (\u0627\u062E\u062A\u064A\u0627\u0631\u064A)", key: "party", width: 20 },
      { header: "\u0645\u0644\u0627\u062D\u0638\u0629", key: "note", width: 24 },
      { header: "\u0645\u0642\u062A\u0631\u062D \u0645\u0646 EmergencyPlus (\u0645\u062F\u064A\u0646)", key: "sd", width: 18, money: true },
      { header: "\u0645\u0642\u062A\u0631\u062D \u0645\u0646 EmergencyPlus (\u062F\u0627\u0626\u0646)", key: "sc", width: 18, money: true }
    ],
    accounts.map((a) => ({ code: a.code, name: a.name, type: types[a.type], debit: null, credit: null, sd: (sug[a.systemKey ?? ""] ?? sug[a.id])?.debit || null, sc: (sug[a.systemKey ?? ""] ?? sug[a.id])?.credit || null })),
    { title: "\u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629 \u2014 EmergencyPlus Accounting (JOD)", totals: ["debit", "credit"] }
  );
  const help = wb.addWorksheet("\u062A\u0639\u0644\u064A\u0645\u0627\u062A", { views: [{ rightToLeft: true }] });
  help.getColumn(1).width = 110;
  [
    "\u062A\u0639\u0644\u064A\u0645\u0627\u062A \u062A\u0639\u0628\u0626\u0629 \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629",
    "1. \u0627\u0643\u062A\u0628 \u0631\u0635\u064A\u062F \u0643\u0644 \u062D\u0633\u0627\u0628 \u0641\u064A \u0639\u0645\u0648\u062F \xAB\u0645\u062F\u064A\u0646\xBB \u0623\u0648 \xAB\u062F\u0627\u0626\u0646\xBB (\u0648\u0627\u062D\u062F \u0641\u0642\u0637 \u0644\u0643\u0644 \u0633\u0637\u0631). \u0627\u062A\u0631\u0643 \u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A \u0628\u0644\u0627 \u0631\u0635\u064A\u062F \u0641\u0627\u0631\u063A\u0629.",
    "2. \u0627\u0644\u0623\u0635\u0648\u0644 \u0648\u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0623\u0631\u0635\u062F\u062A\u0647\u0627 \u0645\u062F\u064A\u0646\u0629 \u0639\u0627\u062F\u0629\u061B \u0627\u0644\u0627\u0644\u062A\u0632\u0627\u0645\u0627\u062A \u0648\u062D\u0642\u0648\u0642 \u0627\u0644\u0645\u0644\u0643\u064A\u0629 \u0648\u0627\u0644\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u062F\u0627\u0626\u0646\u0629.",
    "3. \u0639\u0645\u0648\u062F\u0627 \xAB\u0645\u0642\u062A\u0631\u062D \u0645\u0646 EmergencyPlus\xBB \u0623\u0631\u0642\u0627\u0645 \u064A\u0639\u0631\u0641\u0647\u0627 \u0627\u0644\u0628\u0631\u0646\u0627\u0645\u062C \u0627\u0644\u064A\u0648\u0645 (\u0630\u0645\u0645 \u0627\u0644\u0645\u0631\u0636\u0649\u060C \u0630\u0645\u0645 \u0627\u0644\u062A\u0623\u0645\u064A\u0646\u060C \u0627\u0644\u0645\u0648\u0631\u062F\u0648\u0646\u060C \u0627\u0644\u0645\u062E\u0632\u0648\u0646). \u0631\u0627\u062C\u0639\u0647\u0627 \u0648\u0627\u0646\u0633\u062E\u0647\u0627 \u0625\u0646 \u0643\u0627\u0646\u062A \u0635\u062D\u064A\u062D\u0629\u061B \u0644\u0627 \u062A\u064F\u0633\u062A\u0648\u0631\u062F \u062A\u0644\u0642\u0627\u0626\u064A\u0627\u064B.",
    "4. \u064A\u062C\u0628 \u0623\u0646 \u064A\u062A\u0633\u0627\u0648\u0649 \u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u0645\u062F\u064A\u0646 \u0648\u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u062F\u0627\u0626\u0646. \u0625\u0646 \u0644\u0645 \u064A\u062A\u0633\u0627\u0648\u064A\u0627 \u064A\u0645\u0643\u0646 \u0639\u0646\u062F \u0627\u0644\u0627\u0633\u062A\u064A\u0631\u0627\u062F \u0625\u0643\u0645\u0627\u0644 \u0627\u0644\u0641\u0631\u0642 \u0641\u064A \xAB\u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629\xBB.",
    "5. \u0644\u0627 \u062A\u063A\u064A\u0651\u0631 \u0623\u0631\u0642\u0627\u0645 \u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A\u061B \u064A\u0645\u0643\u0646\u0643 \u062D\u0630\u0641 \u0627\u0644\u0635\u0641\u0648\u0641 \u0627\u0644\u0641\u0627\u0631\u063A\u0629. \u064A\u0645\u0643\u0646 \u0625\u0636\u0627\u0641\u0629 \u062D\u0633\u0627\u0628 \u062C\u062F\u064A\u062F \u0645\u0646 \xAB\u062F\u0644\u064A\u0644 \u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A\xBB \u062B\u0645 \u062A\u0646\u0632\u064A\u0644 \u0627\u0644\u0642\u0627\u0644\u0628 \u0645\u0646 \u062C\u062F\u064A\u062F.",
    "6. \u0628\u0639\u062F \u0627\u0644\u0631\u0641\u0639 \u062A\u0638\u0647\u0631 \u0645\u0639\u0627\u064A\u0646\u0629 \u0628\u0643\u0644 \u0627\u0644\u0623\u062E\u0637\u0627\u0621 \u0648\u0627\u0644\u062A\u062D\u0630\u064A\u0631\u0627\u062A\u060C \u0648\u0644\u0627 \u064A\u064F\u0633\u062C\u064E\u0651\u0644 \u0634\u064A\u0621 \u0642\u0628\u0644 \u0627\u0644\u062A\u0623\u0643\u064A\u062F. \u0627\u0644\u0627\u0633\u062A\u064A\u0631\u0627\u062F \u0645\u0631\u0629 \u062B\u0627\u0646\u064A\u0629 \u064A\u0633\u062A\u0628\u062F\u0644 \u0627\u0644\u0642\u064A\u062F \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A \u0627\u0644\u0633\u0627\u0628\u0642."
  ].forEach((t, i) => {
    const c = help.getCell(i + 1, 1);
    c.value = t;
    if (!i) c.font = { bold: true, size: 13 };
  });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="opening-balances.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));
const HEAD = { code: /رقم الحساب|رمز الحساب|code/i, debit: /^مدين$|debit/i, credit: /^دائن$|credit/i, party: /الجهة|party/i, note: /ملاحظ|بيان|note/i, name: /اسم الحساب|name/i };
async function analyse(file, sheetName, cols) {
  const { sheets } = await (0, import_xlsx.readTable)(file.buffer, file.originalname);
  if (!sheets.length) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0644\u0641 \u0644\u0627 \u064A\u062D\u062A\u0648\u064A \u0623\u0648\u0631\u0627\u0642 \u0639\u0645\u0644");
  const sheet = sheets.find((s) => s.name === sheetName) ?? sheets[0];
  const headerIdx = sheet.rows.findIndex((r) => r.some((c) => HEAD.code.test(String(c ?? ""))));
  if (headerIdx < 0 && !cols?.code) throw (0, import_errors.badRequest)("\u0644\u0645 \u064A\u064F\u0639\u062B\u0631 \u0639\u0644\u0649 \u0639\u0645\u0648\u062F \xAB\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628\xBB \u0641\u064A \u0627\u0644\u0648\u0631\u0642\u0629. \u0627\u062E\u062A\u0631 \u0627\u0644\u0623\u0639\u0645\u062F\u0629 \u064A\u062F\u0648\u064A\u0627\u064B \u0623\u0648 \u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0642\u0627\u0644\u0628");
  const header = (sheet.rows[Math.max(headerIdx, 0)] ?? []).map((c) => String(c ?? "").trim());
  const find = (k) => cols?.[k] ?? header.findIndex((h) => HEAD[k].test(h));
  const map = { code: find("code"), debit: find("debit"), credit: find("credit"), party: find("party"), note: find("note"), name: find("name") };
  if (map.debit < 0 || map.credit < 0) throw (0, import_errors.badRequest)("\u0644\u0645 \u064A\u064F\u0639\u062B\u0631 \u0639\u0644\u0649 \u0639\u0645\u0648\u062F\u064A \xAB\u0645\u062F\u064A\u0646\xBB \u0648\xAB\u062F\u0627\u0626\u0646\xBB");
  const accounts = await import_prisma.prisma.account.findMany();
  const rows = [];
  const seen = /* @__PURE__ */ new Map();
  sheet.rows.slice(headerIdx + 1).forEach((r, i) => {
    const code = String(r[map.code] ?? "").trim();
    if (!code || /الإجمالي/.test(code)) return;
    const debit2 = (0, import_xlsx.toAmount)(r[map.debit]), credit2 = (0, import_xlsx.toAmount)(r[map.credit]);
    const row = { row: headerIdx + 2 + i, code, name: map.name >= 0 ? String(r[map.name] ?? "") : "", debit: debit2, credit: credit2, party: map.party >= 0 ? String(r[map.party] ?? "").trim() || null : null, note: map.note >= 0 ? String(r[map.note] ?? "").trim() || null : null, accountId: null, accountName: null, errors: [], warnings: [] };
    if (Number.isNaN(debit2) || Number.isNaN(credit2)) row.errors.push("\u0645\u0628\u0644\u063A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
    if (!row.errors.length && !debit2 && !credit2) return;
    if (debit2 < 0 || credit2 < 0) row.errors.push("\u0627\u0644\u0645\u0628\u0627\u0644\u063A \u0644\u0627 \u062A\u0643\u0648\u0646 \u0633\u0627\u0644\u0628\u0629");
    if (debit2 && credit2) row.errors.push("\u0645\u062F\u064A\u0646 \u0648\u062F\u0627\u0626\u0646 \u0641\u064A \u0627\u0644\u0633\u0637\u0631 \u0646\u0641\u0633\u0647");
    const a = accounts.find((x) => x.code === code);
    if (!a) row.errors.push("\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u062F\u0644\u064A\u0644 \u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A");
    else {
      row.accountId = a.id;
      row.accountName = a.name;
      if (a.isGroup) row.errors.push("\u062D\u0633\u0627\u0628 \u0631\u0626\u064A\u0633\u064A: \u0627\u0633\u062A\u062E\u062F\u0645 \u062D\u0633\u0627\u0628\u0627\u062A\u0647 \u0627\u0644\u0641\u0631\u0639\u064A\u0629");
      if (!a.isActive) row.errors.push("\u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0648\u0642\u0648\u0641");
      if (row.name && row.name.trim() !== a.name) row.warnings.push(`\u0627\u0644\u0627\u0633\u0645 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \xAB${row.name}\xBB \u064A\u062E\u062A\u0644\u0641 \u0639\u0646 \xAB${a.name}\xBB`);
      const natural = a.nature === "DEBIT" ? "debit" : "credit";
      if (natural === "debit" && credit2 || natural === "credit" && debit2) row.warnings.push("\u0627\u0644\u0631\u0635\u064A\u062F \u0639\u0644\u0649 \u0639\u0643\u0633 \u0637\u0628\u064A\u0639\u0629 \u0627\u0644\u062D\u0633\u0627\u0628");
      if (["REVENUE", "EXPENSE"].includes(a.type)) row.warnings.push("\u062D\u0633\u0627\u0628\u0627\u062A \u0627\u0644\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0648\u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u062A\u0628\u062F\u0623 \u0627\u0644\u0633\u0646\u0629 \u0639\u0627\u062F\u0629 \u0628\u0635\u0641\u0631");
    }
    const dup = seen.get(`${code}|${row.party ?? ""}`);
    if (dup) row.errors.push(`\u0645\u0643\u0631\u0631 (\u0627\u0644\u0633\u0637\u0631 ${dup})`);
    seen.set(`${code}|${row.party ?? ""}`, row.row);
    rows.push(row);
  });
  const good = rows.filter((r) => !r.errors.length);
  const debit = Number(good.reduce((t, r) => t.add((0, import_money.r3)(r.debit)), (0, import_money.D)(0)).toFixed(3)), credit = Number(good.reduce((t, r) => t.add((0, import_money.r3)(r.credit)), (0, import_money.D)(0)).toFixed(3));
  const existing = await import_prisma.prisma.journalEntry.findUnique({ where: { sourceKey: KEY }, select: { id: true, number: true, status: true, totalDebit: true } });
  return { sheets: sheets.map((s) => s.name), sheet: sheet.name, header, map, rows, totals: { debit, credit, difference: Number((debit - credit).toFixed(3)), rows: rows.length, valid: good.length, invalid: rows.length - good.length }, existing };
}
openingRouter.post("/opening/preview", (0, import_auth.requirePerm)("accounting.import"), upload.single("file"), (0, import_http.ah)(async (req, res) => {
  if (!req.file) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0645\u0644\u0641 Excel \u0623\u0648 CSV");
  if (!/\.(xlsx|csv)$/i.test(req.file.originalname)) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0644\u0641 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 .xlsx \u0623\u0648 .csv");
  const q = (0, import_validate.parse)(import_zod.z.object({ sheet: import_zod.z.string().optional(), cols: import_zod.z.string().optional() }), req.body);
  const cols = q.cols ? JSON.parse(q.cols) : void 0;
  res.json(await analyse(req.file, q.sheet, cols));
}));
openingRouter.post("/opening/import", (0, import_auth.requirePerm)("accounting.import"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({
    date: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D"),
    fillDifference: import_zod.z.boolean().default(false),
    fileName: (0, import_http.nullableStr)(200),
    rows: import_zod.z.array(import_zod.z.object({ accountId: import_zod.z.string().uuid(), debit: import_zod.z.number().min(0), credit: import_zod.z.number().min(0), party: (0, import_http.nullableStr)(150), note: (0, import_http.nullableStr)(300) })).min(1, "\u0644\u0627 \u062A\u0648\u062C\u062F \u0635\u0641\u0648\u0641 \u0635\u0627\u0644\u062D\u0629 \u0644\u0644\u0627\u0633\u062A\u064A\u0631\u0627\u062F").max(5e3)
  }), req.body);
  const cfg = await (0, import_settings.getSetting)("accounting");
  if (cfg.startDate && b.date > cfg.startDate) throw (0, import_errors.badRequest)(`\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629 \u064A\u062C\u0628 \u0623\u0644\u0627 \u064A\u0643\u0648\u0646 \u0628\u0639\u062F \u062A\u0627\u0631\u064A\u062E \u0628\u062F\u0621 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u0629 (${cfg.startDate})`);
  const lines = b.rows.filter((r) => r.debit || r.credit).map((r) => ({ accountId: r.accountId, debit: r.debit, credit: r.credit, partyName: r.party, description: r.note }));
  const d = lines.reduce((t, l) => t.add((0, import_money.r3)(l.debit)), (0, import_money.D)(0)), c = lines.reduce((t, l) => t.add((0, import_money.r3)(l.credit)), (0, import_money.D)(0));
  if (!d.eq(c)) {
    if (!b.fillDifference) throw (0, import_errors.badRequest)(`\u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u063A\u064A\u0631 \u0645\u062A\u0648\u0627\u0632\u0646\u0629: \u0627\u0644\u0645\u062F\u064A\u0646 ${d.toFixed(3)} \u0648\u0627\u0644\u062F\u0627\u0626\u0646 ${c.toFixed(3)}. \u0635\u062D\u0651\u062D \u0627\u0644\u0645\u0644\u0641 \u0623\u0648 \u0627\u062E\u062A\u0631 \u0625\u0643\u0645\u0627\u0644 \u0627\u0644\u0641\u0631\u0642 \u0641\u064A \u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629`);
    const ob = cfg.accountMap.OPENING_BALANCES ?? (await import_prisma.prisma.account.findUniqueOrThrow({ where: { systemKey: "OPENING_BALANCES" } })).id;
    const diff = d.sub(c);
    lines.push({ accountId: ob, debit: diff.lt(0) ? diff.abs().toNumber() : 0, credit: diff.gt(0) ? diff.toNumber() : 0, partyName: null, description: "\u0641\u0631\u0642 \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629" });
  }
  const input = { date: b.date, type: "OPENING", description: "\u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629 (\u0627\u0633\u062A\u064A\u0631\u0627\u062F Excel)", reference: b.fileName ?? null, lines };
  const e = await import_prisma.prisma.$transaction(async (tx) => {
    await (0, import_journal.ensureOpenPeriod)(tx, (0, import_journal.dayOf)(b.date));
    const existing = await tx.journalEntry.findUnique({ where: { sourceKey: KEY } });
    const out = existing && existing.status !== "DELETED" ? await (0, import_journal.updateEntry)(tx, req.ctx, existing.id, input, { reason: "\u0625\u0639\u0627\u062F\u0629 \u0627\u0633\u062A\u064A\u0631\u0627\u062F \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629" }) : existing ? null : await (0, import_journal.createEntry)(tx, req.ctx, input, { post: true, sourceKey: KEY });
    if (!out) throw (0, import_errors.badRequest)("\u0627\u0644\u0642\u064A\u062F \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A \u0627\u0644\u0633\u0627\u0628\u0642 \u0645\u062D\u0630\u0648\u0641\u061B \u0627\u0633\u062A\u0639\u062F\u0647 \u0623\u0648 \u0623\u0646\u0634\u0626 \u0642\u064A\u062F\u0627\u064B \u064A\u062F\u0648\u064A\u0627\u064B");
    await (0, import_audit.audit)(tx, req.ctx, { action: "accounting.import", entityType: "journal_entry", entityId: out.id, summary: `\u0627\u0633\u062A\u064A\u0631\u0627\u062F \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629: ${lines.length} \u0633\u0637\u0631 \u2014 ${b.fileName ?? ""}` });
    return out;
  });
  res.json({ id: e.id, number: e.number, lines: lines.length, total: Number((0, import_money.D)(e.totalDebit).toFixed(3)) });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  openingRouter
});
