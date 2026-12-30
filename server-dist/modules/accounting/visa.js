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
var visa_exports = {};
__export(visa_exports, {
  cardMethodIds: () => cardMethodIds,
  syncCardPayments: () => syncCardPayments,
  trackVisa: () => trackVisa,
  visaRouter: () => visaRouter
});
module.exports = __toCommonJS(visa_exports);
var import_express = require("express");
var import_multer = __toESM(require("multer"));
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_settings = require("../../lib/settings");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_journal = require("./journal");
var import_link = require("./link");
var import_common = require("./common");
var import_xlsx = require("./xlsx");
const visaRouter = (0, import_express.Router)();
async function cardMethodIds(db = import_prisma.prisma) {
  const cfg = await (0, import_settings.getSetting)("accounting", db);
  const clearing = cfg.accountMap.VISA_CLEARING ?? (await db.account.findFirst({ where: { systemKey: "VISA_CLEARING" }, select: { id: true } }))?.id;
  const methods = await db.paymentMethod.findMany({ select: { id: true, code: true } });
  return methods.filter((m) => m.code === "VISA" || clearing && cfg.methodAccounts[m.id] === clearing).map((m) => m.id);
}
async function syncCardPayments() {
  const cfg = await (0, import_settings.getSetting)("accounting");
  if (!cfg.startDate) return 0;
  const ids = await cardMethodIds();
  const missing = await import_prisma.prisma.payment.findMany({ where: { methodId: { in: ids }, paidAt: { gte: /* @__PURE__ */ new Date(`${cfg.startDate}T00:00:00`) }, NOT: { id: { in: (await import_prisma.prisma.visaTransaction.findMany({ where: { sourceType: "payment" }, select: { sourceId: true } })).map((t) => t.sourceId) } } }, select: { id: true } });
  for (const p of missing) await import_prisma.prisma.$transaction((tx) => trackVisa(tx, "payment", p.id));
  return missing.length;
}
async function trackVisa(tx, sourceType, id) {
  const existing = await tx.visaTransaction.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId: id } } });
  let data = null;
  if (sourceType === "payment") {
    const p = await tx.payment.findUnique({ where: { id }, include: { method: true, invoice: { select: { invoiceNumber: true } }, patient: { select: { fullName: true } } } });
    if (p && (await cardMethodIds(tx)).includes(p.methodId)) {
      const by = p.receivedById ? (await tx.user.findUnique({ where: { id: p.receivedById }, select: { fullName: true } }))?.fullName ?? null : null;
      data = { date: p.paidAt, amount: (0, import_money.D)(p.amount), posReference: p.reference, invoiceNumber: p.invoice.invoiceNumber, patientName: p.patient.fullName, recordedBy: by, status: p.voidedAt ? "CANCELLED" : p.type === "REFUND" ? "REFUNDED" : "PENDING" };
    }
  } else {
    const v = await tx.voucher.findUnique({ where: { id } });
    if (v && v.method === "VISA" && v.kind === "RECEIPT") data = { date: v.date, amount: (0, import_money.D)(v.amount), posReference: v.reference, invoiceNumber: v.reference, patientName: v.partyName, recordedBy: null, status: v.status === "CANCELLED" ? "CANCELLED" : "PENDING" };
  }
  if (!data) {
    if (existing && (0, import_money.D)(existing.settled).eq(0)) await tx.visaTransaction.delete({ where: { id: existing.id } });
    else if (existing) await tx.visaTransaction.update({ where: { id: existing.id }, data: { status: "REVIEW", notes: "\u062A\u063A\u064A\u0631\u062A \u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639 \u0628\u0639\u062F \u0627\u0644\u062A\u0633\u0648\u064A\u0629" } });
    return;
  }
  const t = existing ? await tx.visaTransaction.update({ where: { id: existing.id }, data: { ...data, status: existing.status === "REVIEW" ? "REVIEW" : data.status } }) : await tx.visaTransaction.create({ data: { ...data, sourceType, sourceId: id } });
  if (["CANCELLED", "REFUNDED"].includes(data.status) && (0, import_money.D)(t.settled).gt(0)) await tx.visaTransaction.update({ where: { id: t.id }, data: { status: "REVIEW", notes: "\u0623\u064F\u0644\u063A\u064A\u062A \u0623\u0648 \u0627\u0633\u062A\u064F\u0631\u062F\u062A \u0628\u0639\u062F \u0625\u062F\u0631\u0627\u062C\u0647\u0627 \u0641\u064A \u062A\u0633\u0648\u064A\u0629" } });
  else if (data.status === "PENDING") await recompute(tx, t.id);
}
async function recompute(tx, id) {
  const t = await tx.visaTransaction.findUniqueOrThrow({ where: { id } });
  const s = await tx.visaSettlementLine.aggregate({ where: { transactionId: id, settlement: { status: "ACTIVE" } }, _sum: { amount: true } });
  const settled = (0, import_money.D)(s._sum.amount);
  const status = ["CANCELLED", "REFUNDED", "REVIEW"].includes(t.status) ? t.status : settled.eq(0) ? "PENDING" : settled.lt(t.amount) ? "PARTIAL" : "SETTLED";
  await tx.visaTransaction.update({ where: { id }, data: { settled, status } });
}
const day = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
visaRouter.get("/visa/summary", (0, import_auth.requireAnyPerm)("accounting.visa.manage", "accounting.reports.view"), (0, import_http.ah)(async (_req, res) => {
  await syncCardPayments();
  const { visaLateDays } = await (0, import_settings.getSetting)("accounting");
  const late = (0, import_dates.addDays)(/* @__PURE__ */ new Date(), -visaLateDays);
  const [open, lateAgg, settlements, review, cancelled] = await Promise.all([
    import_prisma.prisma.visaTransaction.aggregate({ where: { status: { in: ["PENDING", "PARTIAL"] } }, _sum: { amount: true, settled: true }, _count: true }),
    import_prisma.prisma.visaTransaction.aggregate({ where: { status: { in: ["PENDING", "PARTIAL"] }, date: { lt: late } }, _sum: { amount: true, settled: true }, _count: true }),
    import_prisma.prisma.visaSettlement.aggregate({ where: { status: "ACTIVE" }, _sum: { gross: true, fee: true, net: true }, _count: true }),
    import_prisma.prisma.visaTransaction.count({ where: { status: "REVIEW" } }),
    import_prisma.prisma.visaTransaction.aggregate({ where: { status: { in: ["CANCELLED", "REFUNDED"] } }, _sum: { amount: true }, _count: true })
  ]);
  res.json({
    notReached: (0, import_money.D)(open._sum.amount).sub((0, import_money.D)(open._sum.settled)).toNumber(),
    notReachedCount: open._count,
    late: (0, import_money.D)(lateAgg._sum.amount).sub((0, import_money.D)(lateAgg._sum.settled)).toNumber(),
    lateCount: lateAgg._count,
    lateDays: visaLateDays,
    reached: (0, import_money.D)(settlements._sum.net).toNumber(),
    settledGross: (0, import_money.D)(settlements._sum.gross).toNumber(),
    fees: (0, import_money.D)(settlements._sum.fee).toNumber(),
    settlements: settlements._count,
    review,
    cancelledOrRefunded: (0, import_money.D)(cancelled._sum.amount).toNumber()
  });
}));
visaRouter.get("/visa/transactions", (0, import_auth.requireAnyPerm)("accounting.visa.manage", "accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({ status: import_zod.z.string().optional(), from: day.optional(), to: day.optional(), late: import_zod.z.enum(["true"]).optional() }), req.query);
  const { visaLateDays } = await (0, import_settings.getSetting)("accounting");
  const statuses = q.status ? q.status.split(",") : void 0;
  const where = {
    ...statuses && { status: { in: statuses } },
    ...(q.from || q.to) && { date: { ...q.from && { gte: /* @__PURE__ */ new Date(`${q.from}T00:00:00`) }, ...q.to && { lte: /* @__PURE__ */ new Date(`${q.to}T23:59:59.999`) } } },
    ...q.late && { status: { in: ["PENDING", "PARTIAL"] }, date: { lt: (0, import_dates.addDays)(/* @__PURE__ */ new Date(), -visaLateDays) } },
    ...q.q && { OR: [{ posReference: { contains: q.q, mode: "insensitive" } }, { invoiceNumber: { contains: q.q, mode: "insensitive" } }, { patientName: { contains: q.q, mode: "insensitive" } }] }
  };
  const [items, total, sum] = await Promise.all([
    import_prisma.prisma.visaTransaction.findMany({ where, orderBy: { date: "desc" }, ...(0, import_http.paginate)(q), include: { lines: { include: { settlement: { select: { id: true, number: true, date: true, status: true } } } } } }),
    import_prisma.prisma.visaTransaction.count({ where }),
    import_prisma.prisma.visaTransaction.aggregate({ where, _sum: { amount: true, settled: true } })
  ]);
  const now = Date.now();
  res.json({ ...(0, import_http.paged)(items.map((t) => ({ ...t, remaining: (0, import_money.D)(t.amount).sub(t.settled).toNumber(), ageDays: Math.floor((now - t.date.getTime()) / 864e5), late: ["PENDING", "PARTIAL"].includes(t.status) && now - t.date.getTime() > visaLateDays * 864e5 })), total, q), totalAmount: sum._sum.amount ?? 0, totalSettled: sum._sum.settled ?? 0 });
}));
visaRouter.post("/visa/transactions/:id/review", (0, import_auth.requirePerm)("accounting.visa.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ review: import_zod.z.boolean(), note: (0, import_http.nullableStr)(300) }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const t = await tx.visaTransaction.findUnique({ where: { id: req.params.id } });
    if (!t) throw (0, import_errors.notFound)();
    await tx.visaTransaction.update({ where: { id: t.id }, data: { status: b.review ? "REVIEW" : "PENDING", notes: b.note ?? t.notes } });
    if (!b.review) await recompute(tx, t.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "visa.review", entityType: "visa_transaction", entityId: t.id, summary: `${b.review ? "\u062A\u062D\u062A\u0627\u062C \u0645\u0631\u0627\u062C\u0639\u0629" : "\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629"}: ${t.posReference ?? ""} ${(0, import_money.D)(t.amount).toFixed(3)}${b.note ? ` \u2014 ${b.note}` : ""}` });
  });
  res.json({ ok: true });
}));
visaRouter.get("/visa/settlements", (0, import_auth.requireAnyPerm)("accounting.visa.manage", "accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery, req.query);
  const [items, total, ts] = await Promise.all([import_prisma.prisma.visaSettlement.findMany({ orderBy: { date: "desc" }, ...(0, import_http.paginate)(q), include: { _count: { select: { lines: true } } } }), import_prisma.prisma.visaSettlement.count(), import_prisma.prisma.treasury.findMany({ select: { id: true, name: true } })]);
  res.json((0, import_http.paged)(items.map((s) => ({ ...s, date: (0, import_dates.dateOnlyStr)(s.date), treasury: ts.find((t) => t.id === s.treasuryId)?.name })), total, q));
}));
visaRouter.get("/visa/settlements/:id", (0, import_auth.requireAnyPerm)("accounting.visa.manage", "accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const s = await import_prisma.prisma.visaSettlement.findUnique({ where: { id: req.params.id }, include: { lines: { include: { transaction: true } } } });
  if (!s) throw (0, import_errors.notFound)();
  const entry = await import_prisma.prisma.journalEntry.findUnique({ where: { sourceKey: `visa-settlement:${s.id}` }, select: { id: true, number: true, status: true } });
  res.json({ ...s, date: (0, import_dates.dateOnlyStr)(s.date), entry, treasury: await import_prisma.prisma.treasury.findUnique({ where: { id: s.treasuryId } }) });
}));
visaRouter.post("/visa/settlements", (0, import_auth.requirePerm)("accounting.visa.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({
    date: day,
    treasuryId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A"),
    fee: import_zod.z.coerce.number().min(0).default(0),
    reference: (0, import_http.nullableStr)(100),
    notes: (0, import_http.nullableStr)(500),
    lines: import_zod.z.array(import_zod.z.object({ transactionId: import_zod.z.string().uuid(), amount: import_zod.z.coerce.number().positive() })).min(1, "\u0627\u062E\u062A\u0631 \u0639\u0645\u0644\u064A\u0627\u062A \u0627\u0644\u0641\u064A\u0632\u0627 \u0627\u0644\u0645\u0634\u0645\u0648\u0644\u0629").max(2e3)
  }), req.body);
  const s = await import_prisma.prisma.$transaction(async (tx) => {
    const bank = await tx.treasury.findUnique({ where: { id: b.treasuryId } });
    if (!bank || bank.kind !== "BANK" || !bank.isActive) throw (0, import_errors.badRequest)("\u062A\u0633\u0648\u064A\u0629 \u0627\u0644\u0641\u064A\u0632\u0627 \u062A\u0635\u0644 \u0625\u0644\u0649 \u062D\u0633\u0627\u0628 \u0628\u0646\u0643\u064A");
    if (new Set(b.lines.map((l) => l.transactionId)).size !== b.lines.length) throw (0, import_errors.badRequest)("\u0639\u0645\u0644\u064A\u0629 \u0645\u0643\u0631\u0631\u0629 \u0641\u064A \u0627\u0644\u062A\u0633\u0648\u064A\u0629");
    for (const l of b.lines) {
      await tx.$queryRaw`SELECT id FROM acc_visa_transactions WHERE id = ${l.transactionId} FOR UPDATE`;
      const t = await tx.visaTransaction.findUnique({ where: { id: l.transactionId } });
      if (!t) throw (0, import_errors.badRequest)("\u0639\u0645\u0644\u064A\u0629 \u0641\u064A\u0632\u0627 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
      if (!["PENDING", "PARTIAL"].includes(t.status)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0639\u0645\u0644\u064A\u0629 ${t.posReference ?? ""} (${(0, import_money.D)(t.amount).toFixed(3)}) \u0644\u064A\u0633\u062A \u0642\u064A\u062F \u0627\u0644\u062A\u0633\u0648\u064A\u0629`);
      if ((0, import_money.D)(l.amount).gt((0, import_money.D)(t.amount).sub(t.settled))) throw (0, import_errors.badRequest)(`\u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u0633\u0648\u0651\u0649 \u0644\u0644\u0639\u0645\u0644\u064A\u0629 ${t.posReference ?? ""} \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0645\u062A\u0628\u0642\u064A ${(0, import_money.D)(t.amount).sub(t.settled).toFixed(3)}`);
    }
    const gross = (0, import_money.r3)(b.lines.reduce((t, l) => t.add(l.amount), (0, import_money.D)(0)));
    const fee = (0, import_money.r3)(b.fee);
    if (fee.gte(gross)) throw (0, import_errors.badRequest)("\u0627\u0644\u0639\u0645\u0648\u0644\u0629 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A");
    const created = await tx.visaSettlement.create({ data: { number: await (0, import_common.docNumber)(tx, "VS"), date: (0, import_journal.dayOf)(b.date), treasuryId: b.treasuryId, gross, fee, net: gross.sub(fee), reference: b.reference, notes: b.notes, createdById: req.ctx.userId, lines: { create: b.lines.map((l) => ({ transactionId: l.transactionId, amount: (0, import_money.r3)(l.amount) })) } } });
    for (const l of b.lines) await recompute(tx, l.transactionId);
    await (0, import_link.postDoc)(tx, "visa-settlement", created.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "visa.settlement", entityType: "visa_settlement", entityId: created.id, summary: `${created.number}: ${b.lines.length} \u0639\u0645\u0644\u064A\u0629 \u2014 \u0625\u062C\u0645\u0627\u0644\u064A ${gross.toFixed(3)}\u060C \u0639\u0645\u0648\u0644\u0629 ${fee.toFixed(3)}\u060C \u0635\u0627\u0641\u064A ${gross.sub(fee).toFixed(3)}` });
    return created;
  });
  res.status(201).json(s);
}));
visaRouter.put("/visa/settlements/:id", (0, import_auth.requirePerm)("accounting.visa.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ date: day, treasuryId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A"), fee: import_zod.z.coerce.number().min(0).default(0), reference: (0, import_http.nullableStr)(100), notes: (0, import_http.nullableStr)(500) }), req.body);
  const s = await import_prisma.prisma.$transaction(async (tx) => {
    const before = await tx.visaSettlement.findUnique({ where: { id: req.params.id } });
    if (!before || before.status !== "ACTIVE") throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0623\u0648 \u0645\u0644\u063A\u0627\u0629");
    const bank = await tx.treasury.findUnique({ where: { id: b.treasuryId } });
    if (!bank || bank.kind !== "BANK" || !bank.isActive) throw (0, import_errors.badRequest)("\u062A\u0633\u0648\u064A\u0629 \u0627\u0644\u0641\u064A\u0632\u0627 \u062A\u0635\u0644 \u0625\u0644\u0649 \u062D\u0633\u0627\u0628 \u0628\u0646\u0643\u064A");
    const fee = (0, import_money.r3)(b.fee);
    if (fee.gte(before.gross)) throw (0, import_errors.badRequest)("\u0627\u0644\u0639\u0645\u0648\u0644\u0629 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A");
    const after = await tx.visaSettlement.update({ where: { id: before.id }, data: { date: (0, import_journal.dayOf)(b.date), treasuryId: b.treasuryId, fee, net: (0, import_money.D)(before.gross).sub(fee), reference: b.reference, notes: b.notes } });
    await (0, import_link.postDoc)(tx, "visa-settlement", after.id);
    await (0, import_audit.audit)(tx, req.ctx, {
      action: "visa.settlement_edit",
      entityType: "visa_settlement",
      entityId: after.id,
      summary: `${after.number}: \u062A\u0639\u062F\u064A\u0644 \u2014 \u0639\u0645\u0648\u0644\u0629 ${(0, import_money.D)(before.fee).toFixed(3)} \u2190 ${fee.toFixed(3)}\u060C \u0635\u0627\u0641\u064A ${(0, import_money.D)(after.net).toFixed(3)}`,
      before: { date: (0, import_dates.dateOnlyStr)(before.date), treasuryId: before.treasuryId, fee: before.fee, reference: before.reference, notes: before.notes },
      after: { date: b.date, treasuryId: b.treasuryId, fee, reference: b.reference, notes: b.notes }
    });
    return after;
  });
  res.json(s);
}));
visaRouter.post("/visa/settlements/:id/cancel", (0, import_auth.requirePerm)("accounting.visa.manage"), (0, import_http.ah)(async (req, res) => {
  const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: (0, import_http.nullableStr)(300) }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const s = await tx.visaSettlement.findUnique({ where: { id: req.params.id }, include: { lines: true } });
    if (!s || s.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0633\u0648\u064A\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0623\u0648 \u0645\u0644\u063A\u0627\u0629");
    await tx.visaSettlement.update({ where: { id: s.id }, data: { status: "CANCELLED", notes: [s.notes, reason && `\u0623\u064F\u0644\u063A\u064A\u062A: ${reason}`].filter(Boolean).join(" \u2014 ") } });
    for (const l of s.lines) await recompute(tx, l.transactionId);
    await (0, import_link.postDoc)(tx, "visa-settlement", s.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "visa.settlement_cancel", entityType: "visa_settlement", entityId: s.id, summary: `${s.number}: \u0625\u0644\u063A\u0627\u0621${reason ? ` \u2014 ${reason}` : ""}` });
  });
  res.json({ ok: true });
}));
const upload = (0, import_multer.default)({ storage: import_multer.default.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
visaRouter.post("/visa/match", (0, import_auth.requirePerm)("accounting.visa.manage"), upload.single("file"), (0, import_http.ah)(async (req, res) => {
  if (!req.file || !/\.(xlsx|csv)$/i.test(req.file.originalname)) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0645\u0644\u0641 Excel (.xlsx) \u0623\u0648 CSV");
  const { sheets } = await (0, import_xlsx.readTable)(req.file.buffer, req.file.originalname);
  const rows = sheets[0]?.rows ?? [];
  const hi = rows.findIndex((r) => r.some((c) => /مبلغ|amount/i.test(String(c ?? ""))));
  if (hi < 0) throw (0, import_errors.badRequest)("\u0644\u0645 \u064A\u064F\u0639\u062B\u0631 \u0639\u0644\u0649 \u0639\u0645\u0648\u062F \xAB\u0627\u0644\u0645\u0628\u0644\u063A\xBB");
  const h = rows[hi].map((c) => String(c ?? ""));
  const col = (re) => h.findIndex((x) => re.test(x));
  const ci = { date: col(/تاريخ|date/i), amount: col(/مبلغ|amount/i), ref: col(/مرجع|رقم العملية|ref|rrn|auth/i), fee: col(/عمولة|fee|commission/i) };
  const open = await import_prisma.prisma.visaTransaction.findMany({ where: { status: { in: ["PENDING", "PARTIAL"] } } });
  const used = /* @__PURE__ */ new Set();
  const out = rows.slice(hi + 1).filter((r) => r.some((c) => c != null && c !== "")).map((r, i) => {
    const amount = (0, import_xlsx.toAmount)(r[ci.amount]);
    const ref = ci.ref >= 0 ? String(r[ci.ref] ?? "").trim() : "";
    const date = ci.date >= 0 ? String(r[ci.date] ?? "").slice(0, 10) : "";
    const fee = ci.fee >= 0 ? (0, import_xlsx.toAmount)(r[ci.fee]) : 0;
    const remaining = (t2) => (0, import_money.D)(t2.amount).sub(t2.settled).toNumber();
    let t = ref ? open.find((x) => !used.has(x.id) && x.posReference && x.posReference.trim() === ref) : void 0;
    let how = t ? "REFERENCE" : "NONE";
    if (!t && !Number.isNaN(amount)) {
      const d = date ? (/* @__PURE__ */ new Date(`${date}T12:00:00`)).getTime() : NaN;
      t = open.find((x) => !used.has(x.id) && Math.abs(remaining(x) - amount) < 5e-4 && (Number.isNaN(d) || Math.abs(x.date.getTime() - d) <= 3 * 864e5));
      if (t) how = "AMOUNT_DATE";
    }
    if (t) used.add(t.id);
    const diff = t ? Number((amount - remaining(t)).toFixed(3)) : null;
    return { line: hi + 2 + i, date, amount: Number.isNaN(amount) ? null : amount, reference: ref || null, fee, match: how, transactionId: t?.id ?? null, transaction: t ? { posReference: t.posReference, amount: (0, import_money.D)(t.amount).toNumber(), remaining: remaining(t), date: t.date, invoiceNumber: t.invoiceNumber, patientName: t.patientName } : null, status: !t ? "NOT_IN_SYSTEM" : diff ? "AMOUNT_DIFFERS" : "MATCHED", difference: diff };
  });
  const missing = open.filter((x) => !used.has(x.id)).map((x) => ({ id: x.id, date: x.date, amount: (0, import_money.D)(x.amount).toNumber(), remaining: (0, import_money.D)(x.amount).sub(x.settled).toNumber(), posReference: x.posReference, invoiceNumber: x.invoiceNumber, patientName: x.patientName }));
  res.json({ columns: h, rows: out, missingFromStatement: missing, totals: { lines: out.length, matched: out.filter((x) => x.status === "MATCHED").length, differs: out.filter((x) => x.status === "AMOUNT_DIFFERS").length, notInSystem: out.filter((x) => x.status === "NOT_IN_SYSTEM").length, fees: Number(out.reduce((s, x) => s + (x.fee || 0), 0).toFixed(3)) } });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  cardMethodIds,
  syncCardPayments,
  trackVisa,
  visaRouter
});
