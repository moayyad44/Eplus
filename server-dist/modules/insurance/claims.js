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
var claims_exports = {};
__export(claims_exports, {
  WORKFLOW: () => WORKFLOW,
  addNote: () => addNote,
  assertClaimEditable: () => assertClaimEditable,
  cancelClaimWithInvoice: () => cancelClaimWithInvoice,
  closeClaim: () => closeClaim,
  createClaimForInvoice: () => createClaimForInvoice,
  deriveStatus: () => deriveStatus,
  markReady: () => markReady,
  markResubmissionRequired: () => markResubmissionRequired,
  markUnderReview: () => markUnderReview,
  recomputeClaim: () => recomputeClaim,
  recordCompanyPayment: () => recordCompanyPayment,
  recordDecision: () => recordDecision,
  resubmitClaim: () => resubmitClaim,
  submitClaim: () => submitClaim,
  syncClaimWithInvoice: () => syncClaimWithInvoice,
  transferToPatient: () => transferToPatient,
  voidCompanyPayment: () => voidCompanyPayment,
  writeOff: () => writeOff
});
module.exports = __toCommonJS(claims_exports);
var import_context = require("../../auth/context");
var import_audit = require("../../lib/audit");
var import_counters = require("../../lib/counters");
var import_errors = require("../../lib/errors");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_link = require("../accounting/link");
const WORKFLOW = ["DRAFT", "READY", "SUBMITTED", "UNDER_REVIEW", "RESUBMISSION_REQUIRED", "CLOSED", "CANCELLED"];
function deriveStatus(wf, a) {
  if (wf === "CANCELLED") return "CANCELLED";
  if (a.pending.gt(0)) return a.paid.gt(0) ? "PARTIALLY_PAID" : wf === "CLOSED" ? "SUBMITTED" : wf;
  if (wf === "CLOSED") return "CLOSED";
  if (a.approved.eq(0)) {
    if (a.rejected.gt(0)) return wf === "RESUBMISSION_REQUIRED" ? "RESUBMISSION_REQUIRED" : "REJECTED";
    return "CLOSED";
  }
  if (a.paid.eq(0)) return a.rejected.gt(0) ? wf === "RESUBMISSION_REQUIRED" ? "RESUBMISSION_REQUIRED" : "PARTIALLY_APPROVED" : "APPROVED";
  if (a.paid.lt(a.approved)) return "PARTIALLY_PAID";
  return a.rejected.gt(0) ? "PAID" : "CLOSED";
}
async function lockClaim(tx, id) {
  await tx.$queryRaw`SELECT id FROM insurance_claims WHERE id = ${id} FOR UPDATE`;
  const c = await tx.insuranceClaim.findUnique({ where: { id } });
  if (!c) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  return c;
}
const snapshot = (c) => ({
  status: c.status,
  approved: (0, import_money.D)(c.approvedAmount).toNumber(),
  rejected: (0, import_money.D)(c.rejectedAmount).toNumber(),
  paid: (0, import_money.D)(c.paidAmount).toNumber(),
  pending: (0, import_money.D)(c.pendingAmount).toNumber(),
  outstanding: (0, import_money.D)(c.outstandingAmount).toNumber(),
  transferred: (0, import_money.D)(c.transferredAmount).toNumber(),
  writtenOff: (0, import_money.D)(c.writtenOffAmount).toNumber()
});
async function recomputeClaim(tx, claimId) {
  const c = await tx.insuranceClaim.findUniqueOrThrow({ where: { id: claimId } });
  const s = await tx.insuranceClaimEvent.aggregate({
    where: { claimId, voidedAt: null },
    _sum: { dApproved: true, dRejected: true, dPaid: true, dTransferred: true, dWrittenOff: true, dSubmitted: true, dCancelled: true }
  });
  const a = {
    approved: (0, import_money.D)(s._sum.dApproved),
    rejected: (0, import_money.D)(s._sum.dRejected),
    paid: (0, import_money.D)(s._sum.dPaid),
    transferred: (0, import_money.D)(s._sum.dTransferred),
    writtenOff: (0, import_money.D)(s._sum.dWrittenOff),
    submitted: (0, import_money.D)(s._sum.dSubmitted),
    cancelled: (0, import_money.D)(s._sum.dCancelled),
    pending: (0, import_money.D)(0)
  };
  a.pending = (0, import_money.D)(c.insuranceAmount).sub(a.approved).sub(a.rejected).sub(a.transferred).sub(a.writtenOff).sub(a.cancelled);
  if (a.pending.lt(0) || a.paid.gt(a.approved)) throw new import_errors.AppError(409, "CLAIM_INCONSISTENT", "\u0627\u0644\u0645\u0628\u0627\u0644\u063A \u062A\u062A\u062C\u0627\u0648\u0632 \u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629");
  const status = deriveStatus(c.workflowStatus, a);
  const lastPay = await tx.insurancePaymentAllocation.findFirst({ where: { claimId, payment: { voidedAt: null } }, orderBy: { payment: { paidAt: "desc" } }, select: { payment: { select: { paidAt: true } } } });
  const updated = await tx.insuranceClaim.update({
    where: { id: claimId },
    data: {
      approvedAmount: a.approved,
      rejectedAmount: a.rejected,
      paidAmount: a.paid,
      transferredAmount: a.transferred,
      writtenOffAmount: a.writtenOff,
      submittedAmount: a.submitted,
      pendingAmount: a.pending,
      outstandingAmount: status === "CANCELLED" ? 0 : a.pending.add(a.approved).sub(a.paid),
      status,
      lastPaymentAt: lastPay?.payment.paidAt ?? null,
      closedAt: status === "CLOSED" ? c.closedAt ?? /* @__PURE__ */ new Date() : null
    }
  });
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: c.invoiceId }, select: { transferredFromInsurance: true } });
  if (!(0, import_money.D)(inv.transferredFromInsurance).eq(a.transferred)) {
    await tx.invoice.update({ where: { id: c.invoiceId }, data: { transferredFromInsurance: a.transferred } });
    const { recomputeInvoice } = await import("../billing/service");
    await recomputeInvoice(tx, c.invoiceId);
  }
  return updated;
}
async function addEvent(tx, ctx, claimId, type, d = {}, extra = {}) {
  const ev = await tx.insuranceClaimEvent.create({
    data: { claimId, type, ...d, reason: extra.reason ?? null, notes: extra.notes ?? null, allocationId: extra.allocationId, fromStatus: extra.fromStatus, toStatus: extra.toStatus, userId: ctx.userId, userName: ctx.userName }
  });
  if (type === "TRANSFER_TO_PATIENT" || type === "WRITE_OFF") {
    await (0, import_link.enqueue)(tx, "claim-event", ev.id);
    if (type === "TRANSFER_TO_PATIENT") {
      const c = await tx.insuranceClaim.findUnique({ where: { id: claimId }, select: { invoiceId: true } });
      if (c) await (0, import_link.enqueueInvoicePayments)(tx, c.invoiceId);
    }
  }
  return ev;
}
async function act(tx, ctx, claimId, action, summary, fn) {
  const before = await lockClaim(tx, claimId);
  const wf = await fn(before);
  if (wf) await tx.insuranceClaim.update({ where: { id: claimId }, data: { workflowStatus: wf } });
  const after = await recomputeClaim(tx, claimId);
  await (0, import_audit.audit)(tx, ctx, { action, entityType: "insurance_claim", entityId: claimId, summary: summary(after), before: snapshot(before), after: snapshot(after) });
  return after;
}
async function createClaimForInvoice(tx, ctx, invoiceId) {
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { items: true, patientInsurance: true, visit: { include: { diagnoses: { orderBy: { createdAt: "asc" } } } } }
  });
  if (!inv.patientInsurance || !inv.insuranceCompanyId || !inv.insuranceContractId || (0, import_money.D)(inv.insuranceShare).lte(0)) return null;
  const n = await (0, import_counters.nextCounter)(tx, "insurance-claim");
  const diagnosis = inv.visit?.diagnoses.map((d) => [d.icd10Code, d.description].filter(Boolean).join(" \u2014 ")).join("\u061B ") || null;
  const claim = await tx.insuranceClaim.create({
    data: {
      claimNumber: `CLM-${(0, import_counters.pad)(n, 6)}`,
      invoiceId: inv.id,
      patientId: inv.patientId,
      companyId: inv.insuranceCompanyId,
      contractId: inv.insuranceContractId,
      patientInsuranceId: inv.patientInsurance.id,
      visitId: inv.visitId,
      doctorId: inv.doctorId,
      policyNumber: inv.patientInsurance.policyNumber,
      memberId: inv.patientInsurance.memberId,
      diagnosis,
      totalAmount: inv.total,
      insuranceAmount: inv.insuranceShare,
      patientAmount: inv.patientShare,
      pendingAmount: inv.insuranceShare,
      outstandingAmount: inv.insuranceShare,
      createdById: ctx.userId,
      items: {
        create: inv.items.filter((i) => (0, import_money.D)(i.insuranceShare).gt(0)).map((i) => ({
          invoiceItemId: i.id,
          serviceId: i.serviceId,
          description: i.description,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          totalAmount: i.lineTotal,
          insuranceAmount: i.insuranceShare
        }))
      }
    }
  });
  await addEvent(tx, ctx, claim.id, "CREATED", {}, { toStatus: "DRAFT", notes: `\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber}` });
  await (0, import_audit.audit)(tx, ctx, { action: "insurance.claim.create", entityType: "insurance_claim", entityId: claim.id, summary: `\u0645\u0637\u0627\u0644\u0628\u0629 ${claim.claimNumber} \u0644\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber} \u0628\u0642\u064A\u0645\u0629 ${(0, import_money.D)(inv.insuranceShare).toNumber()}`, after: { claimNumber: claim.claimNumber, insuranceAmount: (0, import_money.D)(inv.insuranceShare).toNumber() } });
  return claim;
}
async function assertClaimEditable(tx, invoiceId) {
  const c = await tx.insuranceClaim.findUnique({ where: { invoiceId } });
  if (!c || c.status === "CANCELLED") return;
  const settled = [c.approvedAmount, c.rejectedAmount, c.paidAmount, c.transferredAmount, c.writtenOffAmount, c.submittedAmount].some((v) => (0, import_money.D)(v).gt(0));
  if (!["DRAFT", "READY"].includes(c.workflowStatus) || settled) {
    throw new import_errors.AppError(409, "CLAIM_SENT", `\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629: \u0645\u0637\u0627\u0644\u0628\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 ${c.claimNumber} \u0623\u064F\u0631\u0633\u0644\u062A \u0644\u0644\u0634\u0631\u0643\u0629. \u0635\u062D\u0651\u062D\u0647\u0627 \u0645\u0646 \u0635\u0641\u062D\u0629 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629`);
  }
}
async function syncClaimWithInvoice(tx, ctx, invoiceId) {
  const c = await tx.insuranceClaim.findUnique({ where: { invoiceId } });
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { items: true } });
  if (!c || c.status === "CANCELLED") {
    if (c) return null;
    return createClaimForInvoice(tx, ctx, invoiceId);
  }
  if (!inv.insuranceCompanyId || (0, import_money.D)(inv.insuranceShare).lte(0)) return cancelClaimWithInvoice(tx, ctx, invoiceId, "\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629: \u0644\u0627 \u062D\u0635\u0629 \u0639\u0644\u0649 \u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646");
  return act(tx, ctx, c.id, "insurance.claim.update", (x) => `\u062A\u062D\u062F\u064A\u062B \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${x.claimNumber} \u0628\u0639\u062F \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber}: ${(0, import_money.D)(x.insuranceAmount).toNumber()}`, async () => {
    await tx.insuranceClaim.update({
      where: { id: c.id },
      data: {
        totalAmount: inv.total,
        insuranceAmount: inv.insuranceShare,
        patientAmount: inv.patientShare,
        doctorId: inv.doctorId,
        items: {
          create: inv.items.filter((i) => (0, import_money.D)(i.insuranceShare).gt(0)).map((i) => ({
            invoiceItemId: i.id,
            serviceId: i.serviceId,
            description: i.description,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            totalAmount: i.lineTotal,
            insuranceAmount: i.insuranceShare
          }))
        }
      }
    });
    await addEvent(tx, ctx, c.id, "NOTE", {}, { notes: `\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber}: \u062D\u0635\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 ${(0, import_money.D)(c.insuranceAmount).toNumber()} \u2190 ${(0, import_money.D)(inv.insuranceShare).toNumber()}` });
  });
}
async function cancelClaimWithInvoice(tx, ctx, invoiceId, reason) {
  const c = await tx.insuranceClaim.findUnique({ where: { invoiceId } });
  if (!c || c.status === "CANCELLED") return;
  await lockClaim(tx, c.id);
  if ((0, import_money.D)(c.approvedAmount).gt(0) || (0, import_money.D)(c.paidAmount).gt(0) || (0, import_money.D)(c.transferredAmount).gt(0) || (0, import_money.D)(c.writtenOffAmount).gt(0)) {
    throw new import_errors.AppError(409, "CLAIM_SETTLED", `\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629: \u0645\u0637\u0627\u0644\u0628\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 ${c.claimNumber} \u0645\u0639\u062A\u0645\u062F\u0629 \u0623\u0648 \u0645\u062F\u0641\u0648\u0639\u0629`);
  }
  await act(tx, ctx, c.id, "insurance.claim.cancel", (x) => `\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${x.claimNumber} \u0645\u0639 \u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629`, async (cur) => {
    await addEvent(tx, ctx, cur.id, "CANCELLED", { dCancelled: (0, import_money.D)(cur.pendingAmount).add(cur.rejectedAmount), dRejected: (0, import_money.D)(cur.rejectedAmount).neg() }, { reason, fromStatus: cur.status, toStatus: "CANCELLED" });
    return "CANCELLED";
  });
}
const need = (ctx, perm) => {
  if (!(0, import_context.can)(ctx, perm)) throw (0, import_errors.forbidden)();
};
const notCancelled = (c) => {
  if (c.status === "CANCELLED") throw (0, import_errors.badRequest)(`\u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} \u0645\u0644\u063A\u0627\u0629`);
};
async function markReady(tx, ctx, id, notes) {
  return act(tx, ctx, id, "insurance.claim.ready", (c) => `\u062A\u062C\u0647\u064A\u0632 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} \u0644\u0644\u0625\u0631\u0633\u0627\u0644`, async (c) => {
    notCancelled(c);
    if (c.workflowStatus !== "DRAFT") throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 \u0644\u064A\u0633\u062A \u0645\u0633\u0648\u062F\u0629");
    await addEvent(tx, ctx, c.id, "READY", {}, { notes, fromStatus: c.status, toStatus: "READY" });
    return "READY";
  });
}
async function submitClaim(tx, ctx, id, notes) {
  return act(tx, ctx, id, "insurance.claim.submit", (c) => `\u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} \u0628\u0642\u064A\u0645\u0629 ${(0, import_money.D)(c.pendingAmount).toNumber()}`, async (c) => {
    notCancelled(c);
    if (!["DRAFT", "READY"].includes(c.workflowStatus)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} \u0645\u0631\u0633\u0644\u0629 \u0645\u0633\u0628\u0642\u0627\u064B`);
    await addEvent(tx, ctx, c.id, "SUBMITTED", { dSubmitted: c.pendingAmount }, { notes, fromStatus: c.status, toStatus: "SUBMITTED" });
    await tx.insuranceClaim.update({ where: { id: c.id }, data: { submittedAt: c.submittedAt ?? /* @__PURE__ */ new Date(), submissionCount: { increment: 1 } } });
    return "SUBMITTED";
  });
}
async function markUnderReview(tx, ctx, id, notes) {
  return act(tx, ctx, id, "insurance.claim.review", (c) => `\u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} \u0642\u064A\u062F \u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u0644\u062F\u0649 \u0627\u0644\u0634\u0631\u0643\u0629`, async (c) => {
    if (c.workflowStatus !== "SUBMITTED") throw (0, import_errors.badRequest)("\u064A\u0645\u0643\u0646 \u062A\u062D\u0648\u064A\u0644 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 \u0627\u0644\u0645\u0631\u0633\u0644\u0629 \u0641\u0642\u0637 \u0625\u0644\u0649 \xAB\u0642\u064A\u062F \u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629\xBB");
    await addEvent(tx, ctx, c.id, "UNDER_REVIEW", {}, { notes, fromStatus: c.status, toStatus: "UNDER_REVIEW" });
    return "UNDER_REVIEW";
  });
}
async function recordDecision(tx, ctx, id, input) {
  return act(tx, ctx, id, "insurance.claim.decision", (c) => `\u0642\u0631\u0627\u0631 \u0627\u0644\u0634\u0631\u0643\u0629 \u0639\u0644\u0649 ${c.claimNumber}: \u0645\u0639\u062A\u0645\u062F ${(0, import_money.D)(c.approvedAmount).toNumber()} / \u0645\u0631\u0641\u0648\u0636 ${(0, import_money.D)(c.rejectedAmount).toNumber()}`, async (c) => {
    notCancelled(c);
    if (!["SUBMITTED", "UNDER_REVIEW", "RESUBMISSION_REQUIRED"].includes(c.workflowStatus)) throw (0, import_errors.badRequest)("\u0623\u0631\u0633\u0644 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 \u0623\u0648\u0644\u0627\u064B \u0642\u0628\u0644 \u062A\u0633\u062C\u064A\u0644 \u0642\u0631\u0627\u0631 \u0627\u0644\u0634\u0631\u0643\u0629");
    const items = await tx.insuranceClaimItem.findMany({ where: { claimId: c.id } });
    let approved = (0, import_money.D)(0), rejected = (0, import_money.D)(0);
    const reasons = [];
    for (const it of input.items) {
      const item = items.find((x) => x.id === it.claimItemId);
      if (!item) throw (0, import_errors.badRequest)("\u0628\u0646\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629");
      const a = (0, import_money.r3)(it.approved), r = (0, import_money.r3)(it.rejected);
      if (a.lt(0) || r.lt(0)) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0628\u0627\u0644\u063A \u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0633\u0627\u0644\u0628\u0629");
      if (r.gt(0) && !it.reason?.trim()) throw (0, import_errors.badRequest)(`\u0627\u0630\u0643\u0631 \u0633\u0628\u0628 \u0627\u0644\u0631\u0641\u0636 \u0644\u0628\u0646\u062F "${item.description}"`);
      if (a.add(r).gt((0, import_money.D)(item.insuranceAmount).sub(item.approvedAmount))) throw (0, import_errors.badRequest)(`\u0627\u0644\u0645\u0628\u0644\u063A \u0639\u0644\u0649 "${item.description}" \u0623\u0643\u0628\u0631 \u0645\u0646 \u0642\u064A\u0645\u062A\u0647`);
      approved = approved.add(a);
      rejected = rejected.add(r);
      if (r.gt(0)) reasons.push(`${item.description}: ${it.reason.trim()}`);
      if (a.gt(0) || r.gt(0)) {
        await tx.insuranceClaimItem.update({
          where: { id: item.id },
          data: { approvedAmount: { increment: a }, rejectedAmount: { increment: r }, ...r.gt(0) && { rejectReason: it.reason.trim() }, ...input.approvalNumber && { approvalNumber: input.approvalNumber } }
        });
      }
    }
    if (approved.add(rejected).lte(0)) throw (0, import_errors.badRequest)("\u0623\u062F\u062E\u0644 \u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u0639\u062A\u0645\u062F \u0623\u0648 \u0627\u0644\u0645\u0631\u0641\u0648\u0636");
    if (approved.gt(0)) need(ctx, "insurance.claim.approve");
    if (rejected.gt(0)) need(ctx, "insurance.claim.reject");
    if (approved.add(rejected).gt(c.pendingAmount)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0645\u062C\u0645\u0648\u0639 (${approved.add(rejected).toNumber()}) \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0645\u0628\u0644\u063A \u0642\u064A\u062F \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 (${(0, import_money.D)(c.pendingAmount).toNumber()})`);
    await addEvent(tx, ctx, c.id, "DECISION", { dApproved: approved, dRejected: rejected }, {
      reason: reasons.join("\u061B ") || null,
      notes: [input.approvalNumber && `\u0631\u0642\u0645 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F ${input.approvalNumber}`, input.notes].filter(Boolean).join(" \u2014 ") || null,
      fromStatus: c.status
    });
    return c.workflowStatus === "SUBMITTED" ? "UNDER_REVIEW" : c.workflowStatus;
  });
}
async function markResubmissionRequired(tx, ctx, id, notes) {
  return act(tx, ctx, id, "insurance.claim.resubmission_required", (c) => `\u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} \u062A\u062D\u062A\u0627\u062C \u0625\u0639\u0627\u062F\u0629 \u062A\u0642\u062F\u064A\u0645`, async (c) => {
    if ((0, import_money.D)(c.rejectedAmount).lte(0)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u0628\u0644\u063A \u0645\u0631\u0641\u0648\u0636");
    await addEvent(tx, ctx, c.id, "RESUBMISSION_REQUIRED", {}, { notes, fromStatus: c.status, toStatus: "RESUBMISSION_REQUIRED" });
    return "RESUBMISSION_REQUIRED";
  });
}
async function resubmitClaim(tx, ctx, id, amount, notes) {
  return act(tx, ctx, id, "insurance.claim.resubmit", (c) => `\u0625\u0639\u0627\u062F\u0629 \u062A\u0642\u062F\u064A\u0645 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} (\u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 ${c.submissionCount})`, async (c) => {
    notCancelled(c);
    const x = amount == null ? (0, import_money.D)(c.rejectedAmount) : (0, import_money.r3)(amount);
    if (x.lte(0) || x.gt(c.rejectedAmount)) throw (0, import_errors.badRequest)(`\u0645\u0628\u0644\u063A \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u062A\u0642\u062F\u064A\u0645 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0628\u064A\u0646 0 \u0648 ${(0, import_money.D)(c.rejectedAmount).toNumber()}`);
    await addEvent(tx, ctx, c.id, "RESUBMITTED", { dRejected: x.neg(), dSubmitted: x }, { notes, fromStatus: c.status, toStatus: "SUBMITTED" });
    await tx.insuranceClaim.update({ where: { id: c.id }, data: { submissionCount: { increment: 1 } } });
    return "SUBMITTED";
  });
}
async function transferToPatient(tx, ctx, id, amount, reason) {
  return act(tx, ctx, id, "insurance.claim.transfer", (c) => `\u062A\u062D\u0648\u064A\u0644 ${(0, import_money.D)(c.transferredAmount).toNumber()} \u0645\u0646 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} \u0639\u0644\u0649 \u0627\u0644\u0645\u0631\u064A\u0636`, async (c) => {
    notCancelled(c);
    const x = amount == null ? (0, import_money.D)(c.rejectedAmount) : (0, import_money.r3)(amount);
    if (x.lte(0) || x.gt(c.rejectedAmount)) throw (0, import_errors.badRequest)(`\u064A\u0645\u0643\u0646 \u062A\u062D\u0648\u064A\u0644 \u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u0631\u0641\u0648\u0636 \u0641\u0642\u0637 (\u062D\u062A\u0649 ${(0, import_money.D)(c.rejectedAmount).toNumber()})`);
    await addEvent(tx, ctx, c.id, "TRANSFER_TO_PATIENT", { dRejected: x.neg(), dTransferred: x }, { reason, fromStatus: c.status });
  });
}
async function writeOff(tx, ctx, id, source, amount, reason) {
  return act(tx, ctx, id, "insurance.claim.write_off", (c) => `\u0634\u0637\u0628 ${(0, import_money.D)(c.writtenOffAmount).toNumber()} \u0645\u0646 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber}`, async (c) => {
    notCancelled(c);
    const max = source === "REJECTED" ? (0, import_money.D)(c.rejectedAmount) : (0, import_money.D)(c.approvedAmount).sub(c.paidAmount);
    const x = amount == null ? max : (0, import_money.r3)(amount);
    if (x.lte(0) || x.gt(max)) throw (0, import_errors.badRequest)(`\u0645\u0628\u0644\u063A \u0627\u0644\u0634\u0637\u0628 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0628\u064A\u0646 0 \u0648 ${max.toNumber()}`);
    await addEvent(tx, ctx, c.id, "WRITE_OFF", source === "REJECTED" ? { dRejected: x.neg(), dWrittenOff: x } : { dApproved: x.neg(), dWrittenOff: x }, { reason, fromStatus: c.status });
  });
}
async function closeClaim(tx, ctx, id, notes) {
  return act(tx, ctx, id, "insurance.claim.close", (c) => `\u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber}`, async (c) => {
    notCancelled(c);
    if ((0, import_money.D)(c.pendingAmount).gt(0) || (0, import_money.D)(c.paidAmount).lt(c.approvedAmount)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0644\u0625\u063A\u0644\u0627\u0642: \u064A\u0648\u062C\u062F \u0645\u0628\u0644\u063A \u0642\u064A\u062F \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 \u0623\u0648 \u0645\u0639\u062A\u0645\u062F \u063A\u064A\u0631 \u0645\u062F\u0641\u0648\u0639");
    if ((0, import_money.D)(c.rejectedAmount).gt(0)) {
      need(ctx, "insurance.claim.reject");
      await addEvent(tx, ctx, c.id, "WRITE_OFF", { dRejected: (0, import_money.D)(c.rejectedAmount).neg(), dWrittenOff: c.rejectedAmount }, { reason: "\u0634\u0637\u0628 \u0627\u0644\u0645\u0631\u0641\u0648\u0636 \u0639\u0646\u062F \u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629" });
    }
    await addEvent(tx, ctx, c.id, "CLOSED", {}, { notes, fromStatus: c.status, toStatus: "CLOSED" });
    return "CLOSED";
  });
}
async function addNote(tx, ctx, id, notes) {
  await lockClaim(tx, id);
  await addEvent(tx, ctx, id, "NOTE", {}, { notes });
  await (0, import_audit.audit)(tx, ctx, { action: "insurance.claim.note", entityType: "insurance_claim", entityId: id, summary: `\u0645\u0644\u0627\u062D\u0638\u0629 \u0639\u0644\u0649 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629: ${notes}` });
}
async function recordCompanyPayment(tx, ctx, input) {
  const company = await tx.insuranceCompany.findUnique({ where: { id: input.companyId } });
  if (!company) throw (0, import_errors.notFound)("\u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  const method = await tx.paymentMethod.findFirst({ where: { id: input.methodId, isActive: true } });
  if (!method) throw (0, import_errors.badRequest)("\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u0629");
  if (method.requiresReference && !input.reference) throw (0, import_errors.badRequest)(`\u0631\u0642\u0645 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0645\u0637\u0644\u0648\u0628 \u0644\u0644\u062F\u0641\u0639 \u0639\u0628\u0631 ${method.name}`);
  checkCompanyPaidAt(ctx, input.paidAt);
  const lines = input.allocations.map((a) => ({ ...a, amount: (0, import_money.r3)(a.amount) })).filter((a) => a.amount.gt(0));
  if (!lines.length) throw (0, import_errors.badRequest)("\u0648\u0632\u0651\u0639 \u0627\u0644\u0645\u0628\u0644\u063A \u0639\u0644\u0649 \u0645\u0637\u0627\u0644\u0628\u0629 \u0648\u0627\u062D\u062F\u0629 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644");
  if (new Set(lines.map((l) => l.claimId)).size !== lines.length) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 \u0645\u0643\u0631\u0631\u0629 \u0641\u064A \u0627\u0644\u062A\u0648\u0632\u064A\u0639");
  const total = lines.reduce((t, l) => t.add(l.amount), (0, import_money.D)(0));
  const n = await (0, import_counters.nextCounter)(tx, "insurance-receipt");
  const payment = await tx.insurancePayment.create({
    data: {
      receiptNumber: `INS-${(0, import_counters.pad)(n, 6)}`,
      companyId: company.id,
      amount: total,
      methodId: method.id,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      paidAt: input.paidAt ?? /* @__PURE__ */ new Date(),
      receivedById: ctx.userId
    }
  });
  for (const l of lines) {
    const c = await lockClaim(tx, l.claimId);
    if (c.companyId !== company.id) throw (0, import_errors.badRequest)(`\u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 ${c.claimNumber} \u0644\u0627 \u062A\u062E\u0635 \u0647\u0630\u0647 \u0627\u0644\u0634\u0631\u0643\u0629`);
    notCancelled(c);
    const unpaidApproved = (0, import_money.D)(c.approvedAmount).sub(c.paidAmount);
    if (l.amount.gt(unpaidApproved.add(c.pendingAmount))) throw (0, import_errors.badRequest)(`\u0627\u0644\u0645\u0628\u0644\u063A \u0639\u0644\u0649 ${c.claimNumber} \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0645\u0633\u062A\u062D\u0642 (${unpaidApproved.add(c.pendingAmount).toNumber()})`);
    const alloc = await tx.insurancePaymentAllocation.create({ data: { paymentId: payment.id, claimId: c.id, amount: l.amount } });
    if (l.amount.gt(unpaidApproved)) {
      await addEvent(tx, ctx, c.id, "DECISION", { dApproved: l.amount.sub(unpaidApproved) }, { allocationId: alloc.id, notes: `\u0627\u0639\u062A\u0645\u0627\u062F \u0636\u0645\u0646\u064A \u0645\u0639 \u0627\u0644\u062F\u0641\u0639\u0629 ${payment.receiptNumber}`, fromStatus: c.status });
    }
    await addEvent(tx, ctx, c.id, "PAYMENT", { dPaid: l.amount }, { allocationId: alloc.id, notes: `\u062F\u0641\u0639\u0629 ${payment.receiptNumber}${input.reference ? ` \u2014 \u0645\u0631\u062C\u0639 ${input.reference}` : ""}`, fromStatus: c.status });
    if (["DRAFT", "READY"].includes(c.workflowStatus)) await tx.insuranceClaim.update({ where: { id: c.id }, data: { workflowStatus: "SUBMITTED", submittedAt: c.submittedAt ?? payment.paidAt } });
    await recomputeClaim(tx, c.id);
  }
  await (0, import_audit.audit)(tx, ctx, {
    action: "insurance.payment.create",
    entityType: "insurance_payment",
    entityId: payment.id,
    summary: `\u062F\u0641\u0639\u0629 ${payment.receiptNumber} \u0645\u0646 ${company.nameAr} \u0628\u0642\u064A\u0645\u0629 ${total.toNumber()} (${method.name}) \u0639\u0644\u0649 ${lines.length} \u0645\u0637\u0627\u0644\u0628\u0629`,
    after: { amount: total.toNumber(), method: method.name, reference: input.reference, allocations: lines.map((l) => ({ claimId: l.claimId, amount: l.amount.toNumber() })) }
  });
  await (0, import_link.enqueue)(tx, "ins-payment", payment.id);
  return payment;
}
async function voidCompanyPayment(tx, ctx, paymentId, reason) {
  const p = await tx.insurancePayment.findUnique({ where: { id: paymentId }, include: { allocations: true } });
  if (!p) throw (0, import_errors.notFound)();
  if (p.voidedAt) throw (0, import_errors.badRequest)("\u0627\u0644\u062F\u0641\u0639\u0629 \u0645\u0644\u063A\u0627\u0629 \u0645\u0633\u0628\u0642\u0627\u064B");
  await tx.insurancePayment.update({ where: { id: p.id }, data: { voidedAt: /* @__PURE__ */ new Date(), voidedById: ctx.userId, voidReason: reason } });
  await (0, import_link.enqueue)(tx, "ins-payment", p.id);
  for (const a of p.allocations) {
    await lockClaim(tx, a.claimId);
    await tx.insuranceClaimEvent.updateMany({ where: { allocationId: a.id, voidedAt: null }, data: { voidedAt: /* @__PURE__ */ new Date() } });
    await recomputeClaim(tx, a.claimId);
  }
  await (0, import_audit.audit)(tx, ctx, { action: "insurance.payment.void", entityType: "insurance_payment", entityId: p.id, summary: `\u0625\u0644\u063A\u0627\u0621 \u062F\u0641\u0639\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 ${p.receiptNumber} (${(0, import_money.D)(p.amount).toNumber()}): ${reason}`, before: { status: "active" }, after: { status: "voided", reason } });
}
function checkCompanyPaidAt(ctx, when) {
  if (!when) return;
  const day = (0, import_dates.ymd)(when);
  if (day > (0, import_dates.ymd)(/* @__PURE__ */ new Date())) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0646 \u064A\u0643\u0648\u0646 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0642\u0628\u0636 \u0641\u064A \u0627\u0644\u0645\u0633\u062A\u0642\u0628\u0644");
  if (day < (0, import_dates.ymd)(/* @__PURE__ */ new Date()) && !(0, import_context.can)(ctx, "payments.backdate")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u062D\u062F\u064A\u062F \u062A\u0627\u0631\u064A\u062E \u0633\u0627\u0628\u0642 \u0644\u0644\u0642\u0628\u0636");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  WORKFLOW,
  addNote,
  assertClaimEditable,
  cancelClaimWithInvoice,
  closeClaim,
  createClaimForInvoice,
  deriveStatus,
  markReady,
  markResubmissionRequired,
  markUnderReview,
  recomputeClaim,
  recordCompanyPayment,
  recordDecision,
  resubmitClaim,
  submitClaim,
  syncClaimWithInvoice,
  transferToPatient,
  voidCompanyPayment,
  writeOff
});
