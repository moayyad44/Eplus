"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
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
var actions_exports = {};
__export(actions_exports, {
  adminAssign: () => adminAssign,
  buyShift: () => buyShift,
  expireStaleRequests: () => expireStaleRequests,
  isUniqueViolation: () => isUniqueViolation,
  minutesUntil: () => import_core.minutesUntil,
  recordHandover: () => recordHandover,
  releaseShift: () => releaseShift,
  requestCoverage: () => requestCoverage,
  requestSwap: () => requestSwap,
  respondCoverage: () => respondCoverage,
  respondSwap: () => respondSwap,
  secureShift: () => secureShift
});
module.exports = __toCommonJS(actions_exports);
var import_client = require("@prisma/client");
var import_context = require("../../auth/context");
var import_prisma = require("../../lib/prisma");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_settings = require("../../lib/settings");
var import_notify = require("../../lib/notify");
var import_dates = require("../../lib/dates");
var import_wallet = require("../ecoin/wallet");
var import_penalty = require("../ecoin/penalty");
var import_core = require("./core");
const name = async (tx, id) => id ? (await tx.user.findUnique({ where: { id }, select: { fullName: true } }))?.fullName ?? "" : "\u0634\u0627\u063A\u0631";
async function replay(tx, ctx, key, type) {
  if (!key) return null;
  const prev = await tx.eCoinTxn.findUnique({ where: { idempotencyKey: key } });
  if (!prev) return null;
  if (prev.userId !== ctx.userId || prev.type !== type) throw (0, import_errors.conflict)("\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u0645\u0633\u062A\u062E\u062F\u0645 \u0641\u064A \u0639\u0645\u0644\u064A\u0629 \u0623\u062E\u0631\u0649");
  return prev;
}
async function buyShift(tx, ctx, slotId, requestId) {
  const cfg = await (0, import_core.ensureDoctor)(tx, ctx);
  const done = await replay(tx, ctx, requestId, "PURCHASE");
  if (done) return { txn: done, replayed: true };
  const a = await (0, import_core.lockSlot)(tx, slotId);
  const raced = await replay(tx, ctx, requestId, "PURCHASE");
  if (raced) return { txn: raced, replayed: true };
  if (a.staffType !== "DOCTOR") throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0634\u0631\u0627\u0621 \u0647\u0630\u0627 \u0627\u0644\u0634\u0641\u062A \u0628\u0627\u0644\u0639\u0645\u0644\u0627\u062A: \u0644\u064A\u0633 \u0634\u0641\u062A \u0637\u0628\u064A\u0628");
  if (a.userId === ctx.userId) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0634\u0641\u062A\u0643 \u0628\u0627\u0644\u0641\u0639\u0644. \u064A\u0645\u0643\u0646\u0643 \u062A\u0623\u0645\u064A\u0646\u0647 \u0628\u062F\u0644\u0627\u064B \u0645\u0646 \u0634\u0631\u0627\u0626\u0647");
  if (a.holding === "SECURED") throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0634\u0631\u0627\u0621 \u0627\u0644\u0634\u0641\u062A: \u0642\u0627\u0645 \u0635\u0627\u062D\u0628\u0647 \u0628\u062A\u0623\u0645\u064A\u0646\u0647");
  if (a.holding === "PURCHASED") throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0634\u0631\u0627\u0621 \u0627\u0644\u0634\u0641\u062A: \u062A\u0645 \u0634\u0631\u0627\u0624\u0647 \u0645\u0646 \u0637\u0628\u064A\u0628 \u0622\u062E\u0631");
  (0, import_core.ensureNotStarted)(a, cfg.purchaseLeadMinutes, "\u0634\u0631\u0627\u0621 \u0627\u0644\u0634\u0641\u062A");
  await (0, import_core.ensureFree)(tx, ctx.userId, a, [a.id]);
  const p = await (0, import_core.purchasePrice)(tx, a, cfg);
  const prevId = a.userId;
  const txn = await (0, import_wallet.debit)(tx, ctx.userId, p.price, {
    type: "PURCHASE",
    assignmentId: a.id,
    idempotencyKey: requestId ?? null,
    createdById: ctx.userId,
    reason: `\u0634\u0631\u0627\u0621 \u0634\u0641\u062A ${(0, import_core.fmtSlot)(a)} \u0645\u0646 ${await name(tx, prevId)}`,
    meta: { basePrice: p.base, priceSource: p.source, discount: p.discount, penaltyId: p.penalty?.id ?? null, previousHolderId: prevId, previousHolding: a.holding }
  });
  await tx.shiftAssignment.update({ where: { id: a.id }, data: { userId: ctx.userId, holding: "PURCHASED", securedAt: null } });
  await tx.shiftEvent.create({ data: { assignmentId: a.id, type: "PURCHASED", fromUserId: prevId, toUserId: ctx.userId, price: p.price, txnId: txn.id, createdById: ctx.userId, note: p.discount ? `\u0633\u0639\u0631 ${p.base} \u2212 \u062A\u062E\u0641\u064A\u0636 ${p.discount}` : null } });
  await (0, import_core.closeOpenRequests)(tx, a.id, "\u0627\u0646\u062A\u0642\u0644\u062A \u0645\u0644\u0643\u064A\u0629 \u0627\u0644\u0634\u0641\u062A \u0628\u0627\u0644\u0634\u0631\u0627\u0621");
  if (p.penalty && p.discount > 0) await (0, import_penalty.refreshPenalty)(tx, p.penalty);
  await (0, import_audit.audit)(tx, ctx, { action: "shift.purchase", entityType: "shift_assignment", entityId: a.id, summary: `\u0634\u0631\u0627\u0621 ${(0, import_core.fmtSlot)(a)} \u0628\u0640 ${p.price} E Coin \u0645\u0646 ${await name(tx, prevId)}`, after: { buyer: ctx.userId, previousHolderId: prevId, price: p.price, txnId: txn.id } });
  await (0, import_notify.notifyUsers)([ctx.userId], { type: "ECOIN", title: "\u062A\u0645 \u0634\u0631\u0627\u0621 \u0627\u0644\u0634\u0641\u062A", body: `${(0, import_core.fmtSlot)(a)} \u2014 \u062E\u064F\u0635\u0645 ${p.price} E Coin. \u0631\u0635\u064A\u062F\u0643 \u0627\u0644\u0622\u0646 ${txn.balanceAfter}`, link: "/staff/board", dedupeKey: `buy:${txn.id}` }, tx);
  if (prevId) await (0, import_notify.notifyUsers)([prevId], { type: "SHIFT_EXCHANGE", title: "\u062E\u0633\u0631\u062A \u0634\u0641\u062A\u0627\u064B", body: `\u0627\u0634\u062A\u0631\u0649 ${ctx.userName} \u0634\u0641\u062A\u0643 ${(0, import_core.fmtSlot)(a)}`, link: "/staff/board", dedupeKey: `lost:${txn.id}` }, tx);
  return { txn, replayed: false };
}
async function secureShift(tx, ctx, slotId, requestId) {
  const cfg = await (0, import_core.ensureDoctor)(tx, ctx);
  const done = await replay(tx, ctx, requestId, "SECURE");
  if (done) return { txn: done, replayed: true };
  const a = await (0, import_core.lockSlot)(tx, slotId);
  const raced = await replay(tx, ctx, requestId, "SECURE");
  if (raced) return { txn: raced, replayed: true };
  if (a.userId !== ctx.userId) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0623\u0645\u064A\u0646 \u0634\u0641\u062A \u0644\u064A\u0633 \u0628\u0627\u0633\u0645\u0643 (\u0631\u0628\u0645\u0627 \u0627\u0646\u062A\u0642\u0644\u062A \u0645\u0644\u0643\u064A\u062A\u0647 \u0644\u0637\u0628\u064A\u0628 \u0622\u062E\u0631)");
  if (a.holding === "SECURED") throw (0, import_errors.badRequest)("\u0627\u0644\u0634\u0641\u062A \u0645\u0624\u0645\u064E\u0651\u0646 \u0645\u0633\u0628\u0642\u0627\u064B");
  if (a.holding === "PURCHASED") throw (0, import_errors.badRequest)("\u0627\u0644\u0634\u0641\u062A \u0627\u0644\u0630\u064A \u0627\u0634\u062A\u0631\u064A\u062A\u0647 \u0645\u062D\u0645\u064A \u0623\u0635\u0644\u0627\u064B \u0648\u0644\u0627 \u064A\u062D\u062A\u0627\u062C \u062A\u0623\u0645\u064A\u0646\u0627\u064B");
  if ((0, import_core.windowOf)(a).start <= /* @__PURE__ */ new Date()) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0623\u0645\u064A\u0646 \u0634\u0641\u062A \u0628\u062F\u0623 \u0623\u0648 \u0627\u0646\u062A\u0647\u0649");
  const txn = await (0, import_wallet.debit)(tx, ctx.userId, cfg.securePrice, { type: "SECURE", assignmentId: a.id, idempotencyKey: requestId ?? null, createdById: ctx.userId, reason: `\u062A\u0623\u0645\u064A\u0646 \u0634\u0641\u062A ${(0, import_core.fmtSlot)(a)}` });
  await tx.shiftAssignment.update({ where: { id: a.id }, data: { holding: "SECURED", securedAt: /* @__PURE__ */ new Date() } });
  await tx.shiftEvent.create({ data: { assignmentId: a.id, type: "SECURED", fromUserId: ctx.userId, toUserId: ctx.userId, price: cfg.securePrice, txnId: txn.id, createdById: ctx.userId } });
  await (0, import_audit.audit)(tx, ctx, { action: "shift.secure", entityType: "shift_assignment", entityId: a.id, summary: `\u062A\u0623\u0645\u064A\u0646 ${(0, import_core.fmtSlot)(a)} \u0628\u0640 ${cfg.securePrice} E Coin` });
  await (0, import_notify.notifyUsers)([ctx.userId], { type: "ECOIN", title: "\u062A\u0645 \u062A\u0623\u0645\u064A\u0646 \u0634\u0641\u062A\u0643", body: `${(0, import_core.fmtSlot)(a)} \u0623\u0635\u0628\u062D \u0645\u062D\u0645\u064A\u0627\u064B \u0645\u0646 \u0627\u0644\u0634\u0631\u0627\u0621. \u0631\u0635\u064A\u062F\u0643 \u0627\u0644\u0622\u0646 ${txn.balanceAfter}`, link: "/staff/board", dedupeKey: `secure:${txn.id}` }, tx);
  return { txn, replayed: false };
}
async function releaseShift(tx, ctx, slotId, reason) {
  if (!(0, import_context.can)(ctx, "shifts.release")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0644\u062A\u0646\u0627\u0632\u0644 \u0639\u0646 \u0627\u0644\u0634\u0641\u062A");
  const ex = await (0, import_settings.getSetting)("shiftExchange", tx);
  if (!ex.releaseEnabled) throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0646\u0627\u0632\u0644 \u0639\u0646 \u0627\u0644\u0634\u0641\u062A\u0627\u062A \u0645\u062A\u0648\u0642\u0641 \u0645\u0646 \u0627\u0644\u0625\u062F\u0627\u0631\u0629");
  const a = await (0, import_core.lockSlot)(tx, slotId);
  if (a.userId !== ctx.userId) throw (0, import_errors.forbidden)("\u0644\u0627 \u064A\u0645\u0643\u0646\u0643 \u0627\u0644\u062A\u0646\u0627\u0632\u0644 \u0625\u0644\u0627 \u0639\u0646 \u0634\u0641\u062A \u0628\u0627\u0633\u0645\u0643");
  (0, import_core.ensureNotStarted)(a, ex.changeLeadMinutes, "\u0627\u0644\u062A\u0646\u0627\u0632\u0644 \u0639\u0646 \u0627\u0644\u0634\u0641\u062A");
  await tx.shiftAssignment.update({ where: { id: a.id }, data: { userId: null, holding: "VACANT", securedAt: null } });
  await tx.shiftEvent.create({ data: { assignmentId: a.id, type: "RELEASED", fromUserId: ctx.userId, note: reason ?? `\u0643\u0627\u0646 ${a.holding === "SECURED" ? "\u0645\u0624\u0645\u064E\u0651\u0646\u0627\u064B" : a.holding === "PURCHASED" ? "\u0645\u0634\u062A\u0631\u0649" : "\u0645\u0648\u0632\u0639\u0627\u064B"} \u2014 \u0644\u0627 \u0627\u0633\u062A\u0631\u062C\u0627\u0639 \u0644\u0644\u0639\u0645\u0644\u0627\u062A`, createdById: ctx.userId } });
  await (0, import_core.closeOpenRequests)(tx, a.id, "\u062A\u0646\u0627\u0632\u0644 \u0635\u0627\u062D\u0628 \u0627\u0644\u0634\u0641\u062A \u0639\u0646\u0647");
  await (0, import_audit.audit)(tx, ctx, { action: "shift.release", entityType: "shift_assignment", entityId: a.id, summary: `\u062A\u0646\u0627\u0632\u0644 ${ctx.userName} \u0639\u0646 ${(0, import_core.fmtSlot)(a)}${reason ? ` \u2014 ${reason}` : ""}` });
  await (0, import_notify.notifyPermission)("shifts.manage", { type: "SHIFT_EXCHANGE", title: "\u0634\u0641\u062A \u0634\u0627\u063A\u0631", body: `\u062A\u0646\u0627\u0632\u0644 ${ctx.userName} \u0639\u0646 ${(0, import_core.fmtSlot)(a)}`, link: "/staff/board", dedupeKey: `released:${a.id}:${Date.now()}` }, tx, ctx.userId);
}
async function adminAssign(tx, ctx, slotId, userId, reason) {
  if (!(0, import_context.can)(ctx, "shifts.manage")) throw (0, import_errors.forbidden)();
  const a = await (0, import_core.lockSlot)(tx, slotId);
  if ((0, import_core.windowOf)(a).start <= /* @__PURE__ */ new Date()) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u063A\u064A\u064A\u0631 \u0635\u0627\u062D\u0628 \u0634\u0641\u062A \u0628\u062F\u0623 \u0623\u0648 \u0627\u0646\u062A\u0647\u0649");
  if (a.userId === userId) throw (0, import_errors.badRequest)("\u0627\u0644\u0634\u0641\u062A \u0628\u0627\u0633\u0645 \u0647\u0630\u0627 \u0627\u0644\u0645\u0648\u0638\u0641 \u0628\u0627\u0644\u0641\u0639\u0644");
  const u = await tx.user.findFirst({ where: { id: userId, isActive: true, deletedAt: null }, select: { fullName: true, staffType: true } });
  if (!u) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0648\u0638\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (a.staffType && u.staffType !== a.staffType) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0627\u0644\u0634\u0641\u062A \u0644\u0641\u0626\u0629 \u0623\u062E\u0631\u0649 \u0645\u0646 \u0627\u0644\u0645\u0648\u0638\u0641\u064A\u0646");
  await (0, import_core.ensureFree)(tx, userId, a, [a.id]);
  await tx.shiftAssignment.update({ where: { id: a.id }, data: { userId, holding: "ASSIGNED", securedAt: null, staffType: a.staffType ?? u.staffType } });
  await tx.shiftEvent.create({ data: { assignmentId: a.id, type: "REASSIGNED", fromUserId: a.userId, toUserId: userId, note: reason, createdById: ctx.userId } });
  await (0, import_core.closeOpenRequests)(tx, a.id, "\u0623\u0639\u0627\u062F\u062A \u0627\u0644\u0625\u062F\u0627\u0631\u0629 \u062A\u0648\u0632\u064A\u0639 \u0627\u0644\u0634\u0641\u062A");
  await (0, import_audit.audit)(tx, ctx, { action: "shift.reassign", entityType: "shift_assignment", entityId: a.id, summary: `\u0625\u0639\u0627\u062F\u0629 \u062A\u0648\u0632\u064A\u0639 ${(0, import_core.fmtSlot)(a)} \u0645\u0646 ${await name(tx, a.userId)} \u0625\u0644\u0649 ${u.fullName} \u2014 ${reason}` });
  await (0, import_notify.notifyUsers)([userId], { type: "SHIFT_EXCHANGE", title: "\u0634\u0641\u062A \u062C\u062F\u064A\u062F \u0628\u0627\u0633\u0645\u0643", body: (0, import_core.fmtSlot)(a), link: "/staff/board" }, tx);
  if (a.userId) await (0, import_notify.notifyUsers)([a.userId], { type: "SHIFT_EXCHANGE", title: "\u0623\u064F\u0639\u064A\u062F \u062A\u0648\u0632\u064A\u0639 \u0634\u0641\u062A\u0643", body: `${(0, import_core.fmtSlot)(a)} \u0623\u0635\u0628\u062D \u0628\u0627\u0633\u0645 ${u.fullName}`, link: "/staff/board" }, tx);
}
async function requestSwap(tx, ctx, fromId, toId, note) {
  if (!(0, import_context.can)(ctx, "shifts.swap")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0637\u0644\u0628 \u0627\u0644\u062A\u0628\u062F\u064A\u0644");
  const ex = await (0, import_settings.getSetting)("shiftExchange", tx);
  if (!ex.swapEnabled) throw (0, import_errors.badRequest)("\u062A\u0628\u062F\u064A\u0644 \u0627\u0644\u0634\u0641\u062A\u0627\u062A \u0645\u062A\u0648\u0642\u0641 \u0645\u0646 \u0627\u0644\u0625\u062F\u0627\u0631\u0629");
  if (fromId === toId) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0634\u0641\u062A\u064A\u0646 \u0645\u062E\u062A\u0644\u0641\u064A\u0646");
  const order = [fromId, toId].sort();
  const got = /* @__PURE__ */ new Map();
  for (const id of order) got.set(id, await (0, import_core.lockSlot)(tx, id));
  const from = got.get(fromId), to = got.get(toId);
  if (from.userId !== ctx.userId) throw (0, import_errors.forbidden)("\u0627\u062E\u062A\u0631 \u0634\u0641\u062A\u0627\u064B \u0628\u0627\u0633\u0645\u0643 \u0644\u062A\u0628\u062F\u064A\u0644\u0647");
  if (!to.userId || to.userId === ctx.userId) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0634\u0641\u062A\u0627\u064B \u0644\u0645\u0648\u0638\u0641 \u0622\u062E\u0631");
  if (from.staffType !== to.staffType) throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0628\u062F\u064A\u0644 \u064A\u0643\u0648\u0646 \u0628\u064A\u0646 \u0634\u0641\u062A\u0627\u062A \u0627\u0644\u0641\u0626\u0629 \u0646\u0641\u0633\u0647\u0627 (\u0637\u0628\u064A\u0628 \u0645\u0639 \u0637\u0628\u064A\u0628\u060C \u0645\u0645\u0631\u0636 \u0645\u0639 \u0645\u0645\u0631\u0636)");
  if (from.shiftId === to.shiftId && (0, import_dates.dateOnlyStr)(from.date) === (0, import_dates.dateOnlyStr)(to.date)) throw (0, import_errors.badRequest)("\u0627\u0644\u0634\u0641\u062A\u0627\u0646 \u0645\u062A\u0637\u0627\u0628\u0642\u0627\u0646 \u0641\u064A \u0627\u0644\u064A\u0648\u0645 \u0648\u0627\u0644\u0648\u0642\u062A");
  (0, import_core.ensureNotStarted)(from, ex.changeLeadMinutes, "\u0627\u0644\u062A\u0628\u062F\u064A\u0644");
  (0, import_core.ensureNotStarted)(to, ex.changeLeadMinutes, "\u0627\u0644\u062A\u0628\u062F\u064A\u0644");
  const dup = await tx.shiftSwap.findFirst({ where: { status: "PENDING", fromAssignmentId: from.id, toAssignmentId: to.id } });
  if (dup) throw (0, import_errors.badRequest)("\u0623\u0631\u0633\u0644\u062A \u0637\u0644\u0628 \u0627\u0644\u062A\u0628\u062F\u064A\u0644 \u0647\u0630\u0627 \u0645\u0633\u0628\u0642\u0627\u064B");
  const s = await tx.shiftSwap.create({ data: { requesterId: ctx.userId, targetUserId: to.userId, fromAssignmentId: from.id, toAssignmentId: to.id, note } });
  await (0, import_audit.audit)(tx, ctx, { action: "shift.swap_request", entityType: "shift_swap", entityId: s.id, summary: `\u0637\u0644\u0628 \u062A\u0628\u062F\u064A\u0644 ${(0, import_core.fmtSlot)(from)} \u2194 ${(0, import_core.fmtSlot)(to)}` });
  await (0, import_notify.notifyUsers)([to.userId], { type: "SHIFT_EXCHANGE", title: `\u0637\u0644\u0628 \u062A\u0628\u062F\u064A\u0644 \u0634\u0641\u062A \u0645\u0646 ${ctx.userName}`, body: `\u064A\u0639\u0637\u064A\u0643 ${(0, import_core.fmtSlot)(from)} \u0645\u0642\u0627\u0628\u0644 ${(0, import_core.fmtSlot)(to)}`, link: "/staff/board?tab=requests", dedupeKey: `swap:${s.id}` }, tx);
  return s;
}
async function respondSwap(tx, ctx, swapId, decision) {
  const rows = await tx.$queryRaw`SELECT id FROM "shift_swaps" WHERE id = ${swapId} FOR UPDATE`;
  if (!rows.length) throw (0, import_errors.notFound)("\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const s = await tx.shiftSwap.findUniqueOrThrow({ where: { id: swapId } });
  if (s.status !== "PENDING") throw (0, import_errors.badRequest)("\u062A\u0645\u062A \u0645\u0639\u0627\u0644\u062C\u0629 \u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0645\u0633\u0628\u0642\u0627\u064B");
  if (decision === "CANCEL") {
    if (s.requesterId !== ctx.userId) throw (0, import_errors.forbidden)();
    return tx.shiftSwap.update({ where: { id: s.id }, data: { status: "CANCELLED", respondedAt: /* @__PURE__ */ new Date() } });
  }
  if (s.targetUserId !== ctx.userId) throw (0, import_errors.forbidden)("\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0645\u0648\u062C\u0647\u0627\u064B \u0625\u0644\u064A\u0643");
  if (!(0, import_context.can)(ctx, "shifts.swap")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0644\u062A\u0628\u062F\u064A\u0644");
  if (decision === "REJECT") {
    const r2 = await tx.shiftSwap.update({ where: { id: s.id }, data: { status: "REJECTED", respondedAt: /* @__PURE__ */ new Date() } });
    await (0, import_notify.notifyUsers)([s.requesterId], { type: "SHIFT_EXCHANGE", title: "\u0631\u064F\u0641\u0636 \u0637\u0644\u0628 \u0627\u0644\u062A\u0628\u062F\u064A\u0644", body: `\u0631\u0641\u0636 ${ctx.userName} \u0637\u0644\u0628 \u0627\u0644\u062A\u0628\u062F\u064A\u0644`, link: "/staff/board?tab=requests", dedupeKey: `swap-r:${s.id}` }, tx);
    return r2;
  }
  const ex = await (0, import_settings.getSetting)("shiftExchange", tx);
  const [first, second] = [s.fromAssignmentId, s.toAssignmentId].sort();
  const locked = /* @__PURE__ */ new Map([[first, await (0, import_core.lockSlot)(tx, first)], [second, await (0, import_core.lockSlot)(tx, second)]]);
  const from = locked.get(s.fromAssignmentId), to = locked.get(s.toAssignmentId);
  if (from.userId !== s.requesterId || to.userId !== s.targetUserId) {
    await tx.shiftSwap.update({ where: { id: s.id }, data: { status: "CANCELLED", note: "\u062A\u063A\u064A\u0651\u0631 \u0635\u0627\u062D\u0628 \u0623\u062D\u062F \u0627\u0644\u0634\u0641\u062A\u064A\u0646", respondedAt: /* @__PURE__ */ new Date() } });
    throw (0, import_errors.badRequest)("\u062A\u063A\u064A\u0651\u0631 \u0635\u0627\u062D\u0628 \u0623\u062D\u062F \u0627\u0644\u0634\u0641\u062A\u064A\u0646 \u0645\u0646\u0630 \u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0637\u0644\u0628\u060C \u0641\u0623\u064F\u0644\u063A\u064A \u0627\u0644\u0637\u0644\u0628");
  }
  (0, import_core.ensureNotStarted)(from, ex.changeLeadMinutes, "\u0627\u0644\u062A\u0628\u062F\u064A\u0644");
  (0, import_core.ensureNotStarted)(to, ex.changeLeadMinutes, "\u0627\u0644\u062A\u0628\u062F\u064A\u0644");
  await (0, import_core.ensureFree)(tx, s.requesterId, to, [from.id, to.id]);
  await (0, import_core.ensureFree)(tx, s.targetUserId, from, [from.id, to.id]);
  await tx.shiftAssignment.update({ where: { id: from.id }, data: { userId: s.targetUserId } });
  await tx.shiftAssignment.update({ where: { id: to.id }, data: { userId: s.requesterId } });
  await tx.shiftEvent.createMany({ data: [
    { assignmentId: from.id, type: "SWAPPED", fromUserId: s.requesterId, toUserId: s.targetUserId, refId: s.id, createdById: ctx.userId, note: from.holding !== "ASSIGNED" ? `\u0628\u0642\u064A\u062A \u062D\u0627\u0644\u0629 \u0627\u0644\u062D\u0645\u0627\u064A\u0629: ${from.holding}` : null },
    { assignmentId: to.id, type: "SWAPPED", fromUserId: s.targetUserId, toUserId: s.requesterId, refId: s.id, createdById: ctx.userId, note: to.holding !== "ASSIGNED" ? `\u0628\u0642\u064A\u062A \u062D\u0627\u0644\u0629 \u0627\u0644\u062D\u0645\u0627\u064A\u0629: ${to.holding}` : null }
  ] });
  const r = await tx.shiftSwap.update({ where: { id: s.id }, data: { status: "ACCEPTED", respondedAt: /* @__PURE__ */ new Date() } });
  await (0, import_core.closeOpenRequests)(tx, from.id, "\u062A\u0645 \u062A\u0628\u062F\u064A\u0644 \u0627\u0644\u0634\u0641\u062A");
  await (0, import_core.closeOpenRequests)(tx, to.id, "\u062A\u0645 \u062A\u0628\u062F\u064A\u0644 \u0627\u0644\u0634\u0641\u062A");
  await (0, import_audit.audit)(tx, ctx, { action: "shift.swap", entityType: "shift_swap", entityId: s.id, summary: `\u062A\u0628\u062F\u064A\u0644 ${(0, import_core.fmtSlot)(from)} \u2194 ${(0, import_core.fmtSlot)(to)} \u0628\u064A\u0646 ${await name(tx, s.requesterId)} \u0648${ctx.userName}` });
  await (0, import_notify.notifyUsers)([s.requesterId], { type: "SHIFT_EXCHANGE", title: "\u0642\u064F\u0628\u0644 \u0637\u0644\u0628 \u0627\u0644\u062A\u0628\u062F\u064A\u0644", body: `\u0623\u0635\u0628\u062D ${(0, import_core.fmtSlot)(to)} \u0628\u0627\u0633\u0645\u0643`, link: "/staff/board", dedupeKey: `swap-a:${s.id}` }, tx);
  return r;
}
async function requestCoverage(tx, ctx, nextId, minutes, note) {
  if (!(0, import_context.can)(ctx, "shifts.cover")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0637\u0644\u0628 \u0627\u0644\u062A\u063A\u0637\u064A\u0629");
  const ex = await (0, import_settings.getSetting)("shiftExchange", tx);
  if (!ex.coverEnabled) throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u063A\u0637\u064A\u0629 \u0627\u0644\u062C\u0632\u0626\u064A\u0629 \u0645\u062A\u0648\u0642\u0641\u0629 \u0645\u0646 \u0627\u0644\u0625\u062F\u0627\u0631\u0629");
  const next = await (0, import_core.lockSlot)(tx, nextId);
  if (!next.userId || next.userId === ctx.userId) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0634\u0641\u062A \u0627\u0644\u0645\u0648\u0638\u0641 \u0627\u0644\u062A\u0627\u0644\u064A \u0644\u0643");
  const w = (0, import_core.windowOf)(next);
  const mine = await tx.shiftAssignment.findMany({ where: { userId: ctx.userId, date: { in: [next.date, new Date(next.date.getTime() - 864e5)] } } });
  const prev = mine.find((m) => (0, import_core.windowOf)(m).end.getTime() === w.start.getTime());
  if (!prev) throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u063A\u0637\u064A\u0629 \u0627\u0644\u062C\u0632\u0626\u064A\u0629 \u062A\u0643\u0648\u0646 \u0644\u0644\u0634\u0641\u062A \u0627\u0644\u0630\u064A \u064A\u0628\u062F\u0623 \u0645\u0628\u0627\u0634\u0631\u0629 \u0628\u0639\u062F \u0646\u0647\u0627\u064A\u0629 \u0634\u0641\u062A\u0643");
  if (!(minutes >= ex.minCoverMinutes && minutes <= ex.maxCoverMinutes)) throw (0, import_errors.badRequest)(`\u0645\u062F\u0629 \u0627\u0644\u062A\u063A\u0637\u064A\u0629 \u0628\u064A\u0646 ${ex.minCoverMinutes} \u0648${ex.maxCoverMinutes} \u062F\u0642\u064A\u0642\u0629`);
  const total = (w.end.getTime() - w.start.getTime()) / 6e4;
  if (minutes >= total) throw (0, import_errors.badRequest)("\u0645\u062F\u0629 \u0627\u0644\u062A\u063A\u0637\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0642\u0644 \u0645\u0646 \u0645\u062F\u0629 \u0627\u0644\u0634\u0641\u062A (\u0648\u0625\u0644\u0627 \u0641\u0647\u064A \u062A\u0628\u062F\u064A\u0644 \u0623\u0648 \u062A\u0646\u0627\u0632\u0644)");
  const startAt = w.start, endAt = new Date(w.start.getTime() + minutes * 6e4);
  if (endAt <= /* @__PURE__ */ new Date()) throw (0, import_errors.badRequest)("\u0627\u0646\u062A\u0647\u062A \u0641\u062A\u0631\u0629 \u0627\u0644\u062A\u063A\u0637\u064A\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629");
  const clash = await tx.shiftCoverage.findFirst({ where: { assignmentId: next.id, status: { in: ["PENDING", "ACCEPTED"] }, startAt: { lt: endAt }, endAt: { gt: startAt } } });
  if (clash) throw (0, import_errors.badRequest)("\u064A\u0648\u062C\u062F \u0637\u0644\u0628 \u062A\u063A\u0637\u064A\u0629 \u0622\u062E\u0631 \u0644\u0647\u0630\u0647 \u0627\u0644\u0641\u062A\u0631\u0629");
  const c = await tx.shiftCoverage.create({ data: { assignmentId: next.id, requesterId: ctx.userId, ownerId: next.userId, minutes, startAt, endAt, note } });
  await (0, import_audit.audit)(tx, ctx, { action: "shift.cover_request", entityType: "shift_coverage", entityId: c.id, summary: `\u0637\u0644\u0628 \u062A\u063A\u0637\u064A\u0629 \u0623\u0648\u0644 ${minutes} \u062F\u0642\u064A\u0642\u0629 \u0645\u0646 ${(0, import_core.fmtSlot)(next)}` });
  await (0, import_notify.notifyUsers)([next.userId], { type: "SHIFT_EXCHANGE", title: `\u0637\u0644\u0628 \u062A\u063A\u0637\u064A\u0629 \u0645\u0646 ${ctx.userName}`, body: `\u064A\u063A\u0637\u064A \u0623\u0648\u0644 ${minutes} \u062F\u0642\u064A\u0642\u0629 \u0645\u0646 \u0634\u0641\u062A\u0643 ${(0, import_core.fmtSlot)(next)}`, link: "/staff/board?tab=requests", dedupeKey: `cover:${c.id}` }, tx);
  return c;
}
async function respondCoverage(tx, ctx, id, decision) {
  const rows = await tx.$queryRaw`SELECT id FROM "shift_coverages" WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw (0, import_errors.notFound)("\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const c = await tx.shiftCoverage.findUniqueOrThrow({ where: { id } });
  if (c.status !== "PENDING") throw (0, import_errors.badRequest)("\u062A\u0645\u062A \u0645\u0639\u0627\u0644\u062C\u0629 \u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0645\u0633\u0628\u0642\u0627\u064B");
  if (decision === "CANCEL") {
    if (c.requesterId !== ctx.userId) throw (0, import_errors.forbidden)();
    return tx.shiftCoverage.update({ where: { id }, data: { status: "CANCELLED", respondedAt: /* @__PURE__ */ new Date() } });
  }
  if (c.ownerId !== ctx.userId) throw (0, import_errors.forbidden)("\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0645\u0648\u062C\u0647\u0627\u064B \u0625\u0644\u064A\u0643");
  const slot = await (0, import_core.lockSlot)(tx, c.assignmentId);
  if (decision === "REJECT") {
    const r2 = await tx.shiftCoverage.update({ where: { id }, data: { status: "REJECTED", respondedAt: /* @__PURE__ */ new Date() } });
    await (0, import_notify.notifyUsers)([c.requesterId], { type: "SHIFT_EXCHANGE", title: "\u0631\u064F\u0641\u0636 \u0637\u0644\u0628 \u0627\u0644\u062A\u063A\u0637\u064A\u0629", body: `${ctx.userName} \u2014 ${(0, import_core.fmtSlot)(slot)}`, link: "/staff/board?tab=requests", dedupeKey: `cover-r:${id}` }, tx);
    return r2;
  }
  if (slot.userId !== c.ownerId) throw (0, import_errors.badRequest)("\u062A\u063A\u064A\u0651\u0631 \u0635\u0627\u062D\u0628 \u0627\u0644\u0634\u0641\u062A \u0645\u0646\u0630 \u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0637\u0644\u0628");
  if (c.endAt <= /* @__PURE__ */ new Date()) throw (0, import_errors.badRequest)("\u0627\u0646\u062A\u0647\u062A \u0641\u062A\u0631\u0629 \u0627\u0644\u062A\u063A\u0637\u064A\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629");
  const r = await tx.shiftCoverage.update({ where: { id }, data: { status: "ACCEPTED", respondedAt: /* @__PURE__ */ new Date() } });
  await tx.shiftEvent.create({ data: { assignmentId: slot.id, type: "COVERAGE", fromUserId: c.ownerId, toUserId: c.requesterId, refId: c.id, createdById: ctx.userId, note: `${await name(tx, c.requesterId)} \u064A\u063A\u0637\u064A \u0623\u0648\u0644 ${c.minutes} \u062F\u0642\u064A\u0642\u0629\u061B \u0628\u0642\u064A\u0629 \u0627\u0644\u0634\u0641\u062A \u0639\u0644\u0649 ${ctx.userName}` } });
  await (0, import_audit.audit)(tx, ctx, { action: "shift.cover", entityType: "shift_coverage", entityId: id, summary: `\u0642\u0628\u0648\u0644 \u062A\u063A\u0637\u064A\u0629 \u0623\u0648\u0644 ${c.minutes} \u062F\u0642\u064A\u0642\u0629 \u0645\u0646 ${(0, import_core.fmtSlot)(slot)}` });
  await (0, import_notify.notifyUsers)([c.requesterId], { type: "SHIFT_EXCHANGE", title: "\u0642\u064F\u0628\u0644 \u0637\u0644\u0628 \u0627\u0644\u062A\u063A\u0637\u064A\u0629", body: `\u062A\u063A\u0637\u064A \u0623\u0648\u0644 ${c.minutes} \u062F\u0642\u064A\u0642\u0629 \u0645\u0646 ${(0, import_core.fmtSlot)(slot)}`, link: "/staff/board", dedupeKey: `cover-a:${id}` }, tx);
  return r;
}
async function recordHandover(tx, ctx, input) {
  if (!(0, import_context.can)(ctx, "shifts.handover")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u0648\u0627\u0644\u062A\u0645\u062F\u064A\u062F");
  if (input.lateMinutes < 0 || input.extendedMinutes < 0 || !input.lateMinutes && !input.extendedMinutes) throw (0, import_errors.badRequest)("\u0623\u062F\u062E\u0644 \u0645\u062F\u0629 \u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u0623\u0648 \u0627\u0644\u062A\u0645\u062F\u064A\u062F");
  const next = await tx.shiftAssignment.findUnique({ where: { id: input.nextAssignmentId }, include: { shift: { select: { name: true } } } });
  if (!next) throw (0, import_errors.notFound)("\u0627\u0644\u0634\u0641\u062A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const w = (0, import_core.windowOf)(next);
  if (w.start > /* @__PURE__ */ new Date()) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u062A\u0623\u062E\u064A\u0631 \u0644\u0634\u0641\u062A \u0644\u0645 \u064A\u0628\u062F\u0623 \u0628\u0639\u062F");
  const near = await tx.shiftAssignment.findMany({ where: { date: { in: [next.date, new Date(next.date.getTime() - 864e5)] }, staffType: next.staffType, id: { not: next.id }, userId: { not: null } }, include: { shift: { select: { name: true } } } });
  const prev = near.find((p) => (0, import_core.windowOf)(p).end.getTime() === w.start.getTime()) ?? null;
  if (input.extendedMinutes && !prev) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u0634\u0641\u062A \u0633\u0627\u0628\u0642 \u064A\u0646\u062A\u0647\u064A \u0639\u0646\u062F \u0628\u062F\u0627\u064A\u0629 \u0647\u0630\u0627 \u0627\u0644\u0634\u0641\u062A \u0644\u062A\u0645\u062F\u064A\u062F\u0647");
  const h = await tx.shiftHandover.create({
    data: {
      nextAssignmentId: next.id,
      nextUserId: next.userId,
      prevAssignmentId: prev?.id ?? null,
      prevUserId: prev?.userId ?? null,
      plannedStart: w.start,
      actualStart: input.lateMinutes ? new Date(w.start.getTime() + input.lateMinutes * 6e4) : w.start,
      plannedEnd: prev ? (0, import_core.windowOf)(prev).end : null,
      actualEnd: prev ? new Date((0, import_core.windowOf)(prev).end.getTime() + input.extendedMinutes * 6e4) : null,
      lateMinutes: input.lateMinutes,
      extendedMinutes: input.extendedMinutes,
      reason: input.reason,
      recordedById: ctx.userId
    }
  });
  await tx.shiftEvent.create({ data: { assignmentId: next.id, type: "HANDOVER", fromUserId: prev?.userId ?? null, toUserId: next.userId, refId: h.id, createdById: ctx.userId, note: `\u062A\u0623\u062E\u0631 ${input.lateMinutes} \u062F\u0642\u064A\u0642\u0629` } });
  if (prev && input.extendedMinutes) await tx.shiftEvent.create({ data: { assignmentId: prev.id, type: "HANDOVER", fromUserId: prev.userId, toUserId: next.userId, refId: h.id, createdById: ctx.userId, note: `\u062A\u0645\u062F\u064A\u062F ${input.extendedMinutes} \u062F\u0642\u064A\u0642\u0629 \u0644\u062A\u0623\u062E\u0631 \u0627\u0644\u0645\u0648\u0638\u0641 \u0627\u0644\u062A\u0627\u0644\u064A` } });
  await (0, import_audit.audit)(tx, ctx, { action: "shift.handover", entityType: "shift_handover", entityId: h.id, summary: `\u062A\u0623\u062E\u064A\u0631 ${input.lateMinutes} \u062F / \u062A\u0645\u062F\u064A\u062F ${input.extendedMinutes} \u062F \u2014 ${next.shift.name} ${(0, import_dates.dateOnlyStr)(next.date)}${input.reason ? ` \u2014 ${input.reason}` : ""}` });
  const who = [next.userId, prev?.userId].filter(Boolean);
  await (0, import_notify.notifyUsers)(who, { type: "SHIFT_EXCHANGE", title: "\u062A\u0633\u062C\u064A\u0644 \u062A\u0623\u062E\u064A\u0631/\u062A\u0645\u062F\u064A\u062F \u0634\u0641\u062A", body: `${next.shift.name} ${(0, import_dates.dateOnlyStr)(next.date)}: \u062A\u0623\u062E\u064A\u0631 ${input.lateMinutes} \u062F${input.extendedMinutes ? `\u060C \u062A\u0645\u062F\u064A\u062F \u0627\u0644\u0634\u0641\u062A \u0627\u0644\u0633\u0627\u0628\u0642 ${input.extendedMinutes} \u062F` : ""}`, link: "/staff/board?tab=log", dedupeKey: `handover:${h.id}` }, tx);
  return h;
}
async function expireStaleRequests(now = /* @__PURE__ */ new Date()) {
  const swaps = await import_prisma.prisma.shiftSwap.findMany({ where: { status: "PENDING" }, select: { id: true, fromAssignmentId: true, toAssignmentId: true } });
  const slots = await import_prisma.prisma.shiftAssignment.findMany({ where: { id: { in: swaps.flatMap((s) => [s.fromAssignmentId, s.toAssignmentId]) } } });
  const started = new Set(slots.filter((a) => (0, import_core.windowOf)(a).start <= now).map((a) => a.id));
  const stale = swaps.filter((s) => started.has(s.fromAssignmentId) || started.has(s.toAssignmentId)).map((s) => s.id);
  if (stale.length) await import_prisma.prisma.shiftSwap.updateMany({ where: { id: { in: stale } }, data: { status: "EXPIRED", respondedAt: now } });
  await import_prisma.prisma.shiftCoverage.updateMany({ where: { status: "PENDING", endAt: { lte: now } }, data: { status: "EXPIRED", respondedAt: now } });
}
const isUniqueViolation = (e) => e instanceof import_client.Prisma.PrismaClientKnownRequestError && e.code === "P2002";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  adminAssign,
  buyShift,
  expireStaleRequests,
  isUniqueViolation,
  minutesUntil,
  recordHandover,
  releaseShift,
  requestCoverage,
  requestSwap,
  respondCoverage,
  respondSwap,
  secureShift
});
