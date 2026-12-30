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
var routes_exports = {};
__export(routes_exports, {
  ecoinRouter: () => ecoinRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_context = require("../../auth/context");
var import_dates = require("../../lib/dates");
var import_settings = require("../../lib/settings");
var import_notify = require("../../lib/notify");
var import_wallet = require("./wallet");
var import_core = require("../shiftx/core");
const ecoinRouter = (0, import_express.Router)();
const ymdStr = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
const TYPES = ["EARN", "EXPIRE", "PURCHASE", "SECURE", "ADJUST", "CLAWBACK", "REVERSAL"];
async function ensureOwnWallet(userId) {
  const u = await import_prisma.prisma.user.findUnique({ where: { id: userId }, select: { staffType: true } });
  if (u?.staffType !== "DOCTOR") throw (0, import_errors.forbidden)("\u0646\u0638\u0627\u0645 E Coin \u0645\u062E\u0635\u0635 \u0644\u0644\u0623\u0637\u0628\u0627\u0621 \u0641\u0642\u0637");
}
ecoinRouter.get("/me", (0, import_auth.requirePerm)("ecoin.use"), (0, import_http.ah)(async (req, res) => {
  await ensureOwnWallet(req.ctx.userId);
  const cfg = await (0, import_settings.getSetting)("ecoin");
  res.json({ ...await (0, import_wallet.walletSummary)(req.ctx.userId), enabled: cfg.enabled, securePrice: cfg.securePrice, expiryDays: cfg.expiryDays, penaltyWindowShifts: cfg.penaltyWindowShifts });
}));
ecoinRouter.get("/transactions", (0, import_auth.requireAnyPerm)("ecoin.use", "ecoin.view_all"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({ userId: import_zod.z.string().uuid().optional(), type: import_zod.z.enum(TYPES).optional(), from: ymdStr.optional(), to: ymdStr.optional() }), req.query);
  const all = (0, import_context.can)(req.ctx, "ecoin.view_all");
  if (!all) await ensureOwnWallet(req.ctx.userId);
  const userId = all ? q.userId : req.ctx.userId;
  const range = q.from || q.to ? (0, import_dates.rangeFromQuery)(q.from ?? q.to, q.to ?? q.from) : null;
  const where = { ...userId && { userId }, ...q.type && { type: q.type }, ...range && { createdAt: { gte: range.from, lte: range.to } } };
  const [items, total] = await Promise.all([
    import_prisma.prisma.eCoinTxn.findMany({ where, orderBy: { createdAt: "desc" }, ...(0, import_http.paginate)(q) }),
    import_prisma.prisma.eCoinTxn.count({ where })
  ]);
  const [invoices, slots, users, lots, reversed] = await Promise.all([
    import_prisma.prisma.invoice.findMany({ where: { id: { in: items.map((t) => t.invoiceId).filter(Boolean) } }, select: { id: true, invoiceNumber: true } }),
    import_prisma.prisma.shiftAssignment.findMany({ where: { id: { in: items.map((t) => t.assignmentId).filter(Boolean) } }, include: { shift: { select: { name: true } } } }),
    import_prisma.prisma.user.findMany({ where: { id: { in: [...new Set(items.flatMap((t) => [t.userId, t.createdById]).filter(Boolean))] } }, select: { id: true, fullName: true } }),
    import_prisma.prisma.eCoinLot.findMany({ where: { id: { in: items.map((t) => t.lotId).filter(Boolean) } }, select: { id: true, earnedAt: true, expiresAt: true } }),
    import_prisma.prisma.eCoinTxn.findMany({ where: { reversalOfId: { in: items.map((t) => t.id) } }, select: { reversalOfId: true, id: true } })
  ]);
  const nm = (id) => id ? users.find((u) => u.id === id)?.fullName ?? null : null;
  res.json((0, import_http.paged)(items.map((t) => {
    const s = slots.find((x) => x.id === t.assignmentId);
    const lot = lots.find((l) => l.id === t.lotId);
    return {
      ...t,
      user: nm(t.userId),
      by: nm(t.createdById),
      invoiceNumber: invoices.find((i) => i.id === t.invoiceId)?.invoiceNumber ?? null,
      slot: s ? { id: s.id, name: s.shift.name, date: (0, import_dates.dateOnlyStr)(s.date), startTime: s.startTime, endTime: s.endTime } : null,
      lot: lot ?? null,
      reversedBy: reversed.find((r) => r.reversalOfId === t.id)?.id ?? null
    };
  }), total, q));
}));
ecoinRouter.get("/wallets", (0, import_auth.requirePerm)("ecoin.view_all"), (0, import_http.ah)(async (_req, res) => {
  const doctors = await import_prisma.prisma.user.findMany({ where: { staffType: "DOCTOR", deletedAt: null }, select: { id: true, fullName: true, isActive: true }, orderBy: { fullName: "asc" } });
  const [wallets, sums, penalties] = await Promise.all([
    import_prisma.prisma.eCoinWallet.findMany({ where: { userId: { in: doctors.map((d) => d.id) } } }),
    import_prisma.prisma.eCoinTxn.groupBy({ by: ["userId", "type"], where: { userId: { in: doctors.map((d) => d.id) } }, _sum: { amount: true } }),
    import_prisma.prisma.eCoinPenalty.findMany({ where: { status: "ACTIVE" } })
  ]);
  const s = (u, t) => sums.find((x) => x.userId === u && x.type === t)?._sum.amount ?? 0;
  res.json(doctors.map((d) => ({
    ...d,
    balance: wallets.find((w) => w.userId === d.id)?.balance ?? 0,
    earned: s(d.id, "EARN"),
    spentPurchases: -s(d.id, "PURCHASE"),
    spentSecuring: -s(d.id, "SECURE"),
    expired: -s(d.id, "EXPIRE"),
    adjustments: s(d.id, "ADJUST"),
    clawedBack: -s(d.id, "CLAWBACK"),
    penalty: penalties.find((p) => p.userId === d.id) ?? null
  })));
}));
ecoinRouter.post("/adjust", (0, import_auth.requirePerm)("ecoin.adjust"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ userId: import_zod.z.string().uuid(), amount: import_zod.z.coerce.number().int().refine((n) => n !== 0, "\u0623\u062F\u062E\u0644 \u0639\u062F\u062F\u0627\u064B \u063A\u064A\u0631 \u0627\u0644\u0635\u0641\u0631").refine((n) => Math.abs(n) <= 1e3, "\u0627\u0644\u0639\u062F\u062F \u0643\u0628\u064A\u0631 \u062C\u062F\u0627\u064B"), reason: import_zod.z.string().trim().min(5, "\u0627\u0644\u0633\u0628\u0628 \u0625\u0644\u0632\u0627\u0645\u064A (5 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644)").max(300) }), req.body);
  const u = await import_prisma.prisma.user.findUnique({ where: { id: b.userId }, select: { fullName: true, staffType: true } });
  if (u?.staffType !== "DOCTOR") throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u062D\u0641\u0638\u0629 \u0644\u0644\u0623\u0637\u0628\u0627\u0621 \u0641\u0642\u0637");
  const txn = await import_prisma.prisma.$transaction(async (tx) => {
    const t = b.amount > 0 ? (await (0, import_wallet.credit)(tx, b.userId, b.amount, { source: "ADJUSTMENT" }, { type: "ADJUST", reason: b.reason, createdById: req.ctx.userId })).txn : await (0, import_wallet.debit)(tx, b.userId, -b.amount, { type: "ADJUST", reason: b.reason, createdById: req.ctx.userId });
    await (0, import_audit.audit)(tx, req.ctx, { action: "ecoin.adjust", entityType: "ecoin_wallet", entityId: b.userId, summary: `\u062A\u0639\u062F\u064A\u0644 \u064A\u062F\u0648\u064A \u0644\u0631\u0635\u064A\u062F ${u.fullName}: ${b.amount > 0 ? "+" : ""}${b.amount} E Coin \u2014 ${b.reason}`, before: { balance: t.balanceBefore }, after: { balance: t.balanceAfter, reason: b.reason } });
    await (0, import_notify.notifyUsers)([b.userId], { type: "ECOIN", title: `\u062A\u0639\u062F\u064A\u0644 \u0631\u0635\u064A\u062F E Coin: ${b.amount > 0 ? "+" : ""}${b.amount}`, body: b.reason, link: "/ecoin" }, tx);
    return t;
  });
  res.status(201).json(txn);
}));
ecoinRouter.post("/transactions/:id/reverse", (0, import_auth.requirePerm)("ecoin.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(5, "\u0627\u0644\u0633\u0628\u0628 \u0625\u0644\u0632\u0627\u0645\u064A (5 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644)").max(300) }), req.body);
  const out = await import_prisma.prisma.$transaction(async (tx) => {
    const t = await tx.eCoinTxn.findUnique({ where: { id: req.params.id } });
    if (!t) throw (0, import_errors.notFound)("\u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    await (0, import_wallet.lockWallet)(tx, t.userId);
    if (await tx.eCoinTxn.findUnique({ where: { reversalOfId: t.id } })) throw (0, import_errors.badRequest)("\u062A\u0645 \u0625\u0644\u063A\u0627\u0621 \u0647\u0630\u0647 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0645\u0633\u0628\u0642\u0627\u064B");
    if (!["PURCHASE", "SECURE", "ADJUST", "EARN"].includes(t.type)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0621 \u0647\u0630\u0627 \u0627\u0644\u0646\u0648\u0639 \u0645\u0646 \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A");
    const base = { type: "REVERSAL", reversalOfId: t.id, assignmentId: t.assignmentId, reason: b.reason, createdById: req.ctx.userId };
    let note = "";
    let r;
    if (t.amount < 0) {
      r = await (0, import_wallet.refundDebit)(tx, t, base);
      if (t.assignmentId && (t.type === "PURCHASE" || t.type === "SECURE")) {
        const rows = await tx.$queryRaw`SELECT id FROM "shift_assignments" WHERE id = ${t.assignmentId} FOR UPDATE`;
        const a = rows.length ? await tx.shiftAssignment.findUniqueOrThrow({ where: { id: t.assignmentId } }) : null;
        if (a && (0, import_core.windowOf)(a).start > /* @__PURE__ */ new Date() && a.userId === t.userId) {
          if (t.type === "SECURE" && a.holding === "SECURED") {
            await tx.shiftAssignment.update({ where: { id: a.id }, data: { holding: "ASSIGNED", securedAt: null } });
            note = "\u0623\u064F\u0644\u063A\u064A \u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0634\u0641\u062A";
          }
          if (t.type === "PURCHASE" && a.holding === "PURCHASED") {
            const meta = t.meta ?? {};
            const prev = meta.previousHolderId ? await tx.user.findFirst({ where: { id: meta.previousHolderId, isActive: true, deletedAt: null } }) : null;
            await tx.shiftAssignment.update({ where: { id: a.id }, data: prev ? { userId: prev.id, holding: "ASSIGNED" } : { userId: null, holding: "VACANT" } });
            note = prev ? `\u0623\u064F\u0639\u064A\u062F \u0627\u0644\u0634\u0641\u062A \u0625\u0644\u0649 ${prev.fullName}` : "\u0623\u0635\u0628\u062D \u0627\u0644\u0634\u0641\u062A \u0634\u0627\u063A\u0631\u0627\u064B";
          }
          if (note) await tx.shiftEvent.create({ data: { assignmentId: a.id, type: "REVERSED", fromUserId: t.userId, toUserId: t.type === "PURCHASE" ? t.meta?.previousHolderId ?? null : t.userId, txnId: r.id, note: `${note} \u2014 ${b.reason}`, createdById: req.ctx.userId } });
        } else note = "\u0627\u0644\u0634\u0641\u062A \u0628\u062F\u0623 \u0623\u0648 \u062A\u063A\u064A\u0651\u0631 \u0635\u0627\u062D\u0628\u0647\u060C \u0641\u0623\u064F\u0639\u064A\u062F\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u062A \u0641\u0642\u0637";
      }
    } else {
      await (0, import_wallet.expireDueLocked)(tx, t.userId);
      const before = await (0, import_wallet.lockWallet)(tx, t.userId);
      const lot = t.lotId ? await tx.eCoinLot.findUnique({ where: { id: t.lotId } }) : null;
      const take = Math.min(lot?.remaining ?? 0, t.amount, before);
      r = await tx.eCoinTxn.create({ data: { userId: t.userId, amount: -take, balanceBefore: before, balanceAfter: before - take, lotId: lot?.id ?? null, invoiceId: t.invoiceId, ...base } });
      if (take > 0 && lot) {
        await tx.eCoinLot.update({ where: { id: lot.id }, data: { remaining: lot.remaining - take } });
        await tx.eCoinLotUse.create({ data: { txnId: r.id, lotId: lot.id, amount: take } });
        await tx.eCoinWallet.update({ where: { userId: t.userId }, data: { balance: before - take } });
      }
      if (take < t.amount) note = `\u0627\u0633\u062A\u064F\u0631\u062C\u0639 ${take} \u0645\u0646 ${t.amount} (\u0627\u0644\u0628\u0627\u0642\u064A \u0635\u064F\u0631\u0641 \u0623\u0648 \u0627\u0646\u062A\u0647\u062A \u0635\u0644\u0627\u062D\u064A\u062A\u0647)`;
    }
    await (0, import_audit.audit)(tx, req.ctx, { action: "ecoin.reverse", entityType: "ecoin_transaction", entityId: t.id, summary: `\u0625\u0644\u063A\u0627\u0621 \u0639\u0645\u0644\u064A\u0629 E Coin (${t.type} ${t.amount}) \u2014 ${b.reason}${note ? ` \u2014 ${note}` : ""}`, after: { reversalId: r.id, reason: b.reason, note } });
    await (0, import_notify.notifyUsers)([t.userId], { type: "ECOIN", title: "\u0625\u0644\u063A\u0627\u0621 \u0639\u0645\u0644\u064A\u0629 E Coin \u0645\u0646 \u0627\u0644\u0625\u062F\u0627\u0631\u0629", body: `${b.reason}${note ? ` \u2014 ${note}` : ""}`, link: "/ecoin" }, tx);
    return { reversal: r, note };
  });
  res.json(out);
}));
ecoinRouter.get("/settings", (0, import_auth.requireAnyPerm)("ecoin.manage", "ecoin.view_all"), (0, import_http.ah)(async (_req, res) => res.json(await (0, import_settings.getSetting)("ecoin"))));
ecoinRouter.put("/settings", (0, import_auth.requirePerm)("ecoin.manage"), (0, import_http.ah)(async (req, res) => {
  const current = await (0, import_settings.getSetting)("ecoin");
  const value = import_settings.settingSchemas.ecoin.parse({ ...current, ...req.body });
  const hours = value.durationPrices.map((d) => d.hours);
  if (new Set(hours).size !== hours.length) throw (0, import_errors.badRequest)("\u0645\u062F\u0629 \u0627\u0644\u0634\u0641\u062A \u0645\u0643\u0631\u0631\u0629 \u0641\u064A \u062C\u062F\u0648\u0644 \u0627\u0644\u0623\u0633\u0639\u0627\u0631");
  await import_prisma.prisma.$transaction(async (tx) => {
    await tx.setting.upsert({ where: { key: "ecoin" }, create: { key: "ecoin", value, updatedBy: req.ctx.userId }, update: { value, updatedBy: req.ctx.userId } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "settings.update", entityType: "setting", entityId: "ecoin", before: current, after: value });
  });
  res.json(value);
}));
const ruleBody = import_zod.z.object({
  shiftId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0634\u0641\u062A"),
  weekday: import_zod.z.coerce.number().int().min(0).max(6).nullish(),
  date: ymdStr.nullish(),
  price: import_zod.z.coerce.number().int().min(0).max(100)
}).refine((r) => r.weekday == null !== !r.date, { message: "\u0627\u062E\u062A\u0631 \u064A\u0648\u0645\u0627\u064B \u0645\u0646 \u0627\u0644\u0623\u0633\u0628\u0648\u0639 \u0623\u0648 \u062A\u0627\u0631\u064A\u062E\u0627\u064B \u0645\u062D\u062F\u062F\u0627\u064B (\u0623\u062D\u062F\u0647\u0645\u0627 \u0641\u0642\u0637)", path: ["date"] });
ecoinRouter.get("/price-rules", (0, import_auth.requireAnyPerm)("ecoin.manage", "ecoin.view_all"), (0, import_http.ah)(async (_req, res) => {
  const rules = await import_prisma.prisma.shiftPriceRule.findMany({ where: { isActive: true }, orderBy: [{ shiftId: "asc" }, { date: "asc" }, { weekday: "asc" }] });
  const shifts = await import_prisma.prisma.shift.findMany({ where: { id: { in: rules.map((r) => r.shiftId) } }, select: { id: true, name: true, startTime: true, endTime: true } });
  res.json(rules.map((r) => ({ ...r, date: r.date ? (0, import_dates.dateOnlyStr)(r.date) : null, shift: shifts.find((s) => s.id === r.shiftId) })));
}));
ecoinRouter.post("/price-rules", (0, import_auth.requirePerm)("ecoin.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(ruleBody, req.body);
  const r = await import_prisma.prisma.$transaction(async (tx) => {
    const same = await tx.shiftPriceRule.findFirst({ where: { shiftId: b.shiftId, isActive: true, ...b.date ? { date: (0, import_dates.dateOnly)(b.date) } : { weekday: b.weekday } } });
    if (same) throw (0, import_errors.badRequest)("\u064A\u0648\u062C\u062F \u0633\u0639\u0631 \u0645\u062E\u0635\u0635 \u0644\u0647\u0630\u0627 \u0627\u0644\u0634\u0641\u062A \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u064A\u0648\u0645/\u0627\u0644\u062A\u0627\u0631\u064A\u062E. \u0639\u062F\u0651\u0644\u0647 \u0628\u062F\u0644\u0627\u064B \u0645\u0646 \u0625\u0636\u0627\u0641\u0629 \u062C\u062F\u064A\u062F");
    const row = await tx.shiftPriceRule.create({ data: { shiftId: b.shiftId, weekday: b.weekday ?? null, date: b.date ? (0, import_dates.dateOnly)(b.date) : null, price: b.price, createdById: req.ctx.userId } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "ecoin.price_rule.create", entityType: "shift_price_rule", entityId: row.id, after: { ...b } });
    return row;
  });
  res.status(201).json(r);
}));
ecoinRouter.put("/price-rules/:id", (0, import_auth.requirePerm)("ecoin.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ price: import_zod.z.coerce.number().int().min(0).max(100) }), req.body);
  const r = await import_prisma.prisma.$transaction(async (tx) => {
    const before = await tx.shiftPriceRule.findUnique({ where: { id: req.params.id } });
    if (!before || !before.isActive) throw (0, import_errors.notFound)();
    const row = await tx.shiftPriceRule.update({ where: { id: before.id }, data: { price: b.price } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "ecoin.price_rule.update", entityType: "shift_price_rule", entityId: row.id, before: { price: before.price }, after: { price: row.price } });
    return row;
  });
  res.json(r);
}));
ecoinRouter.delete("/price-rules/:id", (0, import_auth.requirePerm)("ecoin.manage"), (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction(async (tx) => {
    const before = await tx.shiftPriceRule.findUnique({ where: { id: req.params.id } });
    if (!before || !before.isActive) throw (0, import_errors.notFound)();
    await tx.shiftPriceRule.update({ where: { id: before.id }, data: { isActive: false } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "ecoin.price_rule.delete", entityType: "shift_price_rule", entityId: before.id, before });
  });
  res.json({ ok: true });
}));
ecoinRouter.get("/prices", (0, import_auth.requireAnyPerm)("ecoin.manage", "ecoin.view_all"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ from: ymdStr, to: ymdStr }), req.query);
  const cfg = await (0, import_settings.getSetting)("ecoin");
  const [slots, rules] = await Promise.all([
    import_prisma.prisma.shiftAssignment.findMany({ where: { date: { gte: (0, import_dates.dateOnly)(q.from), lte: (0, import_dates.dateOnly)(q.to) }, staffType: "DOCTOR" }, include: { shift: { select: { name: true } }, user: { select: { fullName: true } } }, orderBy: [{ date: "asc" }, { startTime: "asc" }] }),
    import_prisma.prisma.shiftPriceRule.findMany({ where: { isActive: true } })
  ]);
  res.json(slots.map((a) => ({ id: a.id, date: (0, import_dates.dateOnlyStr)(a.date), shift: a.shift.name, startTime: a.startTime, endTime: a.endTime, hours: (0, import_core.hoursOf)(a), holder: a.user?.fullName ?? null, holding: a.holding, ...(0, import_core.basePrice)(a, rules, cfg) })));
}));
ecoinRouter.get("/penalties", (0, import_auth.requireAnyPerm)("ecoin.view_all", "ecoin.use"), (0, import_http.ah)(async (req, res) => {
  const all = (0, import_context.can)(req.ctx, "ecoin.view_all");
  const rows = await import_prisma.prisma.eCoinPenalty.findMany({ where: all ? req.query.userId ? { userId: String(req.query.userId) } : {} : { userId: req.ctx.userId }, orderBy: { triggeredAt: "desc" }, take: 200 });
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, fullName: true } });
  res.json(rows.map((r) => ({ ...r, user: users.find((u) => u.id === r.userId)?.fullName })));
}));
ecoinRouter.get("/reports", (0, import_auth.requirePerm)("ecoin.view_all"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ from: ymdStr.optional(), to: ymdStr.optional(), userId: import_zod.z.string().uuid().optional() }), req.query);
  const { from, to } = (0, import_dates.rangeFromQuery)(q.from ?? (0, import_dates.dateOnlyStr)((0, import_dates.addDays)(/* @__PURE__ */ new Date(), -30)), q.to ?? (0, import_dates.dateOnlyStr)(/* @__PURE__ */ new Date()));
  const doctors = await import_prisma.prisma.user.findMany({ where: { staffType: "DOCTOR", deletedAt: null, ...q.userId && { id: q.userId } }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } });
  const ids = doctors.map((d) => d.id);
  const period = { gte: from, lte: to };
  const [wallets, txSums, events, swaps, covers, handovers, penalties] = await Promise.all([
    import_prisma.prisma.eCoinWallet.findMany({ where: { userId: { in: ids } } }),
    import_prisma.prisma.eCoinTxn.groupBy({ by: ["userId", "type"], where: { userId: { in: ids }, createdAt: period }, _sum: { amount: true }, _count: true }),
    import_prisma.prisma.shiftEvent.findMany({ where: { createdAt: period, type: { in: ["PURCHASED", "SECURED", "RELEASED"] } }, select: { type: true, fromUserId: true, toUserId: true } }),
    import_prisma.prisma.shiftSwap.findMany({ where: { createdAt: period }, select: { status: true, requesterId: true, targetUserId: true } }),
    import_prisma.prisma.shiftCoverage.findMany({ where: { createdAt: period }, select: { status: true, requesterId: true, ownerId: true } }),
    import_prisma.prisma.shiftHandover.findMany({ where: { createdAt: period }, select: { lateMinutes: true, extendedMinutes: true, nextUserId: true, prevUserId: true } }),
    import_prisma.prisma.eCoinPenalty.findMany({ where: { triggeredAt: period, userId: { in: ids } } })
  ]);
  const sum = (u, t) => txSums.find((x) => x.userId === u && x.type === t)?._sum.amount ?? 0;
  const rows = doctors.map((d) => ({
    id: d.id,
    name: d.fullName,
    balance: wallets.find((w) => w.userId === d.id)?.balance ?? 0,
    earned: sum(d.id, "EARN"),
    spent: -(sum(d.id, "PURCHASE") + sum(d.id, "SECURE")),
    expired: -sum(d.id, "EXPIRE"),
    adjustments: sum(d.id, "ADJUST"),
    clawedBack: -sum(d.id, "CLAWBACK"),
    bought: events.filter((e) => e.type === "PURCHASED" && e.toUserId === d.id).length,
    lost: events.filter((e) => e.type === "PURCHASED" && e.fromUserId === d.id).length,
    secured: events.filter((e) => e.type === "SECURED" && e.toUserId === d.id).length,
    released: events.filter((e) => e.type === "RELEASED" && e.fromUserId === d.id).length,
    swaps: swaps.filter((s) => s.status === "ACCEPTED" && (s.requesterId === d.id || s.targetUserId === d.id)).length,
    coverRequests: covers.filter((c) => c.requesterId === d.id || c.ownerId === d.id).length,
    lateMinutes: handovers.filter((h) => h.nextUserId === d.id).reduce((t, h) => t + h.lateMinutes, 0),
    extendedMinutes: handovers.filter((h) => h.prevUserId === d.id).reduce((t, h) => t + h.extendedMinutes, 0),
    penalties: penalties.filter((p) => p.userId === d.id).length
  }));
  const totals = {
    earned: rows.reduce((t, r) => t + r.earned, 0),
    spent: rows.reduce((t, r) => t + r.spent, 0),
    expired: rows.reduce((t, r) => t + r.expired, 0),
    purchases: events.filter((e) => e.type === "PURCHASED").length,
    secured: events.filter((e) => e.type === "SECURED").length,
    releases: events.filter((e) => e.type === "RELEASED").length,
    swaps: swaps.filter((s) => s.status === "ACCEPTED").length,
    swapRequests: swaps.length,
    coverRequests: covers.length,
    coverAccepted: covers.filter((c) => c.status === "ACCEPTED").length,
    handovers: handovers.length,
    lateMinutes: handovers.reduce((t, h) => t + h.lateMinutes, 0),
    extendedMinutes: handovers.reduce((t, h) => t + h.extendedMinutes, 0),
    penalties: penalties.length
  };
  res.json({ from, to, rows, totals });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ecoinRouter
});
