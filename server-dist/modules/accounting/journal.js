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
var journal_exports = {};
__export(journal_exports, {
  approveEntry: () => approveEntry,
  checkLines: () => checkLines,
  createEntry: () => createEntry,
  dayOf: () => dayOf,
  dayStr: () => dayStr,
  deleteEntry: () => deleteEntry,
  ensureOpenPeriod: () => ensureOpenPeriod,
  updateEntry: () => updateEntry
});
module.exports = __toCommonJS(journal_exports);
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_counters = require("../../lib/counters");
var import_money = require("../../lib/money");
const dayOf = (s) => /* @__PURE__ */ new Date(`${s.slice(0, 10)}T00:00:00.000Z`);
const dayStr = (d) => d.toISOString().slice(0, 10);
const entryInclude = { lines: { orderBy: { lineNo: "asc" }, include: { account: { select: { id: true, code: true, name: true } } } } };
async function checkLines(db, lines) {
  if (lines.length < 2) throw (0, import_errors.badRequest)("\u0627\u0644\u0642\u064A\u062F \u064A\u062D\u062A\u0627\u062C \u0633\u0637\u0631\u064A\u0646 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 (\u0645\u062F\u064A\u0646 \u0648\u062F\u0627\u0626\u0646)");
  const clean = lines.map((l, i) => {
    const debit2 = (0, import_money.r3)((0, import_money.D)(l.debit)), credit2 = (0, import_money.r3)((0, import_money.D)(l.credit));
    if (debit2.lt(0) || credit2.lt(0)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0633\u0637\u0631 ${i + 1}: \u0627\u0644\u0645\u0628\u0627\u0644\u063A \u0644\u0627 \u062A\u0643\u0648\u0646 \u0633\u0627\u0644\u0628\u0629`);
    if (debit2.gt(0) === credit2.gt(0)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0633\u0637\u0631 ${i + 1}: \u0623\u062F\u062E\u0644 \u0645\u0628\u0644\u063A\u0627\u064B \u0641\u064A \u0627\u0644\u0645\u062F\u064A\u0646 \u0623\u0648 \u0641\u064A \u0627\u0644\u062F\u0627\u0626\u0646 (\u0648\u0627\u062D\u062F \u0641\u0642\u0637)`);
    return { ...l, debit: debit2, credit: credit2, lineNo: i + 1 };
  });
  const ids = [...new Set(clean.map((l) => l.accountId))];
  const accounts = await db.account.findMany({ where: { id: { in: ids } } });
  for (const l of clean) {
    const a = accounts.find((x) => x.id === l.accountId);
    if (!a) throw (0, import_errors.badRequest)(`\u0627\u0644\u0633\u0637\u0631 ${l.lineNo}: \u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F`);
    if (a.isGroup) throw (0, import_errors.badRequest)(`\u0627\u0644\u0633\u0637\u0631 ${l.lineNo}: \xAB${a.name}\xBB \u062D\u0633\u0627\u0628 \u0631\u0626\u064A\u0633\u064A\u061B \u0627\u062E\u062A\u0631 \u0623\u062D\u062F \u062D\u0633\u0627\u0628\u0627\u062A\u0647 \u0627\u0644\u0641\u0631\u0639\u064A\u0629`);
    if (!a.isActive) throw (0, import_errors.badRequest)(`\u0627\u0644\u0633\u0637\u0631 ${l.lineNo}: \u0627\u0644\u062D\u0633\u0627\u0628 \xAB${a.name}\xBB \u0645\u0648\u0642\u0648\u0641`);
  }
  const debit = clean.reduce((t, l) => t.add(l.debit), (0, import_money.D)(0));
  const credit = clean.reduce((t, l) => t.add(l.credit), (0, import_money.D)(0));
  if (!debit.eq(credit)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0642\u064A\u062F \u063A\u064A\u0631 \u0645\u062A\u0648\u0627\u0632\u0646: \u0627\u0644\u0645\u062F\u064A\u0646 ${debit.toFixed(3)} \u0648\u0627\u0644\u062F\u0627\u0626\u0646 ${credit.toFixed(3)} (\u0627\u0644\u0641\u0631\u0642 ${debit.sub(credit).abs().toFixed(3)})`);
  if (debit.eq(0)) throw (0, import_errors.badRequest)("\u0642\u064A\u0645\u0629 \u0627\u0644\u0642\u064A\u062F \u0635\u0641\u0631");
  return { lines: clean, total: debit };
}
async function ensureOpenPeriod(db, date) {
  const p = await db.fiscalPeriod.findFirst({ where: { startDate: { lte: date }, endDate: { gte: date } }, orderBy: { startDate: "desc" } });
  if (!p) throw (0, import_errors.badRequest)(`\u0644\u0627 \u062A\u0648\u062C\u062F \u0633\u0646\u0629 \u0645\u0627\u0644\u064A\u0629 \u062A\u0634\u0645\u0644 \u062A\u0627\u0631\u064A\u062E ${dayStr(date)}. \u0623\u0646\u0634\u0626\u0647\u0627 \u0645\u0646 \xAB\u0627\u0644\u0633\u0646\u0648\u0627\u062A \u0648\u0627\u0644\u0641\u062A\u0631\u0627\u062A \u0627\u0644\u0645\u0627\u0644\u064A\u0629\xBB`);
  if (p.status === "CLOSED") throw (0, import_errors.badRequest)(`\u0627\u0644\u0641\u062A\u0631\u0629 ${p.name} \u0645\u063A\u0644\u0642\u0629. \u0623\u0639\u062F \u0641\u062A\u062D\u0647\u0627 (\u0628\u0635\u0644\u0627\u062D\u064A\u0629) \u0642\u0628\u0644 \u0627\u0644\u062A\u0633\u062C\u064A\u0644 \u0623\u0648 \u0627\u0644\u062A\u0639\u062F\u064A\u0644 \u0641\u064A\u0647\u0627`);
  return p;
}
const snapshot = (e) => ({
  number: e.number,
  date: dayStr(e.date),
  type: e.type,
  status: e.status,
  description: e.description,
  reference: e.reference,
  lines: e.lines.map((l) => ({ account: `${l.account.code} ${l.account.name}`, accountId: l.accountId, debit: (0, import_money.D)(l.debit).toNumber(), credit: (0, import_money.D)(l.credit).toNumber(), description: l.description, party: l.partyName }))
});
function changesOf(a, b) {
  const out = [];
  for (const k of ["date", "type", "status", "description", "reference"]) if (a[k] !== b[k]) out.push({ field: k, from: a[k], to: b[k] });
  if (JSON.stringify(a.lines) !== JSON.stringify(b.lines)) out.push({ field: "lines", from: a.lines, to: b.lines });
  return out;
}
async function load(db, id) {
  const e = await db.journalEntry.findUnique({ where: { id }, include: entryInclude });
  if (!e) throw (0, import_errors.notFound)("\u0627\u0644\u0642\u064A\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  return e;
}
async function lock(tx, id) {
  const rows = await tx.$queryRaw`SELECT id FROM acc_journal_entries WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw (0, import_errors.notFound)("\u0627\u0644\u0642\u064A\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  return load(tx, id);
}
async function revision(tx, e, action, userId, changes, reason) {
  await tx.journalRevision.create({ data: { entryId: e.id, version: e.version, action, snapshot: snapshot(e), changes: changes ?? void 0, userId, reason: reason || null } });
}
const lineRows = (lines) => lines.map((l) => ({
  lineNo: l.lineNo,
  accountId: l.accountId,
  debit: l.debit,
  credit: l.credit,
  description: l.description || null,
  partyType: l.partyType || null,
  partyId: l.partyId || null,
  partyName: l.partyName || null,
  doctorId: l.doctorId || null
}));
async function createEntry(tx, ctx, input, opts) {
  const date = dayOf(input.date);
  if (!input.description?.trim()) throw (0, import_errors.badRequest)("\u0627\u0644\u0628\u064A\u0627\u0646 \u0645\u0637\u0644\u0648\u0628");
  const { lines, total } = await checkLines(tx, input.lines);
  if (opts.post) await ensureOpenPeriod(tx, date);
  if (opts.sourceKey && await tx.journalEntry.findUnique({ where: { sourceKey: opts.sourceKey } })) throw (0, import_errors.conflict)("\u0644\u0647\u0630\u0647 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0642\u064A\u062F \u0645\u0633\u062C\u0644 \u0645\u0633\u0628\u0642\u0627\u064B");
  const n = await (0, import_counters.nextCounter)(tx, "journal");
  const now = /* @__PURE__ */ new Date();
  const e = await tx.journalEntry.create({
    data: {
      number: `JV-${(0, import_counters.pad)(n, 6)}`,
      date,
      type: input.type ?? "GENERAL",
      description: input.description.trim(),
      reference: input.reference || null,
      status: opts.post ? "POSTED" : "DRAFT",
      totalDebit: total,
      createdById: ctx?.userId ?? null,
      ...opts.post && { postedById: ctx?.userId ?? null, postedAt: now },
      sourceType: opts.sourceType ?? null,
      sourceId: opts.sourceId ?? null,
      sourceKey: opts.sourceKey ?? null,
      lines: { create: lineRows(lines) }
    },
    include: entryInclude
  });
  await revision(tx, e, opts.post ? "create_posted" : "create", ctx?.userId ?? null);
  await (0, import_audit.audit)(tx, ctx, { action: opts.post ? "journal.create_posted" : "journal.create", entityType: "journal_entry", entityId: e.id, summary: `${e.number}: ${e.description} \u2014 ${total.toFixed(3)}`, after: snapshot(e) });
  return e;
}
async function updateEntry(tx, ctx, id, input, opts = {}) {
  const before = await lock(tx, id);
  const revive = before.status === "DELETED" && opts.fromSource;
  if (before.status === "DELETED" && !revive) throw (0, import_errors.badRequest)("\u0627\u0644\u0642\u064A\u062F \u0645\u062D\u0630\u0648\u0641");
  if (before.sourceType && !opts.fromSource) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0627\u0644\u0642\u064A\u062F \u0646\u0627\u062A\u062C \u062A\u0644\u0642\u0627\u0626\u064A\u0627\u064B \u0639\u0646 \u0639\u0645\u0644\u064A\u0629 \u0641\u064A EmergencyPlus\u061B \u0639\u062F\u0651\u0644 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0646\u0641\u0633\u0647\u0627 \u0641\u064A\u062A\u062D\u062F\u0651\u062B \u0627\u0644\u0642\u064A\u062F \u0645\u0639\u0647\u0627");
  const date = dayOf(input.date);
  if (before.status === "POSTED") await ensureOpenPeriod(tx, before.date);
  if (before.status === "POSTED" || revive) await ensureOpenPeriod(tx, date);
  if (!input.description?.trim()) throw (0, import_errors.badRequest)("\u0627\u0644\u0628\u064A\u0627\u0646 \u0645\u0637\u0644\u0648\u0628");
  const { lines, total } = await checkLines(tx, input.lines);
  const sig = (ls) => JSON.stringify(ls.map((l) => [l.accountId, (0, import_money.D)(l.debit).toFixed(3), (0, import_money.D)(l.credit).toFixed(3), l.description || null, l.partyId || null, l.partyName || null, l.doctorId || null]));
  if (!revive && dayStr(before.date) === dayStr(date) && (input.type ?? before.type) === before.type && input.description.trim() === before.description && (input.reference || null) === before.reference && sig(before.lines) === sig(lines)) return before;
  await tx.journalLine.deleteMany({ where: { entryId: id } });
  await tx.journalEntry.update({
    where: { id },
    data: {
      date,
      type: input.type ?? before.type,
      description: input.description.trim(),
      reference: input.reference || null,
      totalDebit: total,
      version: { increment: 1 },
      updatedById: ctx?.userId ?? null,
      lines: { create: lineRows(lines) },
      ...revive && { status: "POSTED", deletedAt: null, deletedById: null, postedAt: /* @__PURE__ */ new Date() }
    }
  });
  const after = await load(tx, id);
  const changes = changesOf(snapshot(before), snapshot(after));
  if (!changes.length) return after;
  await revision(tx, after, opts.fromSource ? "source_update" : "update", ctx?.userId ?? null, changes, opts.reason);
  await (0, import_audit.audit)(tx, ctx, { action: "journal.update", entityType: "journal_entry", entityId: id, summary: `${after.number}: \u062A\u0639\u062F\u064A\u0644 (${changes.map((c) => c.field).join("\u060C ")})`, before: snapshot(before), after: snapshot(after) });
  return after;
}
async function approveEntry(tx, ctx, id) {
  const e = await lock(tx, id);
  if (e.status !== "DRAFT") throw (0, import_errors.badRequest)(e.status === "POSTED" ? "\u0627\u0644\u0642\u064A\u062F \u0645\u0639\u062A\u0645\u062F \u0648\u0645\u0631\u062D\u0651\u0644 \u0645\u0633\u0628\u0642\u0627\u064B" : "\u0627\u0644\u0642\u064A\u062F \u0645\u062D\u0630\u0648\u0641");
  await ensureOpenPeriod(tx, e.date);
  await checkLines(tx, e.lines.map((l) => ({ ...l })));
  await tx.journalEntry.update({ where: { id }, data: { status: "POSTED", postedById: ctx.userId, postedAt: /* @__PURE__ */ new Date(), version: { increment: 1 } } });
  const after = await load(tx, id);
  await revision(tx, after, "approve", ctx.userId);
  await (0, import_audit.audit)(tx, ctx, { action: "journal.approve", entityType: "journal_entry", entityId: id, summary: `${e.number}: \u0627\u0639\u062A\u0645\u0627\u062F \u0648\u062A\u0631\u062D\u064A\u0644` });
  return after;
}
async function deleteEntry(tx, ctx, id, opts = {}) {
  const e = await lock(tx, id);
  if (e.status === "DELETED") return e;
  if (e.sourceType && !opts.fromSource) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0627\u0644\u0642\u064A\u062F \u0646\u0627\u062A\u062C \u0639\u0646 \u0639\u0645\u0644\u064A\u0629 \u0641\u064A EmergencyPlus\u061B \u0623\u0644\u063A\u0650 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0646\u0641\u0633\u0647\u0627 \u0641\u064A\u064F\u0644\u063A\u0649 \u0627\u0644\u0642\u064A\u062F \u0645\u0639\u0647\u0627");
  if (e.status === "POSTED") await ensureOpenPeriod(tx, e.date);
  await tx.journalEntry.update({ where: { id }, data: { status: "DELETED", deletedAt: /* @__PURE__ */ new Date(), deletedById: ctx?.userId ?? null, version: { increment: 1 } } });
  const after = await load(tx, id);
  await revision(tx, after, "delete", ctx?.userId ?? null);
  await (0, import_audit.audit)(tx, ctx, { action: "journal.delete", entityType: "journal_entry", entityId: id, summary: `${e.number}: \u062D\u0630\u0641 (${e.description})`, before: snapshot(e) });
  return after;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  approveEntry,
  checkLines,
  createEntry,
  dayOf,
  dayStr,
  deleteEntry,
  ensureOpenPeriod,
  updateEntry
});
