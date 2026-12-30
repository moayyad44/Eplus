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
var imports_exports = {};
__export(imports_exports, {
  importsRouter: () => importsRouter
});
module.exports = __toCommonJS(imports_exports);
var import_express = require("express");
var import_multer = __toESM(require("multer"));
var import_exceljs = __toESM(require("exceljs"));
var import_zod = require("zod");
var import_context = require("../../auth/context");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_settings = require("../../lib/settings");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_journal = require("./journal");
var import_link = require("./link");
var import_common = require("./common");
var import_link2 = require("./link");
var import_accounts = require("./accounts");
var import_treasury = require("./treasury");
var import_xlsx = require("./xlsx");
const importsRouter = (0, import_express.Router)();
const upload = (0, import_multer.default)({ storage: import_multer.default.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const num = (v) => v === "" ? NaN : (0, import_xlsx.toAmount)(v);
function dateOf(v) {
  const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}
const yes = (v) => /^(نعم|y|yes|true|1)$/i.test(v.trim());
const TYPES = { \u0623\u0635\u0648\u0644: "ASSET", \u0627\u0635\u0648\u0644: "ASSET", \u062E\u0635\u0648\u0645: "LIABILITY", "\u062D\u0642\u0648\u0642 \u0645\u0644\u0643\u064A\u0629": "EQUITY", "\u062D\u0642\u0648\u0642 \u0627\u0644\u0645\u0644\u0643\u064A\u0629": "EQUITY", \u0625\u064A\u0631\u0627\u062F\u0627\u062A: "REVENUE", \u0627\u064A\u0631\u0627\u062F\u0627\u062A: "REVENUE", \u0645\u0635\u0631\u0648\u0641\u0627\u062A: "EXPENSE", \u0645\u0635\u0627\u0631\u064A\u0641: "EXPENSE" };
async function lookups(db) {
  const [accounts, treasuries, categories, methods, suppliers] = await Promise.all([
    db.account.findMany(),
    db.treasury.findMany({ where: { isActive: true } }),
    db.expenseCategory.findMany({ where: { isActive: true } }),
    db.paymentMethod.findMany(),
    db.supplier.findMany({ where: { deletedAt: null } })
  ]);
  const norm = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const code = (v) => String(v).replace(/[٠-٩]/g, (d) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(d))).replace(/\s+/g, "").replace(/\.0+$/, "");
  const byCode = (v) => accounts.find((a) => a.code === code(v));
  return {
    /** By its code only (the chart of accounts import). */
    accountByCode: byCode,
    /** By code, or by its exact name when that name is unique. */
    account: (v) => byCode(v) ?? (() => {
      const m = accounts.filter((a) => norm(a.name) === norm(String(v)));
      return m.length === 1 ? m[0] : void 0;
    })(),
    /** Why an account cannot take entries (not found / main account, with its sub-accounts to choose from), or null. */
    accountProblem: (v, a, label = "\u0627\u0644\u062D\u0633\u0627\u0628") => {
      if (!a) return `${label} \xAB${v}\xBB \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u062F\u0644\u064A\u0644 \u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A\u061B \u0627\u0643\u062A\u0628 \u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 (\u0645\u062B\u0644 2101) \u0623\u0648 \u0627\u0633\u0645\u0647 \u0643\u0645\u0627 \u0647\u0648 \u0641\u064A \u0627\u0644\u062F\u0644\u064A\u0644`;
      if (!a.isGroup) return null;
      const subs = accounts.filter((x) => x.parentId === a.id && !x.isGroup && x.isActive).slice(0, 5).map((x) => `${x.code} ${x.name}`);
      return `${label} ${a.code} \xAB${a.name}\xBB \u062D\u0633\u0627\u0628 \u0631\u0626\u064A\u0633\u064A \u0644\u0627 \u062A\u064F\u0633\u062C\u064E\u0651\u0644 \u0639\u0644\u064A\u0647 \u0642\u064A\u0648\u062F\u061B \u0627\u062E\u062A\u0631 \u062D\u0633\u0627\u0628\u0627\u064B \u0641\u0631\u0639\u064A\u0627\u064B${subs.length ? ` \u062A\u062D\u062A\u0647: ${subs.join("\u060C ")}` : ""}`;
    },
    treasury: (name) => treasuries.find((t) => norm(t.name) === norm(name)),
    category: (name) => categories.find((c) => norm(c.name) === norm(name)),
    method: (name) => methods.find((m) => norm(m.name) === norm(name) || norm(m.code) === norm(name)),
    supplier: (name) => suppliers.find((s) => norm(s.name) === norm(name)),
    accounts
  };
}
const need = (r, ...keys) => {
  for (const k of keys) if (!r.values[k]?.trim()) r.errors.push(`\xAB${k}\xBB \u0645\u0637\u0644\u0648\u0628`);
};
const T = {
  accounts: {
    title: "\u062F\u0644\u064A\u0644 \u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A",
    perm: "accounting.accounts.manage",
    columns: [
      { key: "code", header: "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628", required: true, note: "\u0623\u0631\u0642\u0627\u0645 \u0641\u0642\u0637\u060C \u0641\u0631\u064A\u062F" },
      { key: "name", header: "\u0627\u0633\u0645 \u0627\u0644\u062D\u0633\u0627\u0628", required: true, note: "" },
      { key: "parent", header: "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0628", note: "\u062D\u0633\u0627\u0628 \u0645\u0648\u062C\u0648\u062F \u0623\u0648 \u0648\u0627\u0631\u062F \u0641\u064A \u0633\u0637\u0631 \u0633\u0627\u0628\u0642 \u0645\u0646 \u0646\u0641\u0633 \u0627\u0644\u0645\u0644\u0641" },
      { key: "type", header: "\u0627\u0644\u0646\u0648\u0639", note: "\u0623\u0635\u0648\u0644 / \u062E\u0635\u0648\u0645 / \u062D\u0642\u0648\u0642 \u0645\u0644\u0643\u064A\u0629 / \u0625\u064A\u0631\u0627\u062F\u0627\u062A / \u0645\u0635\u0631\u0648\u0641\u0627\u062A (\u0625\u0644\u0632\u0627\u0645\u064A \u0625\u0630\u0627 \u0644\u0645 \u064A\u0648\u062C\u062F \u0623\u0628)" },
      { key: "group", header: "\u062D\u0633\u0627\u0628 \u0631\u0626\u064A\u0633\u064A", note: "\u0646\u0639\u0645 / \u0644\u0627" }
    ],
    async check(rows, db) {
      const L = await lookups(db);
      const seen = /* @__PURE__ */ new Set();
      for (const r of rows) {
        need(r, "code", "name");
        const v = r.values;
        if (v.code && !/^[0-9A-Za-z.-]+$/.test(v.code)) r.errors.push("\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628: \u0623\u0631\u0642\u0627\u0645 \u0648\u0623\u062D\u0631\u0641 \u0625\u0646\u062C\u0644\u064A\u0632\u064A\u0629 \u0641\u0642\u0637");
        if (v.code && L.accountByCode(v.code)) {
          r.skip = true;
          r.warnings.push("\u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0648\u062C\u0648\u062F\u061B \u0633\u064A\u064F\u062A\u062C\u0627\u0648\u0632");
        }
        if (seen.has(v.code)) r.errors.push("\u0631\u0642\u0645 \u0645\u0643\u0631\u0631 \u0641\u064A \u0627\u0644\u0645\u0644\u0641");
        if (v.parent && !L.accountByCode(v.parent) && !seen.has(v.parent)) r.errors.push(`\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0628 ${v.parent} \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F`);
        const type = v.type ? TYPES[v.type.trim()] ?? (/^(ASSET|LIABILITY|EQUITY|REVENUE|EXPENSE)$/.test(v.type.trim().toUpperCase()) ? v.type.trim().toUpperCase() : void 0) : void 0;
        if (v.type && !type) r.errors.push("\u0627\u0644\u0646\u0648\u0639 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
        if (!v.parent && !type) r.errors.push("\u062D\u062F\u0651\u062F \u0627\u0644\u0646\u0648\u0639 \u0644\u0644\u062D\u0633\u0627\u0628 \u0628\u0644\u0627 \u0623\u0628");
        seen.add(v.code);
        r.data = { code: v.code.trim(), name: v.name.trim(), parent: v.parent.trim(), type, isGroup: yes(v.group) };
      }
    },
    async save(tx, ctx, rows) {
      let n = 0;
      for (const r of rows) {
        const d = r.data;
        const parent = d.parent ? await tx.account.findUnique({ where: { code: d.parent } }) : null;
        await (0, import_accounts.createAccount)(tx, ctx, { code: d.code, name: d.name, parentId: parent?.id ?? null, type: d.type, isGroup: d.isGroup, description: null });
        n++;
      }
      return n;
    }
  },
  journal: {
    title: "\u0642\u064A\u0648\u062F \u064A\u0648\u0645\u064A\u0629",
    perm: "accounting.journal.create",
    columns: [
      { key: "ref", header: "\u0631\u0642\u0645 \u0627\u0644\u0642\u064A\u062F \u0641\u064A \u0627\u0644\u0645\u0644\u0641", required: true, note: "\u0627\u0644\u0623\u0633\u0637\u0631 \u0628\u0646\u0641\u0633 \u0627\u0644\u0631\u0642\u0645 = \u0642\u064A\u062F \u0648\u0627\u062D\u062F\u061B \u064A\u0645\u0646\u0639 \u062A\u0643\u0631\u0627\u0631 \u0627\u0644\u0627\u0633\u062A\u064A\u0631\u0627\u062F" },
      { key: "date", header: "\u0627\u0644\u062A\u0627\u0631\u064A\u062E", required: true, note: "YYYY-MM-DD" },
      { key: "description", header: "\u0627\u0644\u0628\u064A\u0627\u0646", required: true, note: "\u0628\u064A\u0627\u0646 \u0627\u0644\u0642\u064A\u062F (\u0645\u0646 \u0623\u0648\u0644 \u0633\u0637\u0631)" },
      { key: "account", header: "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628", required: true, note: "\u062D\u0633\u0627\u0628 \u0641\u0631\u0639\u064A" },
      { key: "debit", header: "\u0645\u062F\u064A\u0646", note: "" },
      { key: "credit", header: "\u062F\u0627\u0626\u0646", note: "" },
      { key: "line", header: "\u0628\u064A\u0627\u0646 \u0627\u0644\u0633\u0637\u0631", note: "" }
    ],
    async check(rows, db) {
      const L = await lookups(db);
      const groups = /* @__PURE__ */ new Map();
      for (const r of rows) {
        need(r, "ref", "date", "account");
        const v = r.values, dt = dateOf(v.date);
        if (v.date && !dt) r.errors.push("\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        const a = v.account ? L.account(v.account) : void 0;
        const bad = v.account ? L.accountProblem(v.account, a) : null;
        if (bad) r.errors.push(bad);
        const dr = v.debit ? num(v.debit) : 0, cr = v.credit ? num(v.credit) : 0;
        if (Number.isNaN(dr) || Number.isNaN(cr) || dr < 0 || cr < 0) r.errors.push("\u0645\u0628\u0644\u063A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        else if (dr > 0 === cr > 0) r.errors.push("\u0636\u0639 \u0627\u0644\u0645\u0628\u0644\u063A \u0641\u064A \u0645\u062F\u064A\u0646 \u0623\u0648 \u062F\u0627\u0626\u0646 (\u0648\u0627\u062D\u062F \u0645\u0646\u0647\u0645\u0627)");
        r.group = v.ref.trim();
        r.data = { date: dt, accountId: a?.id, debit: dr, credit: cr, description: v.line || null };
        groups.set(r.group, [...groups.get(r.group) ?? [], r]);
      }
      for (const [ref, g] of groups) {
        if (!ref) continue;
        const dr = g.reduce((t, r) => t + (r.data.debit || 0), 0), cr = g.reduce((t, r) => t + (r.data.credit || 0), 0);
        if (Math.abs(dr - cr) >= 5e-4) g[0].errors.push(`\u0627\u0644\u0642\u064A\u062F ${ref} \u063A\u064A\u0631 \u0645\u062A\u0648\u0627\u0632\u0646 (\u0645\u062F\u064A\u0646 ${dr.toFixed(3)} / \u062F\u0627\u0626\u0646 ${cr.toFixed(3)})`);
        if (g.length < 2) g[0].errors.push(`\u0627\u0644\u0642\u064A\u062F ${ref} \u064A\u062D\u062A\u0627\u062C \u0633\u0637\u0631\u064A\u0646 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644`);
        if (new Set(g.map((r) => r.data.date)).size > 1) g[0].errors.push(`\u0623\u0633\u0637\u0631 \u0627\u0644\u0642\u064A\u062F ${ref} \u0628\u062A\u0648\u0627\u0631\u064A\u062E \u0645\u062E\u062A\u0644\u0641\u0629`);
        if (!g[0].values.description?.trim()) g[0].errors.push("\u0627\u0644\u0628\u064A\u0627\u0646 \u0645\u0637\u0644\u0648\u0628 \u0641\u064A \u0623\u0648\u0644 \u0633\u0637\u0631 \u0645\u0646 \u0627\u0644\u0642\u064A\u062F");
        if (await db.journalEntry.findUnique({ where: { sourceKey: `import:journal:${ref}` } })) for (const r of g) {
          r.skip = true;
          r.warnings.push("\u0627\u0644\u0642\u064A\u062F \u0645\u0633\u062A\u0648\u0631\u062F \u0633\u0627\u0628\u0642\u0627\u064B\u061B \u0633\u064A\u064F\u062A\u062C\u0627\u0648\u0632");
        }
        const p = g[0].data.date && await db.fiscalPeriod.findFirst({ where: { startDate: { lte: (0, import_journal.dayOf)(g[0].data.date) }, endDate: { gte: (0, import_journal.dayOf)(g[0].data.date) } } });
        if (g[0].data.date && !p) g[0].errors.push("\u0644\u0627 \u062A\u0648\u062C\u062F \u0633\u0646\u0629 \u0645\u0627\u0644\u064A\u0629 \u0644\u0647\u0630\u0627 \u0627\u0644\u062A\u0627\u0631\u064A\u062E");
        else if (p && p.status === "CLOSED") g[0].errors.push(`\u0627\u0644\u0641\u062A\u0631\u0629 ${p.name} \u0645\u063A\u0644\u0642\u0629`);
      }
    },
    async save(tx, ctx, rows) {
      const cfg = await (0, import_settings.getSetting)("accounting", tx);
      const groups = /* @__PURE__ */ new Map();
      for (const r of rows) groups.set(r.group, [...groups.get(r.group) ?? [], r]);
      for (const [ref, g] of groups) {
        const first = g[0].data;
        await (0, import_journal.createEntry)(tx, ctx, { date: first.date, type: "GENERAL", description: g[0].values.description.trim(), reference: ref, lines: g.map((r) => r.data) }, { post: !cfg.requireApproval, sourceKey: `import:journal:${ref}` });
      }
      return groups.size;
    }
  },
  expenses: {
    title: "\u0645\u0635\u0631\u0648\u0641\u0627\u062A",
    perm: "expenses.manage",
    columns: [
      { key: "date", header: "\u0627\u0644\u062A\u0627\u0631\u064A\u062E", required: true, note: "YYYY-MM-DD" },
      { key: "category", header: "\u0627\u0644\u062A\u0635\u0646\u064A\u0641", required: true, note: "\u0627\u0633\u0645 \u062A\u0635\u0646\u064A\u0641 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0627\u062A" },
      { key: "amount", header: "\u0627\u0644\u0645\u0628\u0644\u063A", required: true, note: "" },
      { key: "description", header: "\u0627\u0644\u0648\u0635\u0641", required: true, note: "" },
      { key: "method", header: "\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639", note: "\u0627\u0633\u0645 \u0637\u0631\u064A\u0642\u0629 \u062F\u0641\u0639 \u0645\u0648\u062C\u0648\u062F\u0629 (\u0627\u062E\u062A\u064A\u0627\u0631\u064A)" },
      { key: "reference", header: "\u0627\u0644\u0645\u0631\u062C\u0639", note: "" }
    ],
    async check(rows, db) {
      const L = await lookups(db);
      for (const r of rows) {
        need(r, "date", "category", "amount", "description");
        const v = r.values, dt = dateOf(v.date), amount = num(v.amount), c = v.category && L.category(v.category), m = v.method ? L.method(v.method) : null;
        if (v.date && !dt) r.errors.push("\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        if (v.amount && (Number.isNaN(amount) || amount <= 0)) r.errors.push("\u0645\u0628\u0644\u063A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        if (v.category && !c) r.errors.push(`\u0627\u0644\u062A\u0635\u0646\u064A\u0641 \xAB${v.category}\xBB \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F`);
        if (v.method && !m) r.errors.push(`\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639 \xAB${v.method}\xBB \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629`);
        if (dt && c && !Number.isNaN(amount) && await db.expense.findFirst({ where: { voidedAt: null, expenseDate: (0, import_dates.dateOnly)(dt), amount: (0, import_money.r3)(amount), categoryId: c.id, description: v.description.trim() } })) {
          r.skip = true;
          r.warnings.push("\u0645\u0635\u0631\u0648\u0641 \u0645\u0637\u0627\u0628\u0642 \u0645\u0648\u062C\u0648\u062F\u061B \u0633\u064A\u064F\u062A\u062C\u0627\u0648\u0632");
        }
        r.data = { expenseDate: dt, amount: (0, import_money.r3)(amount || 0), categoryId: c ? c.id : null, paymentMethodId: m ? m.id : null, description: v.description.trim(), reference: v.reference || null };
      }
    },
    async save(tx, ctx, rows) {
      for (const r of rows) {
        const d = r.data;
        const row = await tx.expense.create({ data: { ...r.data, categoryId: d.categoryId, expenseDate: (0, import_dates.dateOnly)(d.expenseDate), branchId: ctx.branchId, createdById: ctx.userId } });
        await (0, import_link.enqueue)(tx, "expense", row.id);
      }
      return rows.length;
    }
  },
  suppliers: {
    title: "\u0627\u0644\u0645\u0648\u0631\u062F\u0648\u0646",
    perm: "suppliers.manage",
    columns: [
      { key: "name", header: "\u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0631\u062F", required: true, note: "" },
      { key: "phone", header: "\u0627\u0644\u0647\u0627\u062A\u0641", note: "" },
      { key: "email", header: "\u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A", note: "" },
      { key: "taxNumber", header: "\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0636\u0631\u064A\u0628\u064A", note: "" },
      { key: "contactPerson", header: "\u0627\u0644\u0634\u062E\u0635 \u0627\u0644\u0645\u0633\u0624\u0648\u0644", note: "" },
      { key: "address", header: "\u0627\u0644\u0639\u0646\u0648\u0627\u0646", note: "" }
    ],
    async check(rows, db) {
      const L = await lookups(db);
      const seen = /* @__PURE__ */ new Set();
      for (const r of rows) {
        need(r, "name");
        const v = r.values, key = v.name.trim().toLowerCase();
        if (v.email && !import_zod.z.string().email().safeParse(v.email.trim()).success) r.errors.push("\u0628\u0631\u064A\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        if (L.supplier(v.name) || seen.has(key)) {
          r.skip = true;
          r.warnings.push("\u0627\u0644\u0645\u0648\u0631\u062F \u0645\u0648\u062C\u0648\u062F\u061B \u0633\u064A\u064F\u062A\u062C\u0627\u0648\u0632");
        }
        seen.add(key);
        r.data = { name: v.name.trim(), phone: v.phone || null, email: v.email.trim() || null, taxNumber: v.taxNumber || null, contactPerson: v.contactPerson || null, address: v.address || null };
      }
    },
    async save(tx, _ctx, rows) {
      for (const r of rows) await tx.supplier.create({ data: r.data });
      return rows.length;
    }
  },
  assets: {
    title: "\u0627\u0644\u0623\u0635\u0648\u0644 \u0627\u0644\u062B\u0627\u0628\u062A\u0629",
    perm: "accounting.assets.manage",
    columns: [
      { key: "name", header: "\u0627\u0633\u0645 \u0627\u0644\u0623\u0635\u0644", required: true, note: "" },
      { key: "account", header: "\u0631\u0642\u0645 \u062D\u0633\u0627\u0628 \u0627\u0644\u0641\u0626\u0629", required: true, note: "\u062D\u0633\u0627\u0628 \u0623\u0635\u0648\u0644 \u0641\u0631\u0639\u064A (\u0645\u062B\u0644 \u0627\u0644\u0623\u062C\u0647\u0632\u0629 \u0627\u0644\u0637\u0628\u064A\u0629)" },
      { key: "date", header: "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0634\u0631\u0627\u0621", required: true, note: "YYYY-MM-DD" },
      { key: "cost", header: "\u0627\u0644\u062A\u0643\u0644\u0641\u0629", required: true, note: "" },
      { key: "salvage", header: "\u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u062A\u0628\u0642\u064A\u0629", note: "\u0627\u0641\u062A\u0631\u0627\u0636\u064A 0" },
      { key: "life", header: "\u0627\u0644\u0639\u0645\u0631 \u0628\u0627\u0644\u0623\u0634\u0647\u0631", required: true, note: "" },
      { key: "funding", header: "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0645\u0648\u0644", required: true, note: "\u0635\u0646\u062F\u0648\u0642 / \u0628\u0646\u0643 / \u0627\u0644\u0645\u0648\u0631\u062F\u0648\u0646 / \u0631\u0623\u0633 \u0627\u0644\u0645\u0627\u0644 (\u0644\u0623\u0635\u0648\u0644 \u0645\u0648\u062C\u0648\u062F\u0629 \u0633\u0627\u0628\u0642\u0627\u064B)" },
      { key: "location", header: "\u0627\u0644\u0645\u0648\u0642\u0639", note: "" }
    ],
    async check(rows, db) {
      const L = await lookups(db);
      for (const r of rows) {
        need(r, "name", "account", "date", "cost", "life", "funding");
        const v = r.values, dt = dateOf(v.date), cost = num(v.cost), salvage = v.salvage ? num(v.salvage) : 0, life = Number(v.life);
        const a = v.account && L.account(v.account), f = v.funding && L.account(v.funding);
        if (v.date && !dt) r.errors.push("\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        if (v.cost && (Number.isNaN(cost) || cost <= 0)) r.errors.push("\u062A\u0643\u0644\u0641\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
        if (Number.isNaN(salvage) || salvage < 0 || salvage >= cost) r.errors.push("\u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u062A\u0628\u0642\u064A\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
        if (v.life && (!Number.isInteger(life) || life < 1 || life > 600)) r.errors.push("\u0627\u0644\u0639\u0645\u0631 \u0628\u0627\u0644\u0623\u0634\u0647\u0631 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        const badA = v.account ? L.accountProblem(v.account, a || void 0, "\u062D\u0633\u0627\u0628 \u0627\u0644\u0641\u0626\u0629") : null;
        if (badA) r.errors.push(badA);
        else if (a && a.type !== "ASSET") r.errors.push("\u062D\u0633\u0627\u0628 \u0627\u0644\u0641\u0626\u0629 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0645\u0646 \u0627\u0644\u0623\u0635\u0648\u0644");
        const badF = v.funding ? L.accountProblem(v.funding, f || void 0, "\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0645\u0648\u0644") : null;
        if (badF) r.errors.push(badF);
        if (dt && a && !Number.isNaN(cost) && await db.fixedAsset.findFirst({ where: { name: v.name.trim(), purchaseDate: (0, import_journal.dayOf)(dt), cost: (0, import_money.r3)(cost) } })) {
          r.skip = true;
          r.warnings.push("\u0623\u0635\u0644 \u0645\u0637\u0627\u0628\u0642 \u0645\u0648\u062C\u0648\u062F\u061B \u0633\u064A\u064F\u062A\u062C\u0627\u0648\u0632");
        }
        r.data = { name: v.name.trim(), accountId: a ? a.id : null, purchaseDate: dt, cost, salvage, usefulLifeMonths: life, fundingAccountId: f ? f.id : null, location: v.location || null };
      }
    },
    async save(tx, ctx, rows) {
      for (const r of rows) {
        const d = r.data;
        const a = await tx.fixedAsset.create({ data: { ...r.data, purchaseDate: (0, import_journal.dayOf)(d.purchaseDate), cost: (0, import_money.r3)(d.cost), salvage: (0, import_money.r3)(d.salvage), code: await (0, import_common.docNumber)(tx, "FA", 4), createdById: ctx.userId } });
        await (0, import_link.postDoc)(tx, "asset", a.id);
      }
      return rows.length;
    }
  },
  "cheques-in": chequeType("IN"),
  "cheques-out": chequeType("OUT"),
  "cheques-in-opening": openingChequeType("IN"),
  "cheques-out-opening": openingChequeType("OUT"),
  transfers: {
    title: "\u062A\u062D\u0648\u064A\u0644\u0627\u062A \u0628\u064A\u0646 \u0627\u0644\u0635\u0646\u0627\u062F\u064A\u0642 \u0648\u0627\u0644\u0628\u0646\u0648\u0643",
    perm: "accounting.treasury.manage",
    columns: [
      { key: "date", header: "\u0627\u0644\u062A\u0627\u0631\u064A\u062E", required: true, note: "YYYY-MM-DD" },
      { key: "from", header: "\u0645\u0646 (\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u062F\u0648\u0642/\u0627\u0644\u0628\u0646\u0643)", required: true, note: "\u0643\u0645\u0627 \u0647\u0648 \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645" },
      { key: "to", header: "\u0625\u0644\u0649 (\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u062F\u0648\u0642/\u0627\u0644\u0628\u0646\u0643)", required: true, note: "" },
      { key: "amount", header: "\u0627\u0644\u0645\u0628\u0644\u063A", required: true, note: "" },
      { key: "fee", header: "\u0627\u0644\u0639\u0645\u0648\u0644\u0629", note: "\u0627\u0641\u062A\u0631\u0627\u0636\u064A 0" },
      { key: "reference", header: "\u0627\u0644\u0645\u0631\u062C\u0639", required: true, note: "\u0631\u0642\u0645 \u0627\u0644\u062D\u0648\u0627\u0644\u0629\u061B \u064A\u0645\u0646\u0639 \u0627\u0644\u062A\u0643\u0631\u0627\u0631" },
      { key: "notes", header: "\u0645\u0644\u0627\u062D\u0638\u0627\u062A", note: "" }
    ],
    async check(rows, db) {
      const L = await lookups(db);
      for (const r of rows) {
        need(r, "date", "from", "to", "amount", "reference");
        const v = r.values, dt = dateOf(v.date), amount = num(v.amount), fee = v.fee ? num(v.fee) : 0, f = v.from && L.treasury(v.from), t = v.to && L.treasury(v.to);
        if (v.date && !dt) r.errors.push("\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        if (v.from && !f) r.errors.push(`\xAB${v.from}\xBB \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F`);
        if (v.to && !t) r.errors.push(`\xAB${v.to}\xBB \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F`);
        if (f && t && f.id === t.id) r.errors.push("\u0627\u0644\u0645\u0635\u062F\u0631 \u0648\u0627\u0644\u0648\u062C\u0647\u0629 \u0645\u062A\u0637\u0627\u0628\u0642\u0627\u0646");
        if (Number.isNaN(amount) || amount <= 0 || Number.isNaN(fee) || fee < 0) r.errors.push("\u0645\u0628\u0644\u063A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        if (v.reference && await db.treasuryTransfer.findFirst({ where: { reference: v.reference.trim(), status: "ACTIVE" } })) {
          r.skip = true;
          r.warnings.push("\u062A\u062D\u0648\u064A\u0644 \u0628\u0646\u0641\u0633 \u0627\u0644\u0645\u0631\u062C\u0639 \u0645\u0648\u062C\u0648\u062F\u061B \u0633\u064A\u064F\u062A\u062C\u0627\u0648\u0632");
        }
        r.data = { date: dt, fromId: f ? f.id : null, toId: t ? t.id : null, amount, fee, reference: v.reference.trim(), notes: v.notes || null };
      }
    },
    async save(tx, ctx, rows) {
      for (const r of rows) await (0, import_treasury.createTransfer)(tx, ctx, r.data);
      return rows.length;
    }
  }
};
function chequeType(dir) {
  return {
    title: dir === "IN" ? "\u0634\u064A\u0643\u0627\u062A \u0648\u0627\u0631\u062F\u0629 (\u0633\u0646\u062F\u0627\u062A \u0642\u0628\u0636 \u0628\u0634\u064A\u0643)" : "\u0634\u064A\u0643\u0627\u062A \u0635\u0627\u062F\u0631\u0629 (\u0633\u0646\u062F\u0627\u062A \u0635\u0631\u0641 \u0628\u0634\u064A\u0643)",
    perm: "accounting.vouchers.create",
    columns: [
      { key: "number", header: "\u0631\u0642\u0645 \u0627\u0644\u0634\u064A\u0643", required: true, note: "" },
      { key: "bank", header: "\u0627\u0644\u0628\u0646\u0643", required: true, note: dir === "IN" ? "\u0628\u0646\u0643 \u0627\u0644\u0634\u064A\u0643" : "\u0627\u0633\u0645 \u0628\u0646\u0643 \u0627\u0644\u062F\u0641\u0639" },
      ...dir === "OUT" ? [{ key: "treasury", header: "\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A \u0627\u0644\u0645\u0633\u062D\u0648\u0628 \u0639\u0644\u064A\u0647", required: true, note: "\u0627\u0633\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645" }] : [],
      { key: "amount", header: "\u0627\u0644\u0645\u0628\u0644\u063A", required: true, note: "" },
      { key: "date", header: "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645/\u0627\u0644\u0625\u0635\u062F\u0627\u0631", required: true, note: "YYYY-MM-DD" },
      { key: "due", header: "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0627\u0633\u062A\u062D\u0642\u0627\u0642", required: true, note: "YYYY-MM-DD" },
      { key: "party", header: dir === "IN" ? "\u0627\u0644\u0633\u0627\u062D\u0628 / \u0627\u0644\u062F\u0627\u0641\u0639" : "\u0627\u0644\u0645\u0633\u062A\u0641\u064A\u062F", required: true, note: "" },
      { key: "account", header: "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0642\u0627\u0628\u0644", required: true, note: dir === "IN" ? "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u0623\u0648 \u0627\u0633\u0645\u0647\u060C \u062D\u0633\u0627\u0628 \u0641\u0631\u0639\u064A (\u0645\u062B\u0644 \u0630\u0645\u0645 \u0627\u0644\u0645\u0631\u0636\u0649 \u0623\u0648 \u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0623\u062E\u0631\u0649)" : "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u0623\u0648 \u0627\u0633\u0645\u0647\u060C \u062D\u0633\u0627\u0628 \u0641\u0631\u0639\u064A (\u0645\u062B\u0644 \u0627\u0644\u0645\u0648\u0631\u062F\u0648\u0646 \u0623\u0648 \u0645\u0635\u0631\u0648\u0641)" },
      { key: "purpose", header: "\u0627\u0644\u0628\u064A\u0627\u0646", required: true, note: "" }
    ],
    async check(rows, db) {
      const L = await lookups(db);
      const seen = /* @__PURE__ */ new Set();
      for (const r of rows) {
        need(r, ...this.columns.filter((c) => c.required).map((c) => c.key));
        const v = r.values, dt = dateOf(v.date), due = dateOf(v.due), amount = num(v.amount), a = v.account && L.account(v.account);
        const t = dir === "OUT" && v.treasury ? L.treasury(v.treasury) : void 0;
        if (v.date && !dt || v.due && !due) r.errors.push("\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        if (Number.isNaN(amount) || amount <= 0) r.errors.push("\u0645\u0628\u0644\u063A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        const badA = v.account ? L.accountProblem(v.account, a || void 0, "\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0642\u0627\u0628\u0644") : null;
        if (badA) r.errors.push(badA);
        if (dir === "OUT" && v.treasury && (!t || t.kind !== "BANK")) r.errors.push(`\xAB${v.treasury}\xBB \u0644\u064A\u0633 \u062D\u0633\u0627\u0628\u0627\u064B \u0628\u0646\u0643\u064A\u0627\u064B`);
        const key = `${v.number.trim()}|${v.bank.trim()}`;
        if (seen.has(key)) r.errors.push("\u0634\u064A\u0643 \u0645\u0643\u0631\u0631 \u0641\u064A \u0627\u0644\u0645\u0644\u0641");
        seen.add(key);
        if (v.number && await db.cheque.findFirst({ where: { direction: dir, number: v.number.trim(), bankName: v.bank.trim(), status: { not: "CANCELLED" } } })) {
          r.skip = true;
          r.warnings.push("\u0627\u0644\u0634\u064A\u0643 \u0645\u0648\u062C\u0648\u062F\u061B \u0633\u064A\u064F\u062A\u062C\u0627\u0648\u0632");
        }
        r.data = {
          kind: dir === "IN" ? "RECEIPT" : "PAYMENT",
          method: "CHEQUE",
          date: dt,
          treasuryId: t?.id ?? null,
          amount,
          counterAccountId: a ? a.id : null,
          partyName: v.party.trim(),
          purpose: v.purpose.trim(),
          reference: null,
          notes: "\u0645\u0633\u062A\u0648\u0631\u062F \u0645\u0646 Excel",
          cheques: [{ number: v.number.trim(), bankName: v.bank.trim(), drawer: dir === "IN" ? v.party.trim() : null, dueDate: due, issueDate: dt, amount }]
        };
      }
    },
    async save(tx, ctx, rows) {
      for (const r of rows) await (0, import_treasury.issueVoucher)(tx, ctx, r.data);
      return rows.length;
    }
  };
}
function openingChequeType(dir) {
  const base = chequeType(dir);
  return {
    title: dir === "IN" ? "\u0634\u064A\u0643\u0627\u062A \u0648\u0627\u0631\u062F\u0629 \u0642\u0627\u0626\u0645\u0629 \u0645\u0646 \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0633\u0627\u0628\u0642 (\u0628\u062F\u0648\u0646 \u0642\u064A\u062F)" : "\u0634\u064A\u0643\u0627\u062A \u0635\u0627\u062F\u0631\u0629 \u0642\u0627\u0626\u0645\u0629 \u0645\u0646 \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0633\u0627\u0628\u0642 (\u0628\u062F\u0648\u0646 \u0642\u064A\u062F)",
    perm: "accounting.cheques.manage",
    columns: [
      ...base.columns.map((c) => c.key === "account" ? { ...c, note: dir === "IN" ? "\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0630\u064A \u0641\u064A\u0647 \u0631\u0635\u064A\u062F \u0627\u0644\u0634\u064A\u0643 \u0627\u0644\u0622\u0646 (\u0631\u0642\u0645\u0647 \u0623\u0648 \u0627\u0633\u0645\u0647)\u060C \u0645\u062B\u0644 \u0634\u064A\u0643\u0627\u062A \u0628\u0631\u0633\u0645 \u0627\u0644\u062A\u062D\u0635\u064A\u0644" : "\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0630\u064A \u0641\u064A\u0647 \u0631\u0635\u064A\u062F \u0627\u0644\u0634\u064A\u0643 \u0627\u0644\u0622\u0646 (\u0631\u0642\u0645\u0647 \u0623\u0648 \u0627\u0633\u0645\u0647)\u060C \u0645\u062B\u0644 \u0634\u064A\u0643\u0627\u062A \u0645\u0624\u062C\u0644\u0629 \u0627\u0644\u062F\u0641\u0639 / \u0627\u0644\u0628\u0646\u0643" } : c),
      { key: "cancel", header: "\u0627\u0644\u062D\u0633\u0627\u0628 \u0639\u0646\u062F \u0627\u0644\u0625\u0644\u063A\u0627\u0621", note: "\u0627\u062E\u062A\u064A\u0627\u0631\u064A: \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0630\u064A \u064A\u0639\u0648\u062F \u0625\u0644\u064A\u0647 \u0627\u0644\u0645\u0628\u0644\u063A \u0625\u0630\u0627 \u0623\u064F\u0644\u063A\u064A \u0627\u0644\u0634\u064A\u0643 (\u0645\u062B\u0644 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0648\u0631\u062F). \u0627\u0644\u0627\u0641\u062A\u0631\u0627\u0636\u064A: \u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629" }
    ],
    async check(rows, db) {
      const L = await lookups(db);
      const seen = /* @__PURE__ */ new Set();
      for (const r of rows) {
        need(r, ...this.columns.filter((c) => c.required).map((c) => c.key));
        const v = r.values, dt = dateOf(v.date), due = dateOf(v.due), amount = num(v.amount);
        const hold = v.account ? L.account(v.account) : void 0, cancel = v.cancel ? L.account(v.cancel) : void 0;
        const t = dir === "OUT" && v.treasury ? L.treasury(v.treasury) : void 0;
        if (v.date && !dt || v.due && !due) r.errors.push("\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        if (Number.isNaN(amount) || amount <= 0) r.errors.push("\u0645\u0628\u0644\u063A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
        const badH = v.account ? L.accountProblem(v.account, hold, "\u062D\u0633\u0627\u0628 \u0631\u0635\u064A\u062F \u0627\u0644\u0634\u064A\u0643") : null;
        if (badH) r.errors.push(badH);
        else if (hold && hold.type !== (dir === "IN" ? "ASSET" : "LIABILITY")) r.errors.push(`\u062D\u0633\u0627\u0628 \u0631\u0635\u064A\u062F \u0627\u0644\u0634\u064A\u0643 ${hold.code} \xAB${hold.name}\xBB \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0645\u0646 ${dir === "IN" ? "\u0627\u0644\u0623\u0635\u0648\u0644" : "\u0627\u0644\u062E\u0635\u0648\u0645"}`);
        const badC = v.cancel ? L.accountProblem(v.cancel, cancel, "\u0627\u0644\u062D\u0633\u0627\u0628 \u0639\u0646\u062F \u0627\u0644\u0625\u0644\u063A\u0627\u0621") : null;
        if (badC) r.errors.push(badC);
        if (dir === "OUT" && v.treasury && (!t || t.kind !== "BANK")) r.errors.push(`\xAB${v.treasury}\xBB \u0644\u064A\u0633 \u062D\u0633\u0627\u0628\u0627\u064B \u0628\u0646\u0643\u064A\u0627\u064B`);
        const key = `${v.number.trim()}|${v.bank.trim()}`;
        if (seen.has(key)) r.errors.push("\u0634\u064A\u0643 \u0645\u0643\u0631\u0631 \u0641\u064A \u0627\u0644\u0645\u0644\u0641");
        seen.add(key);
        if (v.number && await db.cheque.findFirst({ where: { direction: dir, number: v.number.trim(), bankName: v.bank.trim() } })) {
          r.skip = true;
          r.warnings.push("\u0627\u0644\u0634\u064A\u0643 \u0645\u0648\u062C\u0648\u062F\u061B \u0633\u064A\u064F\u062A\u062C\u0627\u0648\u0632");
        }
        r.data = { number: v.number.trim(), bankName: v.bank.trim(), party: v.party.trim(), purpose: v.purpose.trim(), amount, issueDate: dt, dueDate: due, treasuryId: t?.id ?? null, holdAccountId: hold?.id ?? null, cancelAccountId: cancel?.id ?? null };
      }
    },
    async save(tx, ctx, rows) {
      const m = await (0, import_link2.loadMapping)(tx);
      for (const r of rows) {
        const d = r.data;
        const status = dir === "IN" ? "RECEIVED" : "ISSUED";
        const ch = await tx.cheque.create({
          data: {
            ref: await (0, import_common.docNumber)(tx, "CHQ"),
            direction: dir,
            number: d.number,
            bankName: d.bankName,
            drawer: d.party,
            counterparty: d.party,
            issueDate: (0, import_journal.dayOf)(d.issueDate),
            dueDate: (0, import_journal.dayOf)(d.dueDate),
            amount: (0, import_money.r3)(d.amount),
            reason: d.purpose,
            treasuryId: d.treasuryId,
            holdAccountId: d.holdAccountId,
            counterAccountId: d.cancelAccountId ?? m.role("OPENING_BALANCES"),
            status,
            notes: "\u0634\u064A\u0643 \u0642\u0627\u0626\u0645 \u0645\u0646 \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0633\u0627\u0628\u0642 \u2014 \u0645\u0633\u062A\u0648\u0631\u062F \u0628\u062F\u0648\u0646 \u0642\u064A\u062F (\u0631\u0635\u064A\u062F\u0647 \u0636\u0645\u0646 \u0627\u0644\u0623\u0631\u0635\u062F\u0629 \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629)",
            createdById: ctx.userId
          }
        });
        await tx.chequeEvent.create({ data: { chequeId: ch.id, toStatus: status, date: (0, import_journal.dayOf)(d.issueDate), note: "\u0631\u0635\u064A\u062F \u0642\u0627\u0626\u0645 \u0645\u0646 \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0633\u0627\u0628\u0642 (\u0628\u062F\u0648\u0646 \u0642\u064A\u062F)", userId: ctx.userId } });
      }
      return rows.length;
    }
  };
}
function typeOf(key, ctx) {
  const t = T[key];
  if (!t) throw (0, import_errors.badRequest)("\u0646\u0648\u0639 \u0627\u0633\u062A\u064A\u0631\u0627\u062F \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
  if (!(0, import_context.can)(ctx, t.perm)) throw (0, import_errors.forbidden)();
  return t;
}
importsRouter.get("/imports", (0, import_auth.requirePerm)("accounting.import"), (0, import_http.ah)(async (req, res) => {
  res.json(Object.entries(T).map(([key, t]) => ({ key, title: t.title, columns: t.columns, allowed: (0, import_context.can)(req.ctx, t.perm) })));
}));
importsRouter.get("/imports/:type/template", (0, import_auth.requirePerm)("accounting.import"), (0, import_http.ah)(async (req, res) => {
  const t = typeOf(req.params.type, req.ctx);
  const wb = new import_exceljs.default.Workbook();
  (0, import_xlsx.addSheet)(wb, "\u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A", t.columns.map((c) => ({ header: c.header, key: c.key, width: Math.max(16, c.header.length + 6) })), []);
  (0, import_xlsx.addSheet)(wb, "\u0634\u0631\u062D \u0627\u0644\u0623\u0639\u0645\u062F\u0629", [{ header: "\u0627\u0644\u0639\u0645\u0648\u062F", key: "h", width: 30 }, { header: "\u0625\u0644\u0632\u0627\u0645\u064A", key: "r", width: 10 }, { header: "\u0645\u0644\u0627\u062D\u0638\u0627\u062A", key: "n", width: 70 }], t.columns.map((c) => ({ h: c.header, r: c.required ? "\u0646\u0639\u0645" : "", n: c.note })));
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="import-${req.params.type}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));
async function readRows(t, file) {
  if (!file || !/\.(xlsx|csv)$/i.test(file.originalname)) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0645\u0644\u0641 Excel (.xlsx) \u0623\u0648 CSV");
  const { sheets } = await (0, import_xlsx.readTable)(file.buffer, file.originalname);
  const rows = sheets[0]?.rows ?? [];
  const hi = rows.findIndex((r) => t.columns.filter((c) => c.required).every((c) => r.some((x) => String(x ?? "").trim() === c.header)));
  if (hi < 0) throw (0, import_errors.badRequest)(`\u0644\u0645 \u064A\u064F\u0639\u062B\u0631 \u0639\u0644\u0649 \u0635\u0641 \u0627\u0644\u0639\u0646\u0627\u0648\u064A\u0646\u061B \u0627\u0633\u062A\u062E\u062F\u0645 \u0642\u0627\u0644\u0628 \xAB${t.title}\xBB`);
  const head = rows[hi].map((x) => String(x ?? "").trim());
  const out = [];
  rows.slice(hi + 1).forEach((r, i) => {
    if (!r.some((x) => x != null && String(x).trim() !== "")) return;
    const values = {};
    for (const c of t.columns) {
      const j = head.indexOf(c.header);
      const v = j >= 0 ? r[j] : "";
      values[c.key] = v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
    }
    out.push({ line: hi + 2 + i, values, errors: [], warnings: [] });
  });
  if (!out.length) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0644\u0641 \u0644\u0627 \u064A\u062D\u062A\u0648\u064A \u0639\u0644\u0649 \u0628\u064A\u0627\u0646\u0627\u062A");
  if (out.length > 5e3) throw (0, import_errors.badRequest)("\u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0642\u0635\u0649 5000 \u0633\u0637\u0631 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0627\u0644\u0648\u0627\u062D\u062F");
  return out;
}
const summary = (rows) => ({ total: rows.length, errors: rows.filter((r) => r.errors.length).length, skipped: rows.filter((r) => r.skip && !r.errors.length).length, ready: rows.filter((r) => !r.skip && !r.errors.length).length });
importsRouter.post("/imports/:type/preview", (0, import_auth.requirePerm)("accounting.import"), upload.single("file"), (0, import_http.ah)(async (req, res) => {
  const t = typeOf(req.params.type, req.ctx);
  const rows = await readRows(t, req.file);
  await t.check(rows, import_prisma.prisma);
  res.json({ rows: rows.map(({ data: _d, ...r }) => r), summary: summary(rows) });
}));
importsRouter.post("/imports/:type/commit", (0, import_auth.requirePerm)("accounting.import"), upload.single("file"), (0, import_http.ah)(async (req, res) => {
  const t = typeOf(req.params.type, req.ctx);
  const rows = await readRows(t, req.file);
  const r = await import_prisma.prisma.$transaction(async (tx) => {
    await t.check(rows, tx);
    const s = summary(rows);
    if (s.errors) throw (0, import_errors.badRequest)(`\u0641\u064A \u0627\u0644\u0645\u0644\u0641 ${s.errors} \u0633\u0637\u0631 \u0641\u064A\u0647 \u0623\u062E\u0637\u0627\u0621\u061B \u0635\u062D\u0651\u062D\u0647\u0627 \u062B\u0645 \u0623\u0639\u062F \u0627\u0644\u0645\u0639\u0627\u064A\u0646\u0629`);
    const todo = rows.filter((x) => !x.skip);
    const n = todo.length ? await t.save(tx, req.ctx, todo) : 0;
    await (0, import_audit.audit)(tx, req.ctx, { action: "accounting.import", entityType: "report", entityId: req.params.type, summary: `\u0627\u0633\u062A\u064A\u0631\u0627\u062F ${t.title} \u0645\u0646 \xAB${req.file.originalname}\xBB: ${n} \u0645\u064F\u0636\u0627\u0641\u060C ${s.skipped} \u0645\u062A\u062C\u0627\u0648\u0632` });
    return { imported: n, ...s };
  }, { timeout: 12e4 });
  res.json(r);
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  importsRouter
});
