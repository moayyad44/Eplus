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
var cheques_exports = {};
__export(cheques_exports, {
  chequesRouter: () => chequesRouter,
  createChequeForVoucher: () => createChequeForVoucher
});
module.exports = __toCommonJS(cheques_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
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
var import_docs = require("./docs");
var import_common = require("./common");
const chequesRouter = (0, import_express.Router)();
const day = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
const HOLD = ["RECEIVED", "IN_SAFE", "READY"];
const NEXT = {
  IN: {
    RECEIVED: ["IN_SAFE", "READY", "CANCELLED", "RETURNED_TO_OWNER", "REPLACED"],
    IN_SAFE: ["READY", "CANCELLED", "RETURNED_TO_OWNER", "REPLACED"],
    READY: ["IN_SAFE", "CANCELLED", "RETURNED_TO_OWNER", "REPLACED"],
    UNDER_COLLECTION: ["COLLECTED", "BOUNCED"],
    COLLECTED: ["BOUNCED"],
    BOUNCED: ["REPLACED", "RETURNED_TO_OWNER"]
  },
  OUT: {
    ISSUED: ["DELIVERED", "DUE", "CLEARED", "CANCELLED", "STOPPED", "REPLACED"],
    DELIVERED: ["DUE", "CLEARED", "STOPPED", "CANCELLED", "BOUNCED", "REPLACED"],
    DUE: ["CLEARED", "STOPPED", "BOUNCED", "REPLACED"]
  }
};
async function createChequeForVoucher(tx, ctx, v, c) {
  const direction = v.kind === "RECEIPT" ? "IN" : "OUT";
  if (await tx.cheque.findUnique({ where: { direction_bankName_number: { direction, bankName: c.bankName, number: c.number } } })) throw (0, import_errors.conflict)(`\u0627\u0644\u0634\u064A\u0643 \u0631\u0642\u0645 ${c.number} \u0639\u0644\u0649 ${c.bankName} \u0645\u0633\u062C\u0644 \u0645\u0633\u0628\u0642\u0627\u064B`);
  const status = direction === "IN" ? "RECEIVED" : "ISSUED";
  const ch = await tx.cheque.create({
    data: {
      ref: await (0, import_common.docNumber)(tx, "CHQ"),
      direction,
      number: c.number,
      bankName: c.bankName,
      drawer: c.drawer || v.partyName,
      counterparty: v.partyName,
      accountNumber: c.accountNumber,
      issueDate: c.issueDate ? (0, import_journal.dayOf)(c.issueDate) : null,
      dueDate: (0, import_journal.dayOf)(c.dueDate),
      amount: (0, import_money.r3)(c.amount),
      reason: v.purpose,
      reference: v.reference,
      treasuryId: direction === "OUT" ? v.treasuryId : null,
      counterAccountId: v.counterAccountId,
      status,
      voucherId: v.id,
      createdById: ctx.userId
    }
  });
  await tx.chequeEvent.create({ data: { chequeId: ch.id, toStatus: status, date: v.date, note: `${v.kind === "RECEIPT" ? "\u0627\u0633\u062A\u0644\u0627\u0645 \u0645\u0639 \u0633\u0646\u062F \u0627\u0644\u0642\u0628\u0636" : "\u0625\u0635\u062F\u0627\u0631 \u0645\u0639 \u0633\u0646\u062F \u0627\u0644\u0635\u0631\u0641"} ${v.number}`, userId: ctx.userId } });
  return ch;
}
async function move(tx, ctx, id, to, b) {
  await tx.$queryRaw`SELECT id FROM acc_cheques WHERE id = ${id} FOR UPDATE`;
  const c = await tx.cheque.findUnique({ where: { id } });
  if (!c) throw (0, import_errors.notFound)("\u0627\u0644\u0634\u064A\u0643 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const deposit = to === "UNDER_COLLECTION";
  const allowed = deposit ? c.direction === "IN" && HOLD.includes(c.status) : NEXT[c.direction][c.status]?.includes(to);
  if (!allowed) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u0646\u0642\u0644 \u0627\u0644\u0634\u064A\u0643 ${c.number} \u0645\u0646 \xAB${c.status}\xBB \u0625\u0644\u0649 \xAB${to}\xBB`);
  if (to === "COLLECTED" && !c.treasuryId && !b.treasuryId) throw (0, import_errors.badRequest)("\u062D\u062F\u062F \u0627\u0644\u0628\u0646\u0643 \u0627\u0644\u0630\u064A \u062D\u064F\u0635\u0651\u0644 \u0641\u064A\u0647 \u0627\u0644\u0634\u064A\u0643");
  if (to === "BOUNCED" && b.fee && !(b.treasuryId ?? c.treasuryId)) throw (0, import_errors.badRequest)("\u062D\u062F\u062F \u0627\u0644\u0628\u0646\u0643 \u0627\u0644\u0630\u064A \u062E\u0635\u0645 \u0631\u0633\u0648\u0645 \u0627\u0644\u0627\u0631\u062A\u062C\u0627\u0639");
  const ev = await tx.chequeEvent.create({ data: { chequeId: c.id, fromStatus: c.status, toStatus: to, date: (0, import_journal.dayOf)(b.date), treasuryId: b.treasuryId ?? c.treasuryId, fee: b.fee ?? 0, note: b.note, userId: ctx.userId } });
  await tx.cheque.update({ where: { id: c.id }, data: { status: to, ...b.treasuryId && { treasuryId: b.treasuryId }, ...b.depositId && { depositId: b.depositId }, ...b.fee && { fees: { increment: b.fee } } } });
  await (0, import_link.postDoc)(tx, "cheque-event", ev.id);
  await (0, import_audit.audit)(tx, ctx, { action: "cheque.status", entityType: "cheque", entityId: c.id, summary: `\u0634\u064A\u0643 ${c.number} (${c.bankName}): ${c.status} \u2192 ${to}${b.note ? ` \u2014 ${b.note}` : ""}` });
  return ev;
}
chequesRouter.get("/cheques", (0, import_auth.requireAnyPerm)("accounting.cheques.view", "accounting.cheques.manage"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({ direction: import_zod.z.nativeEnum(import_client.ChequeDirection).optional(), status: import_zod.z.string().optional(), dueFrom: day.optional(), dueTo: day.optional(), alert: import_zod.z.enum(["due", "overdue", "collecting", "bounced"]).optional() }), req.query);
  const cfg = await (0, import_settings.getSetting)("accounting");
  const today = (0, import_journal.dayOf)((/* @__PURE__ */ new Date()).toLocaleDateString("en-CA"));
  const statuses = q.status ? q.status.split(",") : void 0;
  const alert = q.alert === "due" ? { OR: [{ direction: "IN", status: { in: HOLD } }, { direction: "OUT", status: { in: ["ISSUED", "DELIVERED", "DUE"] } }], dueDate: { gte: today, lte: (0, import_dates.addDays)(today, cfg.chequeDueDays) } } : q.alert === "overdue" ? { OR: [{ direction: "IN", status: { in: HOLD } }, { direction: "OUT", status: { in: ["ISSUED", "DELIVERED", "DUE"] } }], dueDate: { lt: today } } : q.alert === "collecting" ? { status: "UNDER_COLLECTION", updatedAt: { lt: (0, import_dates.addDays)(/* @__PURE__ */ new Date(), -cfg.collectionLateDays) } } : q.alert === "bounced" ? { status: "BOUNCED" } : {};
  const where = {
    ...alert,
    ...q.direction && { direction: q.direction },
    ...statuses && { status: { in: statuses } },
    ...(q.dueFrom || q.dueTo) && { dueDate: { ...q.dueFrom && { gte: (0, import_journal.dayOf)(q.dueFrom) }, ...q.dueTo && { lte: (0, import_journal.dayOf)(q.dueTo) } } },
    ...q.q && { OR: [{ number: { contains: q.q, mode: "insensitive" } }, { counterparty: { contains: q.q, mode: "insensitive" } }, { drawer: { contains: q.q, mode: "insensitive" } }, { bankName: { contains: q.q, mode: "insensitive" } }, { ref: { contains: q.q, mode: "insensitive" } }] }
  };
  const [items, total, sum, byStatus] = await Promise.all([
    import_prisma.prisma.cheque.findMany({ where, orderBy: [{ dueDate: "asc" }], ...(0, import_http.paginate)(q) }),
    import_prisma.prisma.cheque.count({ where }),
    import_prisma.prisma.cheque.aggregate({ where, _sum: { amount: true } }),
    import_prisma.prisma.cheque.groupBy({ by: ["direction", "status"], _sum: { amount: true }, _count: true })
  ]);
  res.json({ ...(0, import_http.paged)(items.map((c) => ({ ...c, dueDate: (0, import_dates.dateOnlyStr)(c.dueDate), issueDate: c.issueDate && (0, import_dates.dateOnlyStr)(c.issueDate), next: c.direction === "IN" && HOLD.includes(c.status) ? [...NEXT.IN[c.status] ?? []] : NEXT[c.direction][c.status] ?? [] })), total, q), totalAmount: sum._sum.amount ?? 0, byStatus: byStatus.map((s) => ({ direction: s.direction, status: s.status, count: s._count, amount: (0, import_money.D)(s._sum.amount).toNumber() })) });
}));
chequesRouter.get("/cheques/:id", (0, import_auth.requireAnyPerm)("accounting.cheques.view", "accounting.cheques.manage"), (0, import_http.ah)(async (req, res) => {
  const c = await import_prisma.prisma.cheque.findUnique({ where: { id: req.params.id }, include: { events: { orderBy: { createdAt: "asc" } } } });
  if (!c) throw (0, import_errors.notFound)("\u0627\u0644\u0634\u064A\u0643 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const [voucher, entries, users] = await Promise.all([
    c.voucherId ? import_prisma.prisma.voucher.findUnique({ where: { id: c.voucherId }, select: { id: true, number: true } }) : null,
    import_prisma.prisma.journalEntry.findMany({ where: { OR: [{ sourceKey: { in: c.events.map((e) => `cheque-event:${e.id}`) } }] }, select: { id: true, number: true, sourceKey: true, status: true } }),
    import_prisma.prisma.user.findMany({ where: { id: { in: c.events.map((e) => e.userId).filter(Boolean) } }, select: { id: true, fullName: true } })
  ]);
  res.json({
    ...c,
    dueDate: (0, import_dates.dateOnlyStr)(c.dueDate),
    issueDate: c.issueDate && (0, import_dates.dateOnlyStr)(c.issueDate),
    voucher,
    next: c.direction === "IN" && HOLD.includes(c.status) ? NEXT.IN[c.status] : NEXT[c.direction][c.status] ?? [],
    events: c.events.map((e) => ({ ...e, date: (0, import_dates.dateOnlyStr)(e.date), user: users.find((u) => u.id === e.userId)?.fullName ?? null, entry: entries.find((x) => x.sourceKey === `cheque-event:${e.id}`) ?? null }))
  });
}));
chequesRouter.post("/cheques/:id/status", (0, import_auth.requirePerm)("accounting.cheques.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ to: import_zod.z.nativeEnum(import_client.ChequeStatus), date: day, treasuryId: import_zod.z.string().uuid().nullable().optional(), fee: import_zod.z.coerce.number().min(0).default(0), note: (0, import_http.nullableStr)(300) }), req.body);
  if (b.to === "UNDER_COLLECTION") throw (0, import_errors.badRequest)("\u0627\u0644\u0625\u064A\u062F\u0627\u0639 \u064A\u0643\u0648\u0646 \u0645\u0646 \xAB\u0625\u064A\u062F\u0627\u0639 \u0634\u064A\u0643\u0627\u062A\xBB");
  if (["BOUNCED", "CANCELLED", "STOPPED", "RETURNED_TO_OWNER"].includes(b.to) && !b.note) throw (0, import_errors.badRequest)("\u0627\u0630\u0643\u0631 \u0627\u0644\u0633\u0628\u0628");
  await import_prisma.prisma.$transaction((tx) => move(tx, req.ctx, req.params.id, b.to, b));
  res.json({ ok: true });
}));
class Preview {
  constructor(value) {
    this.value = value;
  }
  value;
}
chequesRouter.post("/cheques/:id/preview", (0, import_auth.requirePerm)("accounting.cheques.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ to: import_zod.z.nativeEnum(import_client.ChequeStatus), date: day, treasuryId: import_zod.z.string().uuid().nullable().optional(), fee: import_zod.z.coerce.number().min(0).default(0) }), req.body);
  try {
    await import_prisma.prisma.$transaction(async (tx) => {
      const c = await tx.cheque.findUnique({ where: { id: req.params.id } });
      if (!c) throw (0, import_errors.notFound)("\u0627\u0644\u0634\u064A\u0643 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      const ev = await tx.chequeEvent.create({ data: { chequeId: c.id, fromStatus: c.status, toStatus: b.to, date: (0, import_journal.dayOf)(b.date), treasuryId: b.treasuryId ?? c.treasuryId, fee: b.fee, userId: req.ctx.userId } });
      if (b.treasuryId) await tx.cheque.update({ where: { id: c.id }, data: { treasuryId: b.treasuryId } });
      let plan;
      try {
        plan = await (0, import_docs.planDoc)(tx, "cheque-event", ev.id, await (0, import_link.loadMapping)(tx));
      } catch (e) {
        throw new Preview({ error: e.message });
      }
      if (plan.do !== "post") throw new Preview({ lines: [], note: plan.do === "skip" ? plan.note : plan.why });
      const accs = await tx.account.findMany({ where: { id: { in: plan.lines.map((l) => l.accountId) } }, select: { id: true, code: true, name: true } });
      throw new Preview({ lines: plan.lines.map((l) => {
        const a = accs.find((x) => x.id === l.accountId);
        return { code: a?.code ?? "", name: a?.name ?? "", debit: Number(l.debit), credit: Number(l.credit) };
      }) });
    });
  } catch (e) {
    if (e instanceof Preview) return void res.json(e.value);
    throw e;
  }
}));
chequesRouter.post("/cheques/deposits", (0, import_auth.requirePerm)("accounting.cheques.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ date: day, treasuryId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A"), chequeIds: import_zod.z.array(import_zod.z.string().uuid()).min(1, "\u0627\u062E\u062A\u0631 \u0627\u0644\u0634\u064A\u0643\u0627\u062A").max(500), slipNumber: (0, import_http.nullableStr)(60), reference: (0, import_http.nullableStr)(100), notes: (0, import_http.nullableStr)(500) }), req.body);
  const d = await import_prisma.prisma.$transaction(async (tx) => {
    const bank = await tx.treasury.findUnique({ where: { id: b.treasuryId } });
    if (!bank || bank.kind !== "BANK") throw (0, import_errors.badRequest)("\u0627\u0644\u0625\u064A\u062F\u0627\u0639 \u064A\u0643\u0648\u0646 \u0641\u064A \u062D\u0633\u0627\u0628 \u0628\u0646\u0643\u064A");
    const cs = await tx.cheque.findMany({ where: { id: { in: b.chequeIds } } });
    const total = cs.reduce((t, c) => t.add(c.amount), (0, import_money.D)(0));
    const dep = await tx.chequeDeposit.create({ data: { number: await (0, import_common.docNumber)(tx, "CD"), date: (0, import_journal.dayOf)(b.date), treasuryId: b.treasuryId, slipNumber: b.slipNumber, reference: b.reference, notes: b.notes, total, createdById: req.ctx.userId } });
    for (const id of b.chequeIds) await move(tx, req.ctx, id, "UNDER_COLLECTION", { date: b.date, treasuryId: b.treasuryId, depositId: dep.id, note: `\u0625\u064A\u062F\u0627\u0639 ${dep.number}${b.slipNumber ? ` \u2014 \u0625\u064A\u0635\u0627\u0644 ${b.slipNumber}` : ""}` });
    return dep;
  });
  res.status(201).json(d);
}));
chequesRouter.get("/cheques-deposits", (0, import_auth.requireAnyPerm)("accounting.cheques.view", "accounting.cheques.manage"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery, req.query);
  const [items, total, ts] = await Promise.all([import_prisma.prisma.chequeDeposit.findMany({ orderBy: { date: "desc" }, ...(0, import_http.paginate)(q) }), import_prisma.prisma.chequeDeposit.count(), import_prisma.prisma.treasury.findMany({ select: { id: true, name: true } })]);
  const cheques = await import_prisma.prisma.cheque.findMany({ where: { depositId: { in: items.map((i) => i.id) } }, select: { id: true, depositId: true, number: true, amount: true, status: true, drawer: true } });
  res.json((0, import_http.paged)(items.map((d) => ({ ...d, date: (0, import_dates.dateOnlyStr)(d.date), treasury: ts.find((t) => t.id === d.treasuryId)?.name, cheques: cheques.filter((c) => c.depositId === d.id) })), total, q));
}));
chequesRouter.get("/cheque-counts", (0, import_auth.requireAnyPerm)("accounting.cheques.view", "accounting.cheques.manage"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery, req.query);
  const [items, total] = await Promise.all([import_prisma.prisma.chequeCount.findMany({ orderBy: { createdAt: "desc" }, ...(0, import_http.paginate)(q) }), import_prisma.prisma.chequeCount.count()]);
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: items.flatMap((i) => [i.countedById, i.approvedById]).filter(Boolean) } }, select: { id: true, fullName: true } });
  res.json((0, import_http.paged)(items.map((c) => ({ ...c, date: (0, import_dates.dateOnlyStr)(c.date), countedBy: users.find((u) => u.id === c.countedById)?.fullName, approvedBy: users.find((u) => u.id === c.approvedById)?.fullName })), total, q));
}));
chequesRouter.get("/cheque-counts/expected", (0, import_auth.requirePerm)("accounting.cheques.manage"), (0, import_http.ah)(async (_req, res) => {
  const cs = await import_prisma.prisma.cheque.findMany({ where: { direction: "IN", status: { in: HOLD } }, orderBy: { dueDate: "asc" } });
  res.json(cs.map((c) => ({ ...c, dueDate: (0, import_dates.dateOnlyStr)(c.dueDate) })));
}));
chequesRouter.post("/cheque-counts", (0, import_auth.requirePerm)("accounting.cheques.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({
    date: day,
    notes: (0, import_http.nullableStr)(500),
    lines: import_zod.z.array(import_zod.z.object({ chequeId: import_zod.z.string().uuid(), result: import_zod.z.enum(["FOUND", "MISSING"]), note: (0, import_http.nullableStr)(300) })).max(2e3),
    extra: import_zod.z.array(import_zod.z.object({ number: import_zod.z.string().trim().min(1), bankName: (0, import_http.nullableStr)(100), amount: import_zod.z.coerce.number().min(0), note: (0, import_http.nullableStr)(300) })).max(200).default([])
  }), req.body);
  const expected = await import_prisma.prisma.cheque.findMany({ where: { direction: "IN", status: { in: HOLD } } });
  const missing = expected.filter((c2) => !b.lines.some((l) => l.chequeId === c2.id));
  if (missing.length) throw (0, import_errors.badRequest)(`\u0644\u0645 \u064A\u064F\u062D\u062F\u064E\u0651\u062F \u0648\u0636\u0639 ${missing.length} \u0634\u064A\u0643 \u0645\u0646 \u0627\u0644\u0634\u064A\u0643\u0627\u062A \u0627\u0644\u0645\u062A\u0648\u0642\u0639 \u0648\u062C\u0648\u062F\u0647\u0627`);
  const diff = b.lines.some((l) => l.result === "MISSING") || b.extra.length > 0;
  const lines = b.lines.map((l) => {
    const c2 = expected.find((x) => x.id === l.chequeId);
    return { ...l, number: c2?.number, bankName: c2?.bankName, amount: c2 ? (0, import_money.D)(c2.amount).toNumber() : 0, drawer: c2?.drawer };
  });
  const c = await import_prisma.prisma.$transaction(async (tx) => {
    const created = await tx.chequeCount.create({ data: { number: await (0, import_common.docNumber)(tx, "CQC"), date: (0, import_journal.dayOf)(b.date), lines, extra: b.extra, notes: b.notes, countedById: req.ctx.userId, status: diff ? "PENDING" : "APPROVED", ...!diff && { approvedAt: /* @__PURE__ */ new Date() } } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "cheque.count", entityType: "cheque_count", entityId: created.id, summary: `${created.number}: ${lines.filter((l) => l.result === "FOUND").length} \u0645\u0648\u062C\u0648\u062F\u060C ${lines.filter((l) => l.result === "MISSING").length} \u0645\u0641\u0642\u0648\u062F\u060C ${b.extra.length} \u063A\u064A\u0631 \u0645\u0633\u062C\u0644` });
    return created;
  });
  res.status(201).json(c);
}));
chequesRouter.post("/cheque-counts/:id/approve", (0, import_auth.requirePerm)("accounting.cash.approve"), (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction(async (tx) => {
    const c = await tx.chequeCount.findUnique({ where: { id: req.params.id } });
    if (!c || c.status !== "PENDING") throw (0, import_errors.badRequest)("\u0627\u0644\u062C\u0631\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0623\u0648 \u0645\u0639\u062A\u0645\u062F");
    await tx.chequeCount.update({ where: { id: c.id }, data: { status: "APPROVED", approvedById: req.ctx.userId, approvedAt: /* @__PURE__ */ new Date() } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "cheque.count_approve", entityType: "cheque_count", entityId: c.id, summary: `\u0627\u0639\u062A\u0645\u0627\u062F ${c.number}` });
  });
  res.json({ ok: true });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  chequesRouter,
  createChequeForVoucher
});
