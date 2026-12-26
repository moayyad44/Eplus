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
var treasury_exports = {};
__export(treasury_exports, {
  DENOMS: () => DENOMS,
  balanceOf: () => balanceOf,
  createTransfer: () => createTransfer,
  issueVoucher: () => issueVoucher,
  transferBody: () => transferBody,
  treasuryRouter: () => treasuryRouter,
  voucherBody: () => voucherBody,
  voucherInput: () => voucherInput
});
module.exports = __toCommonJS(treasury_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_context = require("../../auth/context");
var import_settings = require("../../lib/settings");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_journal = require("./journal");
var import_link = require("./link");
var import_common = require("./common");
var import_ledger = require("./ledger");
var import_cheques = require("./cheques");
var import_visa = require("./visa");
const treasuryRouter = (0, import_express.Router)();
const day = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
async function balanceOf(db, accountId, asOf) {
  const r = await db.$queryRaw`
    SELECT SUM(l.debit - l.credit) v FROM acc_journal_lines l JOIN acc_journal_entries e ON e.id = l."entryId"
    WHERE e.status = 'POSTED' AND l."accountId" = ${accountId} ${asOf ? import_client.Prisma.sql`AND e.date <= ${asOf}` : import_client.Prisma.empty}`;
  return (0, import_money.D)(r[0]?.v);
}
treasuryRouter.get("/treasuries", (0, import_auth.requireAnyPerm)("accounting.treasury.view", "accounting.vouchers.view", "accounting.vouchers.create", "accounting.treasury.manage"), (0, import_http.ah)(async (_req, res) => {
  const rows = await import_prisma.prisma.treasury.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] });
  const accounts = await import_prisma.prisma.account.findMany({ where: { id: { in: rows.map((r) => r.accountId) } }, select: { id: true, code: true, name: true } });
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.custodianId).filter(Boolean) } }, select: { id: true, fullName: true } });
  const out = await Promise.all(rows.map(async (t) => ({ ...t, account: accounts.find((a) => a.id === t.accountId), custodian: users.find((u) => u.id === t.custodianId)?.fullName ?? null, balance: (await balanceOf(import_prisma.prisma, t.accountId)).toNumber() })));
  res.json(out);
}));
const treasuryBody = import_zod.z.object({
  kind: import_zod.z.enum(["CASH", "BANK"]),
  name: import_zod.z.string().trim().min(2, "\u0627\u0644\u0627\u0633\u0645 \u0645\u0637\u0644\u0648\u0628").max(100),
  accountId: import_zod.z.string().uuid().nullable().optional(),
  custodianId: import_zod.z.string().uuid().nullable().optional(),
  bankName: (0, import_http.nullableStr)(100),
  branch: (0, import_http.nullableStr)(100),
  accountNumber: (0, import_http.nullableStr)(60),
  iban: (0, import_http.nullableStr)(40),
  holderName: (0, import_http.nullableStr)(150),
  currency: import_zod.z.string().trim().max(3).default("JOD"),
  notes: (0, import_http.nullableStr)(500)
});
treasuryRouter.post("/treasuries", (0, import_auth.requirePerm)("accounting.treasury.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(treasuryBody, req.body);
  const t = await import_prisma.prisma.$transaction(async (tx) => {
    let accountId = b.accountId ?? null;
    if (accountId) {
      const a = await tx.account.findUnique({ where: { id: accountId } });
      if (!a || a.isGroup || a.type !== "ASSET") throw (0, import_errors.badRequest)("\u0627\u0644\u062D\u0633\u0627\u0628 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u062D\u0633\u0627\u0628 \u0623\u0635\u0648\u0644 \u0641\u0631\u0639\u064A\u0627\u064B");
      if (await tx.treasury.findUnique({ where: { accountId } })) throw (0, import_errors.badRequest)("\u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0631\u0628\u0648\u0637 \u0628\u0635\u0646\u062F\u0648\u0642 \u0623\u0648 \u0628\u0646\u0643 \u0622\u062E\u0631");
    } else {
      const parent = await tx.account.findUniqueOrThrow({ where: { systemKey: b.kind === "CASH" ? "CASH_GROUP" : "BANK_GROUP" } });
      const used = new Set((await tx.account.findMany({ select: { code: true } })).map((a2) => a2.code));
      let code = "";
      for (let i = 1; i < 100 && !code; i++) {
        const c = `${parent.code}${String(i).padStart(2, "0")}`;
        if (!used.has(c)) code = c;
      }
      const a = await tx.account.create({ data: { code, name: b.kind === "BANK" && b.bankName ? `${b.bankName} \u2014 ${b.name}` : b.name, type: "ASSET", nature: "DEBIT", parentId: parent.id } });
      accountId = a.id;
    }
    const created = await tx.treasury.create({ data: { ...b, accountId } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "treasury.create", entityType: "treasury", entityId: created.id, summary: created.name, after: created });
    return created;
  });
  res.status(201).json(t);
}));
treasuryRouter.put("/treasuries/:id", (0, import_auth.requirePerm)("accounting.treasury.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(treasuryBody.omit({ kind: true, accountId: true }).partial().extend({ isActive: import_zod.z.boolean().optional() }), req.body);
  const t = await import_prisma.prisma.$transaction(async (tx) => {
    const before = await tx.treasury.findUnique({ where: { id: req.params.id } });
    if (!before) throw (0, import_errors.notFound)();
    if (b.isActive === false && !(await balanceOf(tx, before.accountId)).eq(0)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u064A\u0642\u0627\u0641 \u0635\u0646\u062F\u0648\u0642 \u0623\u0648 \u062D\u0633\u0627\u0628 \u0644\u0647 \u0631\u0635\u064A\u062F\u061B \u062D\u0648\u0651\u0644 \u0631\u0635\u064A\u062F\u0647 \u0623\u0648\u0644\u0627\u064B");
    const u = await tx.treasury.update({ where: { id: before.id }, data: b });
    await (0, import_audit.audit)(tx, req.ctx, { action: "treasury.update", entityType: "treasury", entityId: u.id, summary: u.name, before, after: u });
    return u;
  });
  res.json(t);
}));
treasuryRouter.get("/treasuries/:id/statement", (0, import_auth.requireAnyPerm)("accounting.treasury.view", "accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ from: day.optional(), to: day.optional() }), req.query);
  const t = await import_prisma.prisma.treasury.findUnique({ where: { id: req.params.id } });
  if (!t) throw (0, import_errors.notFound)();
  const today = (/* @__PURE__ */ new Date()).toLocaleDateString("en-CA");
  res.json({ treasury: t, ...await (0, import_ledger.accountStatement)(t.accountId, (0, import_journal.dayOf)(q.from ?? `${today.slice(0, 8)}01`), (0, import_journal.dayOf)(q.to ?? today)) });
}));
const voucherBody = import_zod.z.object({
  kind: import_zod.z.nativeEnum(import_client.VoucherKind),
  date: day,
  method: import_zod.z.nativeEnum(import_client.VoucherMethod),
  treasuryId: import_zod.z.string().uuid().nullable().optional(),
  amount: import_zod.z.coerce.number().positive("\u0627\u0644\u0645\u0628\u0644\u063A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631").max(1e8),
  counterAccountId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0642\u0627\u0628\u0644"),
  partyType: (0, import_http.nullableStr)(20),
  partyId: (0, import_http.nullableStr)(60),
  partyName: import_zod.z.string().trim().min(2, "\u0627\u0633\u0645 \u0627\u0644\u062F\u0627\u0641\u0639 / \u0627\u0644\u0645\u0633\u062A\u0641\u064A\u062F \u0645\u0637\u0644\u0648\u0628").max(150),
  purpose: import_zod.z.string().trim().min(2, "\u0627\u0644\u0633\u0628\u0628 \u0645\u0637\u0644\u0648\u0628").max(300),
  reference: (0, import_http.nullableStr)(100),
  notes: (0, import_http.nullableStr)(1e3),
  reason: (0, import_http.nullableStr)(300),
  cheques: import_zod.z.array(import_zod.z.object({
    number: import_zod.z.string().trim().min(1, "\u0631\u0642\u0645 \u0627\u0644\u0634\u064A\u0643 \u0645\u0637\u0644\u0648\u0628").max(40),
    bankName: import_zod.z.string().trim().min(2, "\u0627\u0644\u0628\u0646\u0643 \u0645\u0637\u0644\u0648\u0628").max(100),
    drawer: (0, import_http.nullableStr)(150),
    accountNumber: (0, import_http.nullableStr)(60),
    issueDate: day.nullable().optional(),
    dueDate: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u0627\u0633\u062A\u062D\u0642\u0627\u0642 \u0627\u0644\u0634\u064A\u0643 \u0645\u0637\u0644\u0648\u0628"),
    amount: import_zod.z.coerce.number().positive("\u0645\u0628\u0644\u063A \u0627\u0644\u0634\u064A\u0643 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631").max(1e8)
  })).max(200).optional()
});
const voucherInput = import_zod.z.preprocess((raw) => {
  if (!raw || typeof raw !== "object") return raw;
  const { cheque, ...r } = raw;
  if (cheque && typeof cheque === "object" && !r.cheques) return { ...r, cheques: [{ amount: r.amount, ...cheque }] };
  return r;
}, voucherBody);
const snap = (v) => ({ date: (0, import_dates.dateOnlyStr)(v.date), method: v.method, treasuryId: v.treasuryId, amount: (0, import_money.D)(v.amount).toNumber(), counterAccountId: v.counterAccountId, partyName: v.partyName, purpose: v.purpose, reference: v.reference, notes: v.notes, status: v.status });
async function checkVoucher(tx, b, opts = {}) {
  if (b.kind === "PAYMENT" && b.method === "VISA") throw (0, import_errors.badRequest)("\u0627\u0644\u0635\u0631\u0641 \u0628\u0627\u0644\u0641\u064A\u0632\u0627 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u061B \u0627\u062E\u062A\u0631 \u0637\u0631\u064A\u0642\u0629 \u0623\u062E\u0631\u0649");
  const needsTreasury = !["VISA", "CHEQUE"].includes(b.method) || b.method === "CHEQUE" && b.kind === "PAYMENT";
  if (needsTreasury) {
    if (!b.treasuryId) throw (0, import_errors.badRequest)(b.method === "CHEQUE" ? "\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A \u0627\u0644\u0645\u0633\u062D\u0648\u0628 \u0639\u0644\u064A\u0647 \u0627\u0644\u0634\u064A\u0643" : "\u0627\u062E\u062A\u0631 \u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0623\u0648 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A");
    const t = await tx.treasury.findUnique({ where: { id: b.treasuryId } });
    if (!t?.isActive) throw (0, import_errors.badRequest)("\u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0623\u0648 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A \u063A\u064A\u0631 \u0645\u062A\u0627\u062D");
    if (b.method === "CASH" && t.kind !== "CASH") throw (0, import_errors.badRequest)("\u0627\u0644\u062F\u0641\u0639 \u0627\u0644\u0646\u0642\u062F\u064A \u064A\u0643\u0648\u0646 \u0645\u0646 \u0635\u0646\u062F\u0648\u0642 \u0646\u0642\u062F\u064A");
    if (["TRANSFER", "CLIQ"].includes(b.method) && t.kind !== "BANK") throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u062D\u0648\u064A\u0644 \u0648CliQ \u064A\u0643\u0648\u0646\u0627\u0646 \u0639\u0644\u0649 \u062D\u0633\u0627\u0628 \u0628\u0646\u0643\u064A");
    if (b.method === "CHEQUE" && t.kind !== "BANK") throw (0, import_errors.badRequest)("\u0627\u0644\u0634\u064A\u0643 \u0627\u0644\u0635\u0627\u062F\u0631 \u064A\u064F\u0633\u062D\u0628 \u0639\u0644\u0649 \u062D\u0633\u0627\u0628 \u0628\u0646\u0643\u064A");
  }
  const a = await tx.account.findUnique({ where: { id: b.counterAccountId } });
  if (!a || a.isGroup || !a.isActive) throw (0, import_errors.badRequest)("\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0642\u0627\u0628\u0644 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u062D\u0633\u0627\u0628\u0627\u064B \u0641\u0631\u0639\u064A\u0627\u064B \u0641\u0639\u0651\u0627\u0644\u0627\u064B");
  if (b.method === "CHEQUE" && !opts.editing) {
    if (!b.cheques?.length) throw (0, import_errors.badRequest)("\u0623\u062F\u062E\u0644 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0634\u064A\u0643");
    const sum = b.cheques.reduce((t, c) => t.add((0, import_money.r3)(c.amount)), (0, import_money.D)(0));
    if (!sum.eq((0, import_money.r3)(b.amount))) throw (0, import_errors.badRequest)(`\u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u0634\u064A\u0643\u0627\u062A (${sum.toFixed(3)}) \u0644\u0627 \u064A\u0633\u0627\u0648\u064A \u0645\u0628\u0644\u063A \u0627\u0644\u0633\u0646\u062F (${(0, import_money.D)(b.amount).toFixed(3)})`);
    const keys = b.cheques.map((c) => `${c.bankName.trim()}|${c.number.trim()}`);
    const dup = keys.find((k, i) => keys.indexOf(k) !== i);
    if (dup) throw (0, import_errors.badRequest)(`\u0627\u0644\u0634\u064A\u0643 \u0631\u0642\u0645 ${dup.split("|")[1]} \u0645\u0643\u0631\u0631 \u0641\u064A \u0646\u0641\u0633 \u0627\u0644\u0633\u0646\u062F`);
  }
}
treasuryRouter.get("/vouchers", (0, import_auth.requireAnyPerm)("accounting.vouchers.view", "accounting.vouchers.create"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({ kind: import_zod.z.nativeEnum(import_client.VoucherKind).optional(), method: import_zod.z.nativeEnum(import_client.VoucherMethod).optional(), treasuryId: import_zod.z.string().uuid().optional(), status: import_zod.z.enum(["ACTIVE", "CANCELLED"]).optional(), from: day.optional(), to: day.optional() }), req.query);
  const where = {
    ...q.kind && { kind: q.kind },
    ...q.method && { method: q.method },
    ...q.treasuryId && { treasuryId: q.treasuryId },
    ...q.status && { status: q.status },
    ...(q.from || q.to) && { date: { ...q.from && { gte: (0, import_journal.dayOf)(q.from) }, ...q.to && { lte: (0, import_journal.dayOf)(q.to) } } },
    ...q.q && { OR: [{ number: { contains: q.q, mode: "insensitive" } }, { partyName: { contains: q.q, mode: "insensitive" } }, { purpose: { contains: q.q, mode: "insensitive" } }, { reference: { contains: q.q, mode: "insensitive" } }] }
  };
  const [items, total, sum] = await Promise.all([
    import_prisma.prisma.voucher.findMany({ where, orderBy: [{ date: "desc" }, { number: "desc" }], ...(0, import_http.paginate)(q) }),
    import_prisma.prisma.voucher.count({ where }),
    import_prisma.prisma.voucher.aggregate({ where: { ...where, status: "ACTIVE" }, _sum: { amount: true } })
  ]);
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: items.map((i) => i.createdById).filter(Boolean) } }, select: { id: true, fullName: true } });
  res.json({ ...(0, import_http.paged)(items.map((v) => ({ ...v, date: (0, import_dates.dateOnlyStr)(v.date), createdBy: users.find((u) => u.id === v.createdById)?.fullName ?? null })), total, q), totalAmount: sum._sum.amount ?? 0 });
}));
treasuryRouter.get("/vouchers/:id", (0, import_auth.requireAnyPerm)("accounting.vouchers.view", "accounting.vouchers.create"), (0, import_http.ah)(async (req, res) => {
  const v = await import_prisma.prisma.voucher.findUnique({ where: { id: req.params.id } });
  if (!v) throw (0, import_errors.notFound)("\u0627\u0644\u0633\u0646\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const [treasury, counter, entry, revisions, cheque, clinic] = await Promise.all([
    v.treasuryId ? import_prisma.prisma.treasury.findUnique({ where: { id: v.treasuryId } }) : null,
    import_prisma.prisma.account.findUnique({ where: { id: v.counterAccountId }, select: { code: true, name: true } }),
    import_prisma.prisma.journalEntry.findUnique({ where: { sourceKey: `voucher:${v.id}` }, select: { id: true, number: true, status: true } }),
    import_prisma.prisma.docRevision.findMany({ where: { docType: "voucher", docId: v.id }, orderBy: { createdAt: "asc" } }),
    import_prisma.prisma.cheque.findMany({ where: { voucherId: v.id }, orderBy: { dueDate: "asc" } }),
    (0, import_settings.getSetting)("clinic")
  ]);
  const ids = [v.createdById, v.updatedById, v.cancelledById, ...revisions.map((r) => r.userId)].filter(Boolean);
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
  const name = (id) => users.find((u) => u.id === id)?.fullName ?? null;
  res.json({
    ...v,
    date: (0, import_dates.dateOnlyStr)(v.date),
    treasury,
    counterAccount: counter,
    entry,
    cheques: cheque.map((c) => ({ ...c, dueDate: (0, import_dates.dateOnlyStr)(c.dueDate), issueDate: c.issueDate && (0, import_dates.dateOnlyStr)(c.issueDate) })),
    amountWords: (0, import_common.amountInWords)((0, import_money.D)(v.amount).toNumber()),
    createdBy: name(v.createdById),
    updatedBy: name(v.updatedById),
    cancelledBy: name(v.cancelledById),
    revisions: revisions.map((r) => ({ ...r, user: name(r.userId) })),
    clinic: { name: clinic.name, nameEn: clinic.nameEn, address: clinic.address, phone: clinic.phone, hasLogo: !!clinic.logoKey }
  });
}));
async function issueVoucher(tx, ctx, b) {
  await checkVoucher(tx, b);
  const number = await (0, import_common.docNumber)(tx, b.kind === "RECEIPT" ? "RV" : "PV");
  const { cheques, reason: _r, ...data } = b;
  const created = await tx.voucher.create({ data: { ...data, number, date: (0, import_journal.dayOf)(b.date), amount: (0, import_money.r3)(b.amount), treasuryId: b.method === "VISA" || b.method === "CHEQUE" && b.kind === "RECEIPT" ? null : b.treasuryId ?? null, createdById: ctx.userId } });
  if (b.method === "CHEQUE") for (const c of cheques ?? []) await (0, import_cheques.createChequeForVoucher)(tx, ctx, created, c);
  if (b.method === "VISA") await (0, import_visa.trackVisa)(tx, "voucher", created.id);
  await (0, import_link.postDoc)(tx, "voucher", created.id);
  await (0, import_common.docRevision)(tx, "voucher", created.id, 1, "create", snap(created), ctx.userId);
  await (0, import_audit.audit)(tx, ctx, { action: "voucher.create", entityType: "voucher", entityId: created.id, summary: `${number}: ${b.partyName} \u2014 ${b.amount}` });
  return created;
}
treasuryRouter.post("/vouchers", (0, import_auth.requirePerm)("accounting.vouchers.create"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(voucherInput, req.body);
  res.status(201).json(await import_prisma.prisma.$transaction((tx) => issueVoucher(tx, req.ctx, b)));
}));
treasuryRouter.put("/vouchers/:id", (0, import_auth.requirePerm)("accounting.vouchers.edit"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(voucherInput, req.body);
  const v = await import_prisma.prisma.$transaction(async (tx) => {
    const before = await tx.voucher.findUnique({ where: { id: req.params.id } });
    if (!before) throw (0, import_errors.notFound)();
    if (before.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0627\u0644\u0633\u0646\u062F \u0645\u0644\u063A\u0649");
    if (b.kind !== before.kind) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u063A\u064A\u064A\u0631 \u0646\u0648\u0639 \u0627\u0644\u0633\u0646\u062F");
    if ((await (0, import_settings.getSetting)("accounting", tx)).requireReason && !b.reason) throw (0, import_errors.badRequest)("\u0633\u0628\u0628 \u0627\u0644\u062A\u0639\u062F\u064A\u0644 \u0645\u0637\u0644\u0648\u0628");
    if (before.method === "CHEQUE" || b.method === "CHEQUE") {
      if (b.method !== before.method || b.amount !== (0, import_money.D)(before.amount).toNumber()) throw (0, import_errors.badRequest)("\u0633\u0646\u062F \u0627\u0644\u0634\u064A\u0643: \u0639\u062F\u0651\u0644 \u0627\u0644\u0634\u064A\u0643 \u0645\u0646 \u0634\u0627\u0634\u0629 \u0627\u0644\u0634\u064A\u0643\u0627\u062A\u060C \u0623\u0648 \u0623\u0644\u063A\u0650 \u0627\u0644\u0633\u0646\u062F \u0648\u0623\u0635\u062F\u0631 \u063A\u064A\u0631\u0647");
    }
    await checkVoucher(tx, b, { editing: true });
    const { cheques: _c, reason, ...data } = b;
    const updated = await tx.voucher.update({ where: { id: before.id }, data: { ...data, date: (0, import_journal.dayOf)(b.date), amount: (0, import_money.r3)(b.amount), treasuryId: b.method === "VISA" || b.method === "CHEQUE" && b.kind === "RECEIPT" ? null : b.treasuryId ?? null, updatedById: req.ctx.userId, version: { increment: 1 } } });
    if (b.method === "VISA" || before.method === "VISA") await (0, import_visa.trackVisa)(tx, "voucher", updated.id);
    await (0, import_link.postDoc)(tx, "voucher", updated.id);
    const changes = (0, import_common.diffFields)(snap(before), snap(updated));
    await (0, import_common.docRevision)(tx, "voucher", updated.id, updated.version, "update", snap(updated), req.ctx.userId, changes, reason);
    await (0, import_audit.audit)(tx, req.ctx, { action: "voucher.update", entityType: "voucher", entityId: updated.id, summary: `${updated.number}: \u062A\u0639\u062F\u064A\u0644 ${changes.map((c) => c.field).join("\u060C ")}${reason ? ` \u2014 ${reason}` : ""}`, before: snap(before), after: snap(updated) });
    return updated;
  });
  res.json(v);
}));
treasuryRouter.post("/vouchers/:id/cancel", (0, import_auth.requirePerm)("accounting.vouchers.cancel"), (0, import_http.ah)(async (req, res) => {
  const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: (0, import_http.nullableStr)(300) }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const v = await tx.voucher.findUnique({ where: { id: req.params.id } });
    if (!v) throw (0, import_errors.notFound)();
    if (v.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0627\u0644\u0633\u0646\u062F \u0645\u0644\u063A\u0649 \u0645\u0633\u0628\u0642\u0627\u064B");
    if ((await (0, import_settings.getSetting)("accounting", tx)).requireReason && !reason) throw (0, import_errors.badRequest)("\u0633\u0628\u0628 \u0627\u0644\u0625\u0644\u063A\u0627\u0621 \u0645\u0637\u0644\u0648\u0628");
    const cs = await tx.cheque.findMany({ where: { voucherId: v.id, status: { not: "CANCELLED" } } });
    const moved = cs.find((c) => !["RECEIVED", "IN_SAFE", "READY", "ISSUED", "DRAFT", "DELIVERED"].includes(c.status));
    if (moved) throw (0, import_errors.badRequest)(`\u0627\u0644\u0634\u064A\u0643 ${moved.number} \u0627\u0644\u0645\u0631\u062A\u0628\u0637 \u062A\u062D\u0631\u0643\u062A \u062D\u0627\u0644\u062A\u0647 (\u0623\u0648\u062F\u0639 / \u0635\u064F\u0631\u0641\u2026)\u061B \u0639\u0627\u0644\u062C\u0647 \u0645\u0646 \u0634\u0627\u0634\u0629 \u0627\u0644\u0634\u064A\u0643\u0627\u062A`);
    for (const c of cs) {
      await tx.cheque.update({ where: { id: c.id }, data: { status: "CANCELLED" } });
      await tx.chequeEvent.create({ data: { chequeId: c.id, fromStatus: c.status, toStatus: "CANCELLED", date: v.date, note: `\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0633\u0646\u062F ${v.number}`, userId: req.ctx.userId } });
    }
    const u = await tx.voucher.update({ where: { id: v.id }, data: { status: "CANCELLED", cancelReason: reason, cancelledAt: /* @__PURE__ */ new Date(), cancelledById: req.ctx.userId, version: { increment: 1 } } });
    if (v.method === "VISA") await (0, import_visa.trackVisa)(tx, "voucher", v.id);
    await (0, import_link.postDoc)(tx, "voucher", v.id);
    await (0, import_common.docRevision)(tx, "voucher", v.id, u.version, "cancel", snap(u), req.ctx.userId, void 0, reason);
    await (0, import_audit.audit)(tx, req.ctx, { action: "voucher.cancel", entityType: "voucher", entityId: v.id, summary: `${v.number}: \u0625\u0644\u063A\u0627\u0621${reason ? ` \u2014 ${reason}` : ""}` });
  });
  res.json({ ok: true });
}));
treasuryRouter.get("/transfers", (0, import_auth.requireAnyPerm)("accounting.treasury.view", "accounting.treasury.manage"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({ treasuryId: import_zod.z.string().uuid().optional() }), req.query);
  const where = q.treasuryId ? { OR: [{ fromId: q.treasuryId }, { toId: q.treasuryId }] } : {};
  const [items, total, ts] = await Promise.all([import_prisma.prisma.treasuryTransfer.findMany({ where, orderBy: { date: "desc" }, ...(0, import_http.paginate)(q) }), import_prisma.prisma.treasuryTransfer.count({ where }), import_prisma.prisma.treasury.findMany({ select: { id: true, name: true } })]);
  res.json((0, import_http.paged)(items.map((t) => ({ ...t, date: (0, import_dates.dateOnlyStr)(t.date), from: ts.find((x) => x.id === t.fromId)?.name, to: ts.find((x) => x.id === t.toId)?.name })), total, q));
}));
const transferBody = import_zod.z.object({ date: day, fromId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0645\u0635\u062F\u0631"), toId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0648\u062C\u0647\u0629"), amount: import_zod.z.coerce.number().positive().max(1e8), fee: import_zod.z.coerce.number().min(0).default(0), reference: (0, import_http.nullableStr)(100), notes: (0, import_http.nullableStr)(500) });
async function createTransfer(tx, ctx, b) {
  if (b.fromId === b.toId) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0635\u062F\u0631 \u0648\u0627\u0644\u0648\u062C\u0647\u0629 \u0645\u062A\u0637\u0627\u0628\u0642\u0627\u0646");
  const [f, to] = await Promise.all([tx.treasury.findUnique({ where: { id: b.fromId } }), tx.treasury.findUnique({ where: { id: b.toId } })]);
  if (!f?.isActive || !to?.isActive) throw (0, import_errors.badRequest)("\u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0623\u0648 \u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D");
  const created = await tx.treasuryTransfer.create({ data: { ...b, date: (0, import_journal.dayOf)(b.date), amount: (0, import_money.r3)(b.amount), fee: (0, import_money.r3)(b.fee), number: await (0, import_common.docNumber)(tx, "TT"), createdById: ctx.userId } });
  await (0, import_link.postDoc)(tx, "transfer", created.id);
  await (0, import_common.docRevision)(tx, "transfer", created.id, 1, "create", { ...b }, ctx.userId);
  await (0, import_audit.audit)(tx, ctx, { action: "treasury.transfer", entityType: "treasury_transfer", entityId: created.id, summary: `${created.number}: ${f.name} \u2192 ${to.name} ${b.amount}` });
  return created;
}
treasuryRouter.post("/transfers", (0, import_auth.requirePerm)("accounting.treasury.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(transferBody, req.body);
  res.status(201).json(await import_prisma.prisma.$transaction((tx) => createTransfer(tx, req.ctx, b)));
}));
treasuryRouter.post("/transfers/:id/cancel", (0, import_auth.requirePerm)("accounting.treasury.manage"), (0, import_http.ah)(async (req, res) => {
  const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: (0, import_http.nullableStr)(300) }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const t = await tx.treasuryTransfer.findUnique({ where: { id: req.params.id } });
    if (!t || t.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u062D\u0648\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0623\u0648 \u0645\u0644\u063A\u0649");
    await tx.treasuryTransfer.update({ where: { id: t.id }, data: { status: "CANCELLED", cancelReason: reason } });
    await (0, import_link.postDoc)(tx, "transfer", t.id);
    await (0, import_common.docRevision)(tx, "transfer", t.id, 2, "cancel", {}, req.ctx.userId, void 0, reason);
    await (0, import_audit.audit)(tx, req.ctx, { action: "treasury.transfer_cancel", entityType: "treasury_transfer", entityId: t.id, summary: `${t.number}: \u0625\u0644\u063A\u0627\u0621${reason ? ` \u2014 ${reason}` : ""}` });
  });
  res.json({ ok: true });
}));
const DENOMS = [50, 20, 10, 5, 1, 0.5, 0.25, 0.1, 0.05, 0.01, 5e-3];
treasuryRouter.get("/cash-counts", (0, import_auth.requireAnyPerm)("accounting.cash.count", "accounting.cash.approve", "accounting.treasury.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({ treasuryId: import_zod.z.string().uuid().optional(), status: import_zod.z.enum(["PENDING", "APPROVED", "REJECTED"]).optional() }), req.query);
  const where = { ...q.treasuryId && { treasuryId: q.treasuryId }, ...q.status && { status: q.status } };
  const [items, total, ts] = await Promise.all([import_prisma.prisma.cashCount.findMany({ where, orderBy: { createdAt: "desc" }, ...(0, import_http.paginate)(q) }), import_prisma.prisma.cashCount.count({ where }), import_prisma.prisma.treasury.findMany({ select: { id: true, name: true } })]);
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: items.flatMap((i) => [i.countedById, i.approvedById]).filter(Boolean) } }, select: { id: true, fullName: true } });
  const name = (id) => users.find((u) => u.id === id)?.fullName ?? null;
  res.json((0, import_http.paged)(items.map((c) => ({ ...c, date: (0, import_dates.dateOnlyStr)(c.date), treasury: ts.find((t) => t.id === c.treasuryId)?.name, countedBy: name(c.countedById), approvedBy: name(c.approvedById) })), total, q));
}));
treasuryRouter.post("/cash-counts", (0, import_auth.requirePerm)("accounting.cash.count"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ treasuryId: import_zod.z.string().uuid(), date: day, isClose: import_zod.z.boolean().default(false), denominations: import_zod.z.record(import_zod.z.string(), import_zod.z.coerce.number().int().min(0).max(1e6)), reason: (0, import_http.nullableStr)(500) }), req.body);
  const c = await import_prisma.prisma.$transaction(async (tx) => {
    const t = await tx.treasury.findUnique({ where: { id: b.treasuryId } });
    if (!t || t.kind !== "CASH") throw (0, import_errors.badRequest)("\u0627\u0644\u062C\u0631\u062F \u0644\u0644\u0635\u0646\u0627\u062F\u064A\u0642 \u0627\u0644\u0646\u0642\u062F\u064A\u0629 \u0641\u0642\u0637");
    if (t.custodianId && t.custodianId !== req.ctx.userId && !(0, import_context.can)(req.ctx, "accounting.cash.approve")) throw (0, import_errors.forbidden)("\u0647\u0630\u0627 \u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0628\u0639\u0647\u062F\u0629 \u0645\u0648\u0638\u0641 \u0622\u062E\u0631");
    const counted = (0, import_money.r3)(Object.entries(b.denominations).reduce((s, [k, n]) => s.add((0, import_money.D)(k).mul(n)), (0, import_money.D)(0)));
    const book = await balanceOf(tx, t.accountId, (0, import_journal.dayOf)(b.date));
    const difference = counted.sub(book);
    if (!difference.eq(0) && !b.reason) throw (0, import_errors.badRequest)(`\u064A\u0648\u062C\u062F ${difference.gt(0) ? "\u0632\u064A\u0627\u062F\u0629" : "\u0639\u062C\u0632"} \u0628\u0642\u064A\u0645\u0629 ${difference.abs().toFixed(3)}\u061B \u0627\u0630\u0643\u0631 \u0627\u0644\u0633\u0628\u0628`);
    const created = await tx.cashCount.create({ data: { number: await (0, import_common.docNumber)(tx, "CC"), treasuryId: t.id, date: (0, import_journal.dayOf)(b.date), denominations: b.denominations, counted, book, difference, reason: b.reason, isClose: b.isClose, countedById: req.ctx.userId, status: difference.eq(0) ? "APPROVED" : "PENDING", ...difference.eq(0) && { approvedAt: /* @__PURE__ */ new Date() } } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "cash.count", entityType: "cash_count", entityId: created.id, summary: `${created.number} ${t.name}: \u0641\u0639\u0644\u064A ${counted.toFixed(3)} / \u062F\u0641\u062A\u0631\u064A ${book.toFixed(3)}` });
    return created;
  });
  res.status(201).json(c);
}));
treasuryRouter.post("/cash-counts/:id/decide", (0, import_auth.requirePerm)("accounting.cash.approve"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ approve: import_zod.z.boolean(), note: (0, import_http.nullableStr)(300) }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const c = await tx.cashCount.findUnique({ where: { id: req.params.id } });
    if (!c) throw (0, import_errors.notFound)();
    if (c.status !== "PENDING") throw (0, import_errors.badRequest)("\u062A\u0645 \u0627\u0644\u0628\u062A \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u062C\u0631\u062F");
    await tx.cashCount.update({ where: { id: c.id }, data: { status: b.approve ? "APPROVED" : "REJECTED", approvedById: req.ctx.userId, approvedAt: /* @__PURE__ */ new Date(), decisionNote: b.note } });
    if (b.approve) await (0, import_link.postDoc)(tx, "cash-count", c.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: b.approve ? "cash.count_approve" : "cash.count_reject", entityType: "cash_count", entityId: c.id, summary: `${c.number}: ${b.approve ? "\u0627\u0639\u062A\u0645\u0627\u062F" : "\u0631\u0641\u0636"} \u0641\u0631\u0642 ${(0, import_money.D)(c.difference).toFixed(3)}` });
  });
  res.json({ ok: true });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DENOMS,
  balanceOf,
  createTransfer,
  issueVoucher,
  transferBody,
  treasuryRouter,
  voucherBody,
  voucherInput
});
