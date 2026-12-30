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
var earn_exports = {};
__export(earn_exports, {
  awardForInvoice: () => awardForInvoice,
  clawbackForInvoice: () => clawbackForInvoice
});
module.exports = __toCommonJS(earn_exports);
var import_settings = require("../../lib/settings");
var import_notify = require("../../lib/notify");
var import_wallet = require("./wallet");
async function awardForInvoice(tx, ctx, invoiceId) {
  const cfg = await (0, import_settings.getSetting)("ecoin", tx);
  if (!cfg.enabled || cfg.coinsPerLabInvoice <= 0) return null;
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { id: true, invoiceNumber: true, visitId: true, doctorId: true, issuedRecordedAt: true, items: { where: { category: "LAB" }, select: { serviceId: true } } }
  });
  if (!inv.items.length) return null;
  if (await tx.eCoinLot.findUnique({ where: { invoiceId: inv.id } })) return null;
  let doctorId = null;
  let activityAt;
  if (inv.visitId) {
    const orders = await tx.labOrder.findMany({
      where: { visitId: inv.visitId, status: { not: "CANCELLED" } },
      select: { doctorId: true, requestedAt: true, items: { select: { labTest: { select: { serviceId: true } } } } },
      orderBy: { requestedAt: "asc" }
    });
    const services = new Set(inv.items.map((i) => i.serviceId));
    const score = /* @__PURE__ */ new Map();
    for (const o of orders) {
      const n = o.items.filter((i) => i.labTest.serviceId && services.has(i.labTest.serviceId)).length;
      if (!n) continue;
      const s = score.get(o.doctorId) ?? { n: 0, at: o.requestedAt };
      score.set(o.doctorId, { n: s.n + n, at: s.at });
    }
    const best = [...score.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    if (best) {
      doctorId = best[0];
      activityAt = best[1].at;
    } else if (orders.length) {
      doctorId = orders[0].doctorId;
      activityAt = orders[0].requestedAt;
    }
  }
  doctorId ??= inv.doctorId;
  if (!doctorId) return null;
  const doctor = await tx.user.findUnique({ where: { id: doctorId }, select: { staffType: true } });
  if (doctor?.staffType !== "DOCTOR") return null;
  const { txn } = await (0, import_wallet.credit)(tx, doctorId, cfg.coinsPerLabInvoice, { source: "LAB_INVOICE", invoiceId: inv.id, activityAt: activityAt ?? inv.issuedRecordedAt ?? /* @__PURE__ */ new Date() }, {
    type: "EARN",
    invoiceId: inv.id,
    reason: `\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber} \u062A\u062D\u062A\u0648\u064A \u062A\u062D\u0627\u0644\u064A\u0644 \u0645\u062E\u0628\u0631\u064A\u0629`,
    createdById: ctx?.userId ?? null
  });
  await (0, import_notify.notifyUsers)([doctorId], {
    type: "ECOIN",
    title: `\u062D\u0635\u0644\u062A \u0639\u0644\u0649 ${cfg.coinsPerLabInvoice} E Coin`,
    body: `\u0645\u0642\u0627\u0628\u0644 \u0627\u0644\u062A\u062D\u0627\u0644\u064A\u0644 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber}`,
    link: "/ecoin",
    dedupeKey: `ecoin-earn:${inv.id}`
  }, tx);
  return txn;
}
async function clawbackForInvoice(tx, ctx, invoiceId, reason) {
  const lot = await tx.eCoinLot.findUnique({ where: { invoiceId } });
  if (!lot) return null;
  await (0, import_wallet.expireDueLocked)(tx, lot.userId);
  const before = await (0, import_wallet.lockWallet)(tx, lot.userId);
  const fresh = await tx.eCoinLot.findUniqueOrThrow({ where: { id: lot.id } });
  const take = Math.min(fresh.remaining, before);
  const inv = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { invoiceNumber: true } });
  const txn = await tx.eCoinTxn.create({
    data: {
      userId: lot.userId,
      type: "CLAWBACK",
      amount: -take,
      balanceBefore: before,
      balanceAfter: before - take,
      lotId: lot.id,
      invoiceId,
      reason: `\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${inv?.invoiceNumber ?? ""}: ${reason}${take < lot.amount ? ` \u2014 \u0627\u0633\u062A\u064F\u0631\u062C\u0639 ${take} \u0645\u0646 ${lot.amount} (\u0627\u0644\u0628\u0627\u0642\u064A \u0635\u064F\u0631\u0641 \u0623\u0648 \u0627\u0646\u062A\u0647\u062A \u0635\u0644\u0627\u062D\u064A\u062A\u0647)` : ""}`,
      createdById: ctx?.userId ?? null
    }
  });
  if (take > 0) {
    await tx.eCoinLot.update({ where: { id: lot.id }, data: { remaining: fresh.remaining - take } });
    await tx.eCoinLotUse.create({ data: { txnId: txn.id, lotId: lot.id, amount: take } });
    await tx.eCoinWallet.update({ where: { userId: lot.userId }, data: { balance: before - take } });
  }
  return txn;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  awardForInvoice,
  clawbackForInvoice
});
