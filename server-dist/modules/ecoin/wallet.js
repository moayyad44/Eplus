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
var wallet_exports = {};
__export(wallet_exports, {
  credit: () => credit,
  debit: () => debit,
  expireDueLocked: () => expireDueLocked,
  lockWallet: () => lockWallet,
  processExpiry: () => processExpiry,
  refundDebit: () => refundDebit,
  walletSummary: () => walletSummary
});
module.exports = __toCommonJS(wallet_exports);
var import_prisma = require("../../lib/prisma");
var import_errors = require("../../lib/errors");
var import_penalty = require("./penalty");
var import_settings = require("../../lib/settings");
var import_notify = require("../../lib/notify");
var import_dates = require("../../lib/dates");
async function lockWallet(tx, userId) {
  await tx.$executeRaw`INSERT INTO "ecoin_wallets" ("userId", "balance", "updatedAt") VALUES (${userId}, 0, now()) ON CONFLICT ("userId") DO NOTHING`;
  const rows = await tx.$queryRaw`SELECT "balance" FROM "ecoin_wallets" WHERE "userId" = ${userId} FOR UPDATE`;
  return Number(rows[0].balance);
}
async function setBalance(tx, userId, balance) {
  await tx.eCoinWallet.update({ where: { userId }, data: { balance } });
}
async function expireDueLocked(tx, userId, now = /* @__PURE__ */ new Date()) {
  const lots = await tx.eCoinLot.findMany({ where: { userId, remaining: { gt: 0 }, expiresAt: { lte: now } }, orderBy: { expiresAt: "asc" } });
  if (!lots.length) return 0;
  let balance = await lockWallet(tx, userId);
  let total = 0;
  for (const lot of lots) {
    const before = balance;
    balance -= lot.remaining;
    total += lot.remaining;
    await tx.eCoinLot.update({ where: { id: lot.id }, data: { remaining: 0, expiredAt: now } });
    const txn = await tx.eCoinTxn.create({
      data: {
        userId,
        type: "EXPIRE",
        amount: -lot.remaining,
        balanceBefore: before,
        balanceAfter: balance,
        lotId: lot.id,
        invoiceId: lot.invoiceId,
        reason: `\u0627\u0646\u062A\u0647\u0627\u0621 \u0635\u0644\u0627\u062D\u064A\u0629 ${lot.remaining} E Coin \u0645\u0643\u062A\u0633\u0628\u0629 \u0641\u064A ${(0, import_dates.ymd)(lot.earnedAt)}`
      }
    });
    await tx.eCoinLotUse.create({ data: { txnId: txn.id, lotId: lot.id, amount: lot.remaining } });
  }
  await setBalance(tx, userId, balance);
  return total;
}
async function credit(tx, userId, amount, lot, t) {
  if (!(amount > 0)) throw (0, import_errors.badRequest)("\u0639\u062F\u062F \u0627\u0644\u0639\u0645\u0644\u0627\u062A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631");
  const before = await lockWallet(tx, userId);
  const now = /* @__PURE__ */ new Date();
  const { expiryDays } = await (0, import_settings.getSetting)("ecoin", tx);
  const row = await tx.eCoinLot.create({
    data: { userId, source: lot.source, amount, remaining: amount, earnedAt: now, activityAt: lot.activityAt ?? now, expiresAt: lot.expiresAt ?? (0, import_dates.addDays)(now, expiryDays), invoiceId: lot.invoiceId ?? null }
  });
  const after = before + amount;
  const txn = await tx.eCoinTxn.create({
    data: {
      userId,
      type: t.type,
      amount,
      balanceBefore: before,
      balanceAfter: after,
      lotId: row.id,
      invoiceId: t.invoiceId ?? lot.invoiceId ?? null,
      assignmentId: t.assignmentId ?? null,
      reversalOfId: t.reversalOfId ?? null,
      idempotencyKey: t.idempotencyKey ?? null,
      reason: t.reason ?? null,
      meta: t.meta,
      createdById: t.createdById ?? null
    }
  });
  await tx.eCoinLotUse.create({ data: { txnId: txn.id, lotId: row.id, amount: -amount } });
  await setBalance(tx, userId, after);
  return { txn, lot: row };
}
async function debit(tx, userId, amount, t) {
  if (amount < 0) throw (0, import_errors.badRequest)("\u0645\u0628\u0644\u063A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  await expireDueLocked(tx, userId);
  const before = await lockWallet(tx, userId);
  if (before < amount) throw (0, import_errors.conflict)(`\u0631\u0635\u064A\u062F\u0643 \u0645\u0646 E Coin \u063A\u064A\u0631 \u0643\u0627\u0641\u064D: \u0627\u0644\u0645\u0637\u0644\u0648\u0628 ${amount} \u0648\u0627\u0644\u0645\u062A\u0627\u062D ${before}`);
  const txn = await tx.eCoinTxn.create({
    data: {
      userId,
      type: t.type,
      amount: -amount,
      balanceBefore: before,
      balanceAfter: before - amount,
      invoiceId: t.invoiceId ?? null,
      assignmentId: t.assignmentId ?? null,
      reversalOfId: t.reversalOfId ?? null,
      idempotencyKey: t.idempotencyKey ?? null,
      reason: t.reason ?? null,
      meta: t.meta,
      createdById: t.createdById ?? null
    }
  });
  let left = amount;
  if (left > 0) {
    const lots = await tx.eCoinLot.findMany({ where: { userId, remaining: { gt: 0 }, expiresAt: { gt: /* @__PURE__ */ new Date() } }, orderBy: [{ expiresAt: "asc" }, { createdAt: "asc" }] });
    for (const lot of lots) {
      if (!left) break;
      const take = Math.min(lot.remaining, left);
      await tx.eCoinLot.update({ where: { id: lot.id }, data: { remaining: lot.remaining - take } });
      await tx.eCoinLotUse.create({ data: { txnId: txn.id, lotId: lot.id, amount: take } });
      left -= take;
    }
    if (left) throw (0, import_errors.conflict)("\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062D\u0641\u0638\u0629 \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 \u0627\u0644\u0639\u0645\u0644\u0627\u062A \u0627\u0644\u0645\u062A\u0627\u062D\u0629. \u062A\u0648\u0627\u0635\u0644 \u0645\u0639 \u0627\u0644\u0625\u062F\u0627\u0631\u0629");
  }
  await setBalance(tx, userId, before - amount);
  return txn;
}
async function refundDebit(tx, original, t) {
  const amount = -original.amount;
  if (amount <= 0) throw (0, import_errors.badRequest)("\u0647\u0630\u0647 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0644\u064A\u0633\u062A \u062E\u0635\u0645\u0627\u064B");
  const before = await lockWallet(tx, original.userId);
  const txn = await tx.eCoinTxn.create({
    data: {
      userId: original.userId,
      type: t.type,
      amount,
      balanceBefore: before,
      balanceAfter: before + amount,
      assignmentId: t.assignmentId ?? null,
      reversalOfId: t.reversalOfId ?? null,
      reason: t.reason ?? null,
      meta: t.meta,
      createdById: t.createdById ?? null
    }
  });
  const uses = await tx.eCoinLotUse.findMany({ where: { txnId: original.id, amount: { gt: 0 } } });
  let left = amount;
  const now = /* @__PURE__ */ new Date();
  for (const u of uses) {
    const lot = await tx.eCoinLot.findUniqueOrThrow({ where: { id: u.lotId } });
    if (lot.expiresAt <= now || lot.expiredAt) continue;
    const back = Math.min(u.amount, lot.amount - lot.remaining, left);
    if (back <= 0) continue;
    await tx.eCoinLot.update({ where: { id: lot.id }, data: { remaining: lot.remaining + back } });
    await tx.eCoinLotUse.create({ data: { txnId: txn.id, lotId: lot.id, amount: -back } });
    left -= back;
  }
  if (left > 0) {
    const { expiryDays } = await (0, import_settings.getSetting)("ecoin", tx);
    const lot = await tx.eCoinLot.create({ data: { userId: original.userId, source: "REFUND", amount: left, remaining: left, expiresAt: (0, import_dates.addDays)(now, expiryDays) } });
    await tx.eCoinLotUse.create({ data: { txnId: txn.id, lotId: lot.id, amount: -left } });
  }
  await setBalance(tx, original.userId, before + amount);
  return txn;
}
async function walletSummary(userId) {
  await import_prisma.prisma.$transaction(async (tx) => {
    await expireDueLocked(tx, userId);
  }).catch(() => void 0);
  const { expiryWarnDays } = await (0, import_settings.getSetting)("ecoin");
  const now = /* @__PURE__ */ new Date();
  const [wallet, sums, expiring, penalty] = await Promise.all([
    import_prisma.prisma.eCoinWallet.findUnique({ where: { userId } }),
    import_prisma.prisma.eCoinTxn.groupBy({ by: ["type"], where: { userId }, _sum: { amount: true } }),
    import_prisma.prisma.eCoinLot.findMany({ where: { userId, remaining: { gt: 0 }, expiresAt: { gt: now, lte: (0, import_dates.addDays)(now, expiryWarnDays) } }, orderBy: { expiresAt: "asc" }, select: { id: true, remaining: true, expiresAt: true, earnedAt: true, invoiceId: true } }),
    import_prisma.prisma.eCoinPenalty.findFirst({ where: { userId, status: "ACTIVE" }, orderBy: { triggeredAt: "desc" } })
  ]);
  const sum = (t) => sums.find((s) => s.type === t)?._sum.amount ?? 0;
  return {
    balance: wallet?.balance ?? 0,
    earned: sum("EARN") + Math.max(0, sum("ADJUST")),
    earnedFromInvoices: sum("EARN"),
    spentOnPurchases: -sum("PURCHASE"),
    spentOnSecuring: -sum("SECURE"),
    expired: -sum("EXPIRE"),
    clawedBack: -sum("CLAWBACK"),
    adjustments: sum("ADJUST"),
    reversals: sum("REVERSAL"),
    expiringSoon: expiring,
    expiryWarnDays,
    penalty: penalty && { ...penalty, usesLeft: Math.max(0, (await (0, import_penalty.penaltyCoverage)(import_prisma.prisma, penalty, now)).usesLeft) }
  };
}
async function processExpiry(now = /* @__PURE__ */ new Date()) {
  const users = await import_prisma.prisma.eCoinLot.findMany({ where: { remaining: { gt: 0 }, expiresAt: { lte: now } }, distinct: ["userId"], select: { userId: true } });
  for (const { userId } of users) {
    const n = await import_prisma.prisma.$transaction((tx) => expireDueLocked(tx, userId, now));
    if (n > 0) await (0, import_notify.notifyUsers)([userId], { type: "ECOIN", title: `\u0627\u0646\u062A\u0647\u062A \u0635\u0644\u0627\u062D\u064A\u0629 ${n} E Coin`, body: "\u0627\u0646\u062A\u0647\u062A \u0645\u062F\u0629 \u0635\u0644\u0627\u062D\u064A\u062A\u0647\u0627 (30 \u064A\u0648\u0645\u0627\u064B \u0645\u0646 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0627\u0643\u062A\u0633\u0627\u0628 \u0623\u0648 \u062D\u0633\u0628 \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A)", link: "/ecoin", dedupeKey: `ecoin-exp:${userId}:${now.toISOString().slice(0, 13)}` });
  }
  const { expiryWarnDays, enabled } = await (0, import_settings.getSetting)("ecoin");
  if (!enabled || expiryWarnDays <= 0) return;
  const soon = await import_prisma.prisma.eCoinLot.findMany({ where: { remaining: { gt: 0 }, warnedAt: null, expiresAt: { gt: now, lte: (0, import_dates.addDays)(now, expiryWarnDays) } } });
  for (const lot of soon) {
    await (0, import_notify.notifyUsers)([lot.userId], {
      type: "ECOIN",
      title: `${lot.remaining} E Coin \u062A\u0646\u062A\u0647\u064A \u0642\u0631\u064A\u0628\u0627\u064B`,
      body: `\u062A\u0646\u062A\u0647\u064A \u0635\u0644\u0627\u062D\u064A\u062A\u0647\u0627 \u0641\u064A ${(0, import_dates.ymd)(lot.expiresAt)}. \u0627\u0633\u062A\u062E\u062F\u0645\u0647\u0627 \u0642\u0628\u0644 \u0630\u0644\u0643`,
      link: "/ecoin",
      dedupeKey: `ecoin-warn:${lot.id}`
    });
    await import_prisma.prisma.eCoinLot.update({ where: { id: lot.id }, data: { warnedAt: now } });
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  credit,
  debit,
  expireDueLocked,
  lockWallet,
  processExpiry,
  refundDebit,
  walletSummary
});
