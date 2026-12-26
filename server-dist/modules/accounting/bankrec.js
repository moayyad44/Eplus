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
var bankrec_exports = {};
__export(bankrec_exports, {
  bankRecRouter: () => bankRecRouter
});
module.exports = __toCommonJS(bankrec_exports);
var import_express = require("express");
var import_multer = __toESM(require("multer"));
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_journal = require("./journal");
var import_common = require("./common");
var import_xlsx = require("./xlsx");
const bankRecRouter = (0, import_express.Router)();
const day = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const upload = (0, import_multer.default)({ storage: import_multer.default.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const perm = (0, import_auth.requirePerm)("accounting.reconcile");
async function bankOf(db, treasuryId) {
  const t = await db.treasury.findUnique({ where: { id: treasuryId } });
  if (!t || t.kind !== "BANK") throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u062D\u0633\u0627\u0628\u0627\u064B \u0628\u0646\u0643\u064A\u0627\u064B");
  return t;
}
async function openLines(db, accountId, to) {
  const lines = await db.journalLine.findMany({
    where: { accountId, reconciledAt: null, entry: { status: "POSTED", date: { lte: to } } },
    include: { entry: { select: { number: true, date: true, description: true, reference: true } } },
    orderBy: { entry: { date: "asc" } }
  });
  return lines.map((l) => ({ id: l.id, date: (0, import_dates.dateOnlyStr)(l.entry.date), number: l.entry.number, description: l.description || l.entry.description, reference: l.entry.reference, amount: (0, import_money.D)(l.debit).sub(l.credit).toNumber() }));
}
async function bookBalance(db, accountId, to) {
  const [r] = await db.$queryRaw`SELECT SUM(l.debit - l.credit) v FROM acc_journal_lines l JOIN acc_journal_entries e ON e.id = l."entryId" WHERE e.status = 'POSTED' AND e.date <= ${to} AND l."accountId" = ${accountId}`;
  return (0, import_money.D)(r?.v).toNumber();
}
const r3n = (v) => Number(v.toFixed(3));
function compute(book, open, cleared, adjustments, statement) {
  const outstanding = open.filter((l) => !cleared.has(l.id));
  const outIn = outstanding.filter((l) => l.amount > 0).reduce((t, l) => t + l.amount, 0);
  const outOut = outstanding.filter((l) => l.amount < 0).reduce((t, l) => t - l.amount, 0);
  const adj = adjustments.reduce((t, a) => t + a.amount, 0);
  const expected = book + adj - outIn + outOut;
  return { book: r3n(book), adjustments: r3n(adj), depositsInTransit: r3n(outIn), outstandingPayments: r3n(outOut), expectedStatement: r3n(expected), statement: r3n(statement), difference: r3n(statement - expected) };
}
bankRecRouter.get("/bank-recs", perm, (0, import_http.ah)(async (_req, res) => {
  const rows = await import_prisma.prisma.bankReconciliation.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
  const ts = await import_prisma.prisma.treasury.findMany({ where: { id: { in: rows.map((r) => r.treasuryId) } }, select: { id: true, name: true } });
  res.json(rows.map((r) => ({ ...r, lines: void 0, summary: r.lines.summary, statementDate: (0, import_dates.dateOnlyStr)(r.statementDate), treasury: ts.find((t) => t.id === r.treasuryId)?.name })));
}));
bankRecRouter.get("/bank-recs/book", perm, (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ treasuryId: import_zod.z.string().uuid(), date: day }), req.query);
  const t = await bankOf(import_prisma.prisma, q.treasuryId);
  const to = (0, import_journal.dayOf)(q.date);
  const last = await import_prisma.prisma.bankReconciliation.findFirst({ where: { treasuryId: t.id, status: "APPROVED" }, orderBy: { statementDate: "desc" } });
  res.json({ treasury: { id: t.id, name: t.name, bankName: t.bankName }, book: await bookBalance(import_prisma.prisma, t.accountId, to), lines: await openLines(import_prisma.prisma, t.accountId, to), lastApproved: last && { number: last.number, statementDate: (0, import_dates.dateOnlyStr)(last.statementDate), statementBalance: (0, import_money.D)(last.statementBalance).toNumber() } });
}));
bankRecRouter.post("/bank-recs/match", perm, upload.single("file"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ treasuryId: import_zod.z.string().uuid(), date: day }), req.body);
  if (!req.file || !/\.(xlsx|csv)$/i.test(req.file.originalname)) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0645\u0644\u0641 Excel (.xlsx) \u0623\u0648 CSV");
  const t = await bankOf(import_prisma.prisma, q.treasuryId);
  const open = await openLines(import_prisma.prisma, t.accountId, (0, import_journal.dayOf)(q.date));
  const rows = (await (0, import_xlsx.readTable)(req.file.buffer, req.file.originalname)).sheets[0]?.rows ?? [];
  const hi = rows.findIndex((r) => r.some((c) => /مبلغ|مدين|دائن|سحب|إيداع|ايداع|amount|debit|credit|withdraw|deposit/i.test(String(c ?? ""))));
  if (hi < 0) throw (0, import_errors.badRequest)("\u0644\u0645 \u064A\u064F\u0639\u062B\u0631 \u0639\u0644\u0649 \u0623\u0639\u0645\u062F\u0629 \u0627\u0644\u0645\u0628\u0627\u0644\u063A (\u0627\u0644\u0645\u0628\u0644\u063A\u060C \u0623\u0648 \u0645\u062F\u064A\u0646/\u062F\u0627\u0626\u0646\u060C \u0623\u0648 \u0633\u062D\u0628/\u0625\u064A\u062F\u0627\u0639)");
  const h = rows[hi].map((c) => String(c ?? "").trim());
  const col = (re) => h.findIndex((x) => re.test(x));
  const ci = { date: col(/تاريخ|date/i), desc: col(/بيان|وصف|تفاصيل|desc|details|narr/i), ref: col(/مرجع|رقم|ref|cheque/i), amount: col(/^(المبلغ|مبلغ|amount)$/i), out: col(/مدين|سحب|debit|withdraw/i), inn: col(/دائن|إيداع|ايداع|credit|deposit/i) };
  const used = /* @__PURE__ */ new Set();
  const out = rows.slice(hi + 1).filter((r) => r.some((c) => c != null && c !== "")).map((r, i) => {
    let amount = NaN;
    if (ci.amount >= 0) amount = (0, import_xlsx.toAmount)(r[ci.amount]);
    else {
      const a = ci.inn >= 0 ? (0, import_xlsx.toAmount)(r[ci.inn]) : NaN, b = ci.out >= 0 ? (0, import_xlsx.toAmount)(r[ci.out]) : NaN;
      amount = (Number.isNaN(a) ? 0 : a) - (Number.isNaN(b) ? 0 : b);
    }
    const date = ci.date >= 0 ? String(r[ci.date] ?? "").slice(0, 10) : "";
    const ref = ci.ref >= 0 ? String(r[ci.ref] ?? "").trim() : "";
    const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? (/* @__PURE__ */ new Date(`${date}T00:00:00Z`)).getTime() : NaN;
    const near = (l) => Number.isNaN(d) || Math.abs((/* @__PURE__ */ new Date(`${l.date}T00:00:00Z`)).getTime() - d) <= 7 * 864e5;
    let m = ref ? open.find((l) => !used.has(l.id) && l.reference && l.reference.trim() === ref && Math.abs(l.amount - amount) < 5e-4) : void 0;
    if (!m && !Number.isNaN(amount)) m = open.find((l) => !used.has(l.id) && Math.abs(l.amount - amount) < 5e-4 && near(l));
    if (m) used.add(m.id);
    return { line: hi + 2 + i, date, description: ci.desc >= 0 ? String(r[ci.desc] ?? "") : "", reference: ref || null, amount: Number.isNaN(amount) ? null : r3n(amount), lineId: m?.id ?? null, status: m ? "MATCHED" : "NOT_IN_BOOKS" };
  });
  res.json({ rows: out, bookOnly: open.filter((l) => !used.has(l.id)), totals: { lines: out.length, matched: out.filter((x) => x.lineId).length, notInBooks: out.filter((x) => !x.lineId).length } });
}));
const recBody = import_zod.z.object({
  treasuryId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A"),
  statementDate: day,
  statementBalance: import_zod.z.coerce.number(),
  clearedLineIds: import_zod.z.array(import_zod.z.string().uuid()).max(2e4),
  adjustments: import_zod.z.array(import_zod.z.object({ date: day, description: import_zod.z.string().trim().min(2).max(200), amount: import_zod.z.coerce.number().refine((v) => v !== 0, "\u0627\u0644\u0645\u0628\u0644\u063A \u0644\u0627 \u064A\u0643\u0648\u0646 \u0635\u0641\u0631\u0627\u064B"), accountId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0642\u0627\u0628\u0644") })).max(200).default([]),
  notes: (0, import_http.nullableStr)(500)
});
async function build(db, b) {
  const t = await bankOf(db, b.treasuryId);
  const to = (0, import_journal.dayOf)(b.statementDate);
  const open = await openLines(db, t.accountId, to);
  const ids = new Set(open.map((l) => l.id));
  const bad = b.clearedLineIds.filter((id) => !ids.has(id));
  if (bad.length) throw (0, import_errors.badRequest)("\u0628\u0639\u0636 \u0627\u0644\u062D\u0631\u0643\u0627\u062A \u0627\u0644\u0645\u062E\u062A\u0627\u0631\u0629 \u0645\u0637\u0627\u0628\u0642\u0629 \u0645\u0633\u0628\u0642\u0627\u064B \u0623\u0648 \u0644\u064A\u0633\u062A \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u062D\u0633\u0627\u0628 \u0623\u0648 \u0628\u0639\u062F \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0643\u0634\u0641");
  for (const a of b.adjustments) if (a.date > b.statementDate) throw (0, import_errors.badRequest)("\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u0628\u0639\u062F \u062A\u0627\u0631\u064A\u062E \u0643\u0634\u0641 \u0627\u0644\u0628\u0646\u0643");
  const summary = compute(await bookBalance(db, t.accountId, to), open, new Set(b.clearedLineIds), b.adjustments, b.statementBalance);
  return { t, summary, open };
}
bankRecRouter.post("/bank-recs", perm, (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(recBody, req.body);
  const r = await import_prisma.prisma.$transaction(async (tx) => {
    const { summary } = await build(tx, b);
    const rec = await tx.bankReconciliation.create({ data: {
      number: await (0, import_common.docNumber)(tx, "BR"),
      treasuryId: b.treasuryId,
      statementDate: (0, import_journal.dayOf)(b.statementDate),
      statementBalance: b.statementBalance,
      bookBalance: summary.book,
      lines: { cleared: b.clearedLineIds, adjustments: b.adjustments, summary },
      notes: b.notes,
      createdById: req.ctx.userId
    } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "bank_rec.create", entityType: "bank_reconciliation", entityId: rec.id, summary: `${rec.number}: \u0641\u0631\u0642 ${summary.difference}` });
    return rec;
  });
  res.status(201).json(await view(r.id));
}));
async function view(id) {
  const r = await import_prisma.prisma.bankReconciliation.findUnique({ where: { id } });
  if (!r) throw (0, import_errors.notFound)("\u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  const data = r.lines;
  const lines = await import_prisma.prisma.journalLine.findMany({ where: { id: { in: data.cleared } }, include: { entry: { select: { number: true, date: true, description: true, reference: true } } } });
  const t = await import_prisma.prisma.treasury.findUnique({ where: { id: r.treasuryId }, select: { name: true, bankName: true } });
  return {
    ...r,
    statementDate: (0, import_dates.dateOnlyStr)(r.statementDate),
    treasury: t,
    summary: data.summary,
    adjustments: data.adjustments,
    entries: data.entries ?? [],
    cleared: lines.map((l) => ({ id: l.id, date: (0, import_dates.dateOnlyStr)(l.entry.date), number: l.entry.number, description: l.description || l.entry.description, reference: l.entry.reference, amount: (0, import_money.D)(l.debit).sub(l.credit).toNumber() })),
    lines: void 0
  };
}
bankRecRouter.get("/bank-recs/:id", perm, (0, import_http.ah)(async (req, res) => res.json(await view(req.params.id))));
bankRecRouter.post("/bank-recs/:id/approve", perm, (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction(async (tx) => {
    const r = await tx.bankReconciliation.findUnique({ where: { id: req.params.id } });
    if (!r || r.status !== "PENDING") throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0623\u0648 \u0644\u064A\u0633\u062A \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F");
    const data = r.lines;
    const { t, summary } = await build(tx, { treasuryId: r.treasuryId, statementDate: (0, import_dates.dateOnlyStr)(r.statementDate), statementBalance: (0, import_money.D)(r.statementBalance).toNumber(), clearedLineIds: data.cleared, adjustments: data.adjustments, notes: null });
    if (Math.abs(summary.difference) >= 5e-4) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F: \u0627\u0644\u0641\u0631\u0642 ${summary.difference.toFixed(3)} \u0644\u0627 \u064A\u0633\u0627\u0648\u064A \u0635\u0641\u0631\u0627\u064B`);
    const entries = [];
    for (const [i, a] of data.adjustments.entries()) {
      const amt = Math.abs(a.amount);
      const e = await (0, import_journal.createEntry)(tx, req.ctx, {
        date: a.date,
        type: "BANK_RECONCILIATION",
        description: `\u062A\u0633\u0648\u064A\u0629 \u0628\u0646\u0643\u064A\u0629 ${r.number}: ${a.description}`,
        reference: r.number,
        lines: a.amount > 0 ? [{ accountId: t.accountId, debit: amt, credit: 0 }, { accountId: a.accountId, debit: 0, credit: amt }] : [{ accountId: a.accountId, debit: amt, credit: 0 }, { accountId: t.accountId, debit: 0, credit: amt }]
      }, { post: true, sourceType: "bank-rec", sourceId: r.id, sourceKey: `bank-rec:${r.id}:${i}` });
      entries.push(e.id);
    }
    const adjLines = entries.length ? (await tx.journalLine.findMany({ where: { entryId: { in: entries }, accountId: t.accountId } })).map((l) => l.id) : [];
    const now = /* @__PURE__ */ new Date();
    await tx.journalLine.updateMany({ where: { id: { in: [...data.cleared, ...adjLines] } }, data: { reconciledAt: now, reconId: r.id } });
    await tx.bankReconciliation.update({ where: { id: r.id }, data: { status: "APPROVED", approvedById: req.ctx.userId, approvedAt: now, bookBalance: summary.book, lines: { ...data, summary: { ...summary, difference: 0 }, entries } } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "bank_rec.approve", entityType: "bank_reconciliation", entityId: r.id, summary: `\u0627\u0639\u062A\u0645\u0627\u062F ${r.number}: ${data.cleared.length} \u062D\u0631\u0643\u0629\u060C ${entries.length} \u0642\u064A\u062F \u062A\u0633\u0648\u064A\u0629` });
  });
  res.json(await view(req.params.id));
}));
bankRecRouter.post("/bank-recs/:id/cancel", perm, (0, import_http.ah)(async (req, res) => {
  const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: (0, import_http.nullableStr)(300) }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const r = await tx.bankReconciliation.findUnique({ where: { id: req.params.id } });
    if (!r || r.status === "REJECTED") throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0623\u0648 \u0645\u0644\u063A\u0627\u0629");
    if (r.status === "APPROVED") {
      const later = await tx.bankReconciliation.findFirst({ where: { treasuryId: r.treasuryId, status: "APPROVED", statementDate: { gt: r.statementDate } } });
      if (later) throw (0, import_errors.badRequest)(`\u0623\u0644\u063A\u0650 \u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u0627\u0644\u0623\u062D\u062F\u062B ${later.number} \u0623\u0648\u0644\u0627\u064B`);
      await tx.journalLine.updateMany({ where: { reconId: r.id }, data: { reconciledAt: null, reconId: null } });
      for (const id of r.lines.entries ?? []) await (0, import_journal.deleteEntry)(tx, req.ctx, id, { fromSource: true });
    }
    await tx.bankReconciliation.update({ where: { id: r.id }, data: { status: "REJECTED", notes: [r.notes, reason && `\u0625\u0644\u063A\u0627\u0621: ${reason}`].filter(Boolean).join(" \u2014 ") || null } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "bank_rec.cancel", entityType: "bank_reconciliation", entityId: r.id, summary: `\u0625\u0644\u063A\u0627\u0621 ${r.number}${reason ? `: ${reason}` : ""}` });
  });
  res.json(await view(req.params.id));
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  bankRecRouter
});
