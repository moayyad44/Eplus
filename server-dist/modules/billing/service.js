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
var service_exports = {};
__export(service_exports, {
  addPayment: () => addPayment,
  buildInvoice: () => buildInvoice,
  cancelInvoice: () => cancelInvoice,
  changeInvoiceDate: () => changeInvoiceDate,
  changePaymentDate: () => changePaymentDate,
  editIssuedInvoice: () => editIssuedInvoice,
  issueInvoice: () => issueInvoice,
  overpaidOf: () => overpaidOf,
  recomputeInvoice: () => recomputeInvoice,
  requestedInvoiceDate: () => requestedInvoiceDate,
  templateAllowed: () => templateAllowed
});
module.exports = __toCommonJS(service_exports);
var import_client = require("@prisma/client");
var import_context = require("../../auth/context");
var import_audit = require("../../lib/audit");
var import_counters = require("../../lib/counters");
var import_errors = require("../../lib/errors");
var import_money = require("../../lib/money");
var import_settings = require("../../lib/settings");
var import_dates = require("../../lib/dates");
var import_service = require("../inventory/service");
var import_link = require("../accounting/link");
var import_visa = require("../accounting/visa");
var import_service2 = require("../visits/service");
var import_coverage = require("../insurance/coverage");
var import_claims = require("../insurance/claims");
var import_service3 = require("../einvoice/service");
var import_earn = require("../ecoin/earn");
var import_service4 = require("../whatsapp/service");
function templateAllowed(ctx, t) {
  return ctx.roleKey === "admin" || t.allowedRoleKeys.includes(ctx.roleKey) || t.allowedUserIds.includes(ctx.userId);
}
async function buildInvoice(tx, ctx, input) {
  const patient = await tx.patient.findFirst({ where: { id: input.patientId, deletedAt: null } });
  if (!patient) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (!input.visitId && (await (0, import_settings.getSetting)("financial", tx)).requireVisit && !(0, import_context.can)(ctx, "invoices.without_visit")) {
    throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u062A\u062D\u062A\u0627\u062C \u0632\u064A\u0627\u0631\u0629: \u0627\u0641\u062A\u062D \u0632\u064A\u0627\u0631\u0629 \u0644\u0644\u0645\u0631\u064A\u0636 \u0648\u0623\u0646\u0634\u0626 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0646\u0647\u0627 (\u0623\u0648 \u0627\u0637\u0644\u0628 \u0635\u0644\u0627\u062D\u064A\u0629 \xAB\u0641\u0627\u062A\u0648\u0631\u0629 \u0628\u062F\u0648\u0646 \u0632\u064A\u0627\u0631\u0629\xBB)");
  }
  let doctorId = input.doctorId ?? null;
  let payer = input.payerType ?? "SELF_PAY";
  let membershipId = input.patientInsuranceId ?? null;
  if (input.visitId) {
    const visit = await tx.visit.findUnique({ where: { id: input.visitId } });
    if (!visit || visit.patientId !== patient.id) throw (0, import_errors.badRequest)("\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0644\u0627 \u062A\u062E\u0635 \u0647\u0630\u0627 \u0627\u0644\u0645\u0631\u064A\u0636");
    doctorId = doctorId ?? visit.doctorId;
    if (!input.payerType) {
      payer = visit.payerType === "INSURANCE" ? "INSURANCE" : "SELF_PAY";
      membershipId = membershipId ?? visit.patientInsuranceId;
    }
  }
  let membership = null;
  if (payer === "INSURANCE") {
    if (!membershipId) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u062A\u0623\u0645\u064A\u0646 \u0627\u0644\u0645\u0631\u064A\u0636 \u0623\u0648 \u0627\u062E\u062A\u0631 \u0627\u0644\u062F\u0641\u0639 \u0627\u0644\u0646\u0642\u062F\u064A");
    membership = await (0, import_coverage.usableMembership)(tx, patient.id, membershipId);
  }
  let template = input.templateId ? await tx.invoiceTemplate.findFirst({ where: { id: input.templateId, isActive: true }, include: { items: true } }) : await tx.invoiceTemplate.findFirst({ where: { isDefault: true, isActive: true }, include: { items: true } });
  if (input.templateId && !template) throw (0, import_errors.badRequest)("\u0646\u0645\u0648\u0630\u062C \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D");
  if (template && !templateAllowed(ctx, template)) {
    const kept = input.excludeInvoiceId && (await tx.invoice.findUnique({ where: { id: input.excludeInvoiceId }, select: { templateId: true } }))?.templateId === template.id;
    if (input.templateId && !kept) throw (0, import_errors.forbidden)(`\u063A\u064A\u0631 \u0645\u0633\u0645\u0648\u062D \u0644\u0643 \u0628\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0646\u0645\u0648\u0630\u062C \xAB${template.name}\xBB`);
    if (!input.templateId) template = null;
  }
  const lines = [...input.items];
  const mandatory = template?.items.filter((i) => i.isMandatory) ?? [];
  for (const m of mandatory) {
    const existing = lines.find((l) => l.serviceId === m.serviceId);
    if (!existing) lines.unshift({ serviceId: m.serviceId, quantity: (0, import_money.D)(m.quantity).toNumber() });
    else if (existing.quantity < (0, import_money.D)(m.quantity).toNumber()) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0642\u0644\u064A\u0644 \u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0627\u062F\u0629 \u0627\u0644\u0625\u062C\u0628\u0627\u0631\u064A\u0629 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u0646\u0645\u0648\u0630\u062C");
  }
  if (!lines.length) throw (0, import_errors.badRequest)("\u0623\u0636\u0641 \u0645\u0627\u062F\u0629 \u0648\u0627\u062D\u062F\u0629 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0644\u0644\u0641\u0627\u062A\u0648\u0631\u0629");
  const services = await tx.service.findMany({ where: { id: { in: lines.map((l) => l.serviceId) }, deletedAt: null } });
  const byId = new Map(services.map((s) => [s.id, s]));
  const mandatoryIds = new Set(mandatory.map((m) => m.serviceId));
  let subtotal = (0, import_money.D)(0), itemsDiscount = (0, import_money.D)(0), taxTotal = (0, import_money.D)(0), linesTotal = (0, import_money.D)(0);
  const items = lines.map((l, idx) => {
    const s = byId.get(l.serviceId);
    if (!s) throw (0, import_errors.badRequest)("\u0625\u062D\u062F\u0649 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062E\u062F\u0645\u0627\u062A");
    if (!s.isActive && !mandatoryIds.has(s.id)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0645\u0627\u062F\u0629 "${s.name}" \u063A\u064A\u0631 \u0645\u0641\u0639\u0644\u0629`);
    if (!(l.quantity > 0)) throw (0, import_errors.badRequest)("\u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631");
    const basePrice = membership ? (0, import_coverage.contractPrice)(membership.contract.rules, s) : (0, import_money.D)(s.price);
    let unitPrice = basePrice;
    if (l.unitPrice != null && !(0, import_money.D)(l.unitPrice).eq(basePrice)) {
      if (!s.allowPriceEdit && !(0, import_context.can)(ctx, "invoices.price_override")) throw (0, import_errors.forbidden)(`\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u0639\u062F\u064A\u0644 \u0633\u0639\u0631 "${s.name}"`);
      unitPrice = (0, import_money.D)(l.unitPrice);
    }
    const qty = (0, import_money.D)(l.quantity);
    const gross = (0, import_money.r3)(unitPrice.mul(qty));
    const discount = (0, import_money.r3)(l.discount ?? 0);
    if (discount.gt(0) && !(0, import_context.can)(ctx, "invoices.discount")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0645\u0646\u062D \u0627\u0644\u062E\u0635\u0645");
    if (discount.lt(0) || discount.gt(gross)) throw (0, import_errors.badRequest)(`\u062E\u0635\u0645 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0639\u0644\u0649 "${s.name}"`);
    const net = gross.sub(discount);
    const taxAmount = (0, import_money.r3)(net.mul(s.taxRate).div(100));
    const lineTotal = net.add(taxAmount);
    subtotal = subtotal.add(gross);
    itemsDiscount = itemsDiscount.add(discount);
    taxTotal = taxTotal.add(taxAmount);
    linesTotal = linesTotal.add(lineTotal);
    return {
      serviceId: s.id,
      description: s.name,
      category: s.category,
      quantity: qty,
      unitPrice,
      discount,
      taxRate: s.taxRate,
      taxAmount,
      lineTotal,
      isMandatory: mandatoryIds.has(s.id),
      sortOrder: idx,
      coveragePercent: null,
      insuranceShare: (0, import_money.D)(0),
      patientShare: lineTotal,
      authorizationId: null,
      coverageNote: null,
      _service: s,
      _input: l
    };
  });
  let warnings = [];
  let coverage = null;
  if (membership) {
    coverage = await (0, import_coverage.computeCoverage)(tx, ctx, membership, items.map((i) => ({
      service: i._service,
      quantity: i.quantity,
      lineTotal: i.lineTotal,
      overrideApproval: i._input.overrideApproval,
      insuranceShare: i._input.insuranceShare
    })), { visitId: input.visitId, excludeInvoiceId: input.excludeInvoiceId });
    coverage.lines.forEach((c, k) => Object.assign(items[k], {
      coveragePercent: c.coveragePercent,
      insuranceShare: c.insuranceShare,
      patientShare: c.patientShare,
      authorizationId: c.authorizationId,
      coverageNote: c.coverageNote
    }));
    warnings = coverage.warnings;
  }
  const insuranceShare = items.reduce((t, i) => t.add(i.insuranceShare), (0, import_money.D)(0));
  const linesPatient = linesTotal.sub(insuranceShare);
  const invoiceDiscount = (0, import_money.r3)(input.invoiceDiscount ?? 0);
  if (invoiceDiscount.gt(0) && !(0, import_context.can)(ctx, "invoices.discount")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0645\u0646\u062D \u0627\u0644\u062E\u0635\u0645");
  if (invoiceDiscount.lt(0) || invoiceDiscount.gt(linesPatient)) throw (0, import_errors.badRequest)(membership ? "\u0627\u0644\u062E\u0635\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u062D\u0635\u0629 \u0627\u0644\u0645\u0631\u064A\u0636" : "\u0627\u0644\u062E\u0635\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0642\u064A\u0645\u0629 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629");
  const total = linesTotal.sub(invoiceDiscount);
  const patientShare = linesPatient.sub(invoiceDiscount);
  return {
    header: {
      patientId: patient.id,
      visitId: input.visitId ?? null,
      doctorId,
      templateId: template?.id ?? null,
      notes: input.notes ?? null,
      subtotal,
      itemsDiscount,
      invoiceDiscount,
      discountTotal: itemsDiscount.add(invoiceDiscount),
      taxTotal,
      total,
      balance: patientShare,
      payerType: membership ? "INSURANCE" : "SELF_PAY",
      patientInsuranceId: membership?.id ?? null,
      insuranceCompanyId: membership?.companyId ?? null,
      insuranceContractId: membership?.contractId ?? null,
      insuranceMemberId: membership?.memberId ?? null,
      patientShare,
      insuranceShare
    },
    items: items.map(({ _service, _input, ...rest }) => rest),
    // eslint-disable-line @typescript-eslint/no-unused-vars
    warnings,
    insurance: membership && coverage ? {
      company: membership.contract.company.nameAr,
      contract: membership.contract.name,
      memberId: membership.memberId,
      limit: coverage.limit.limit,
      used: coverage.limit.used,
      remaining: coverage.limit.remaining,
      lines: coverage.lines.map((c) => ({ requiresApproval: c.requiresApproval, requiresReport: c.requiresReport, approvalMissing: c.approvalMissing }))
    } : null
  };
}
async function moveStockForInvoice(tx, ctx, invoiceId, invoiceNumber, reverse, reason = "\u0625\u0644\u063A\u0627\u0621 \u0641\u0627\u062A\u0648\u0631\u0629") {
  if (reverse) {
    const moves = await tx.inventoryTransaction.findMany({ where: { referenceType: "invoice", referenceId: invoiceId, type: { in: ["SALE", "SALE_REVERSAL"] } }, orderBy: { createdAt: "asc" } });
    const out = /* @__PURE__ */ new Map();
    for (const m of moves) {
      const k = `${m.itemId}|${m.warehouseId}`;
      const cur = out.get(k) ?? { itemId: m.itemId, warehouseId: m.warehouseId, q: (0, import_money.D)(0) };
      cur.q = cur.q.sub(m.quantity);
      out.set(k, cur);
    }
    for (const o of out.values()) {
      if (o.q.lte(0)) continue;
      await (0, import_service.recordMovement)(tx, ctx, {
        itemId: o.itemId,
        type: "SALE_REVERSAL",
        quantity: o.q,
        warehouseId: o.warehouseId,
        reason,
        reference: invoiceNumber,
        referenceType: "invoice",
        referenceId: invoiceId
      });
    }
    return;
  }
  const items = await tx.invoiceItem.findMany({ where: { invoiceId }, include: { service: { select: { inventoryItemId: true } } } });
  if (!items.some((it) => it.service.inventoryItemId)) return;
  const wh = await (0, import_service.saleWarehouse)(tx);
  for (const it of items) {
    if (!it.service.inventoryItemId) continue;
    await (0, import_service.recordMovement)(tx, ctx, {
      itemId: it.service.inventoryItemId,
      type: "SALE",
      quantity: it.quantity,
      warehouseId: wh.id,
      reason: "\u0628\u064A\u0639 \u0639\u0628\u0631 \u0641\u0627\u062A\u0648\u0631\u0629",
      reference: invoiceNumber,
      referenceType: "invoice",
      referenceId: invoiceId
    });
  }
}
async function nextInvoiceNumber(tx, fin, issuedAt) {
  const year = issuedAt.getFullYear();
  if (fin.invoiceYearlyFrom && year >= fin.invoiceYearlyFrom) return `${fin.invoicePrefix}${year}-${(0, import_counters.pad)(await (0, import_counters.nextCounter)(tx, `invoice:${year}`), 6)}`;
  return `${fin.invoicePrefix}${(0, import_counters.pad)(await (0, import_counters.nextCounter)(tx, "invoice"), 6)}`;
}
async function issueInvoice(tx, ctx, invoiceId) {
  const inv = await tx.invoice.findUnique({ where: { id: invoiceId } });
  if (!inv) throw (0, import_errors.notFound)();
  if (inv.status !== "DRAFT") throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0635\u0627\u062F\u0631\u0629 \u0645\u0633\u0628\u0642\u0627\u064B");
  if (inv.patientInsuranceId) await (0, import_coverage.usableMembership)(tx, inv.patientId, inv.patientInsuranceId);
  const fin = await (0, import_settings.getSetting)("financial", tx);
  const recordedAt = /* @__PURE__ */ new Date();
  const issuedAt = inv.issuedAt ?? recordedAt;
  const invoiceNumber = await nextInvoiceNumber(tx, fin, issuedAt);
  const updated = await tx.invoice.update({
    where: { id: inv.id },
    data: {
      invoiceNumber,
      issuedAt,
      issuedRecordedAt: recordedAt,
      status: (0, import_money.D)(inv.patientShare).eq(0) ? "PAID" : "ISSUED",
      dueDate: fin.invoiceDueDays > 0 ? (0, import_dates.addDays)(recordedAt, fin.invoiceDueDays) : recordedAt
    }
  });
  await moveStockForInvoice(tx, ctx, inv.id, invoiceNumber, false);
  await (0, import_audit.audit)(tx, ctx, {
    action: "invoice.issue",
    entityType: "invoice",
    entityId: inv.id,
    summary: `\u0625\u0635\u062F\u0627\u0631 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${invoiceNumber} \u0628\u0642\u064A\u0645\u0629 ${(0, import_money.D)(inv.total).toNumber()}${(0, import_dates.ymd)(issuedAt) !== (0, import_dates.ymd)(recordedAt) ? ` \u0628\u062A\u0627\u0631\u064A\u062E ${(0, import_dates.ymd)(issuedAt)}` : ""}${(0, import_money.D)(inv.insuranceShare).gt(0) ? ` (\u062D\u0635\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 ${(0, import_money.D)(inv.insuranceShare).toNumber()}\u060C \u062D\u0635\u0629 \u0627\u0644\u0645\u0631\u064A\u0636 ${(0, import_money.D)(inv.patientShare).toNumber()})` : ""}`
  });
  await (0, import_claims.createClaimForInvoice)(tx, ctx, inv.id);
  await (0, import_service3.prepareSaleDocs)(tx, ctx, inv.id);
  await (0, import_earn.awardForInvoice)(tx, ctx, inv.id);
  await (0, import_link.enqueue)(tx, "invoice", inv.id);
  await (0, import_service4.queueInvoiceThanks)(tx, inv.id, ctx.userId);
  if (updated.status === "PAID" && inv.visitId) {
    const visit = await tx.visit.findUnique({ where: { id: inv.visitId }, select: { status: true } });
    if (visit?.status === "WAITING_PAYMENT") await (0, import_service2.changeVisitStatus)(tx, ctx, inv.visitId, "COMPLETED", "\u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u0628\u0644\u063A \u0639\u0644\u0649 \u0627\u0644\u0645\u0631\u064A\u0636", { system: true });
  }
  return updated;
}
async function editIssuedInvoice(tx, ctx, invoiceId, input) {
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
  const before = await tx.invoice.findUnique({ where: { id: invoiceId }, include: { items: true } });
  if (!before) throw (0, import_errors.notFound)();
  if (!(0, import_context.can)(ctx, "invoices.edit_issued")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u0639\u062F\u064A\u0644 \u0641\u0627\u062A\u0648\u0631\u0629 \u0635\u0627\u062F\u0631\u0629");
  if (before.status === "DRAFT" || before.status === "CANCELLED" || !before.invoiceNumber || !before.issuedAt) throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0644\u064A\u0633\u062A \u0635\u0627\u062F\u0631\u0629");
  if (before.payerType !== "INSURANCE") throw (0, import_errors.badRequest)("\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0635\u0627\u062F\u0631\u0629 \u0645\u062A\u0627\u062D \u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 \u0641\u0642\u0637. \u0644\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u0627\u0644\u0646\u0642\u062F\u064A\u0629: \u0623\u0644\u063A\u0650 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0648\u0623\u0635\u062F\u0631 \u063A\u064A\u0631\u0647\u0627");
  if (input.patientId !== before.patientId) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u063A\u064A\u064A\u0631 \u0627\u0644\u0645\u0631\u064A\u0636 \u0641\u064A \u0641\u0627\u062A\u0648\u0631\u0629 \u0635\u0627\u062F\u0631\u0629");
  if (await tx.eInvoice.count({ where: { invoiceId, status: { not: "VOID" } } })) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629: \u0644\u0647\u0627 \u0645\u0633\u062A\u0646\u062F \u0641\u064A \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A. \u0623\u0644\u063A\u0650\u0647\u0627 \u0648\u0623\u0635\u062F\u0631 \u063A\u064A\u0631\u0647\u0627");
  await (0, import_claims.assertClaimEditable)(tx, invoiceId);
  const day = (0, import_dates.dateOnly)((0, import_dates.ymd)(before.issuedAt));
  if (await tx.fiscalPeriod.findFirst({ where: { status: "CLOSED", startDate: { lte: day }, endDate: { gte: day } } })) throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u062A\u0631\u0629 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u064A\u0629 \u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0642\u0641\u0644\u0629\u061B \u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644\u0647\u0627");
  const built = await buildInvoice(tx, ctx, { ...input, visitId: before.visitId, excludeInvoiceId: invoiceId });
  await moveStockForInvoice(tx, ctx, invoiceId, before.invoiceNumber, true, import_link.EDIT_REVERSAL);
  await tx.insuranceClaimItem.deleteMany({ where: { claim: { invoiceId } } });
  await tx.invoiceItem.deleteMany({ where: { invoiceId } });
  await tx.invoice.update({ where: { id: invoiceId }, data: { ...built.header, visitId: before.visitId, items: { create: built.items } } });
  await moveStockForInvoice(tx, ctx, invoiceId, before.invoiceNumber, false);
  const after = await recomputeInvoice(tx, invoiceId);
  await (0, import_claims.syncClaimWithInvoice)(tx, ctx, invoiceId);
  await (0, import_audit.audit)(tx, ctx, {
    action: "invoice.edit_issued",
    entityType: "invoice",
    entityId: invoiceId,
    summary: `\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0635\u0627\u062F\u0631\u0629 ${before.invoiceNumber}: ${(0, import_money.D)(before.total).toNumber()} \u2190 ${(0, import_money.D)(after.total).toNumber()} (\u062D\u0635\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 ${(0, import_money.D)(before.insuranceShare).toNumber()} \u2190 ${(0, import_money.D)(after.insuranceShare).toNumber()}\u060C \u062D\u0635\u0629 \u0627\u0644\u0645\u0631\u064A\u0636 ${(0, import_money.D)(before.patientShare).toNumber()} \u2190 ${(0, import_money.D)(after.patientShare).toNumber()})`,
    before: { total: before.total, insuranceShare: before.insuranceShare, patientShare: before.patientShare, items: before.items.map((i) => ({ d: i.description, q: i.quantity, p: i.unitPrice, ins: i.insuranceShare })) },
    after: { total: after.total, insuranceShare: after.insuranceShare, patientShare: after.patientShare, items: built.items.map((i) => ({ d: i.description, q: i.quantity, p: i.unitPrice, ins: i.insuranceShare })) }
  });
  await (0, import_link.enqueue)(tx, "invoice", invoiceId);
  await (0, import_link.enqueueInvoicePayments)(tx, invoiceId);
  return after;
}
async function recomputeInvoice(tx, invoiceId) {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  const sums = await tx.payment.groupBy({ by: ["type"], where: { invoiceId, voidedAt: null }, _sum: { amount: true } });
  const paid = (0, import_money.D)(sums.find((s) => s.type === "PAYMENT")?._sum.amount);
  const refunded = (0, import_money.D)(sums.find((s) => s.type === "REFUND")?._sum.amount);
  const owed = (0, import_money.D)(inv.patientShare).add(inv.transferredFromInsurance);
  const balance = import_client.Prisma.Decimal.max(owed.sub(paid), 0);
  let status = inv.status;
  if (!["DRAFT", "CANCELLED"].includes(inv.status)) {
    if (refunded.gt(0) && refunded.gte(paid)) status = "REFUNDED";
    else if (balance.eq(0)) status = "PAID";
    else if (inv.dueDate && inv.dueDate < /* @__PURE__ */ new Date() && paid.lt(owed)) status = "OVERDUE";
    else if (paid.gt(0)) status = "PARTIALLY_PAID";
    else status = "ISSUED";
  }
  return tx.invoice.update({ where: { id: invoiceId }, data: { paidAmount: paid, refundedAmount: refunded, balance, status } });
}
async function addPayment(tx, ctx, invoiceId, p, type = "PAYMENT") {
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
  const inv = await tx.invoice.findUnique({ where: { id: invoiceId } });
  if (!inv) throw (0, import_errors.notFound)("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  if (inv.status === "DRAFT") throw (0, import_errors.badRequest)("\u064A\u062C\u0628 \u0625\u0635\u062F\u0627\u0631 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0642\u0628\u0644 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u0641\u0639");
  if (inv.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0644\u063A\u0627\u0629");
  const method = await tx.paymentMethod.findFirst({ where: { id: p.methodId, isActive: true } });
  if (!method) throw (0, import_errors.badRequest)("\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u0629");
  if (method.requiresReference && !p.reference) throw (0, import_errors.badRequest)(`\u0631\u0642\u0645 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0645\u0637\u0644\u0648\u0628 \u0644\u0644\u062F\u0641\u0639 \u0639\u0628\u0631 ${method.name}`);
  const amount = (0, import_money.r3)(p.amount);
  if (amount.lte(0)) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0628\u0644\u063A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631");
  if (type === "PAYMENT" && (0, import_money.D)(inv.balance).lte(0)) throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u062F\u0641\u0648\u0639\u0629 \u0628\u0627\u0644\u0643\u0627\u0645\u0644");
  const over = type === "PAYMENT" ? import_client.Prisma.Decimal.max(amount.sub(inv.balance), 0) : (0, import_money.D)(0);
  if (type === "REFUND" && amount.gt((0, import_money.D)(inv.paidAmount).sub(inv.refundedAmount))) throw (0, import_errors.badRequest)("\u0645\u0628\u0644\u063A \u0627\u0644\u0625\u0631\u062C\u0627\u0639 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u062F\u0641\u0648\u0639");
  const paidAt = p.paidAt ?? /* @__PURE__ */ new Date();
  if (p.paidAt) await checkPaidAt(tx, ctx, inv, paidAt, type);
  const fin = await (0, import_settings.getSetting)("financial", tx);
  const n = await (0, import_counters.nextCounter)(tx, "receipt");
  const payment = await tx.payment.create({
    data: {
      receiptNumber: `${type === "REFUND" ? "RF-" : fin.receiptPrefix}${(0, import_counters.pad)(n, 6)}`,
      invoiceId: inv.id,
      patientId: inv.patientId,
      type,
      amount,
      methodId: method.id,
      reference: p.reference ?? null,
      notes: p.notes ?? null,
      paidAt,
      receivedById: ctx.userId
    },
    include: { method: true }
  });
  const updated = await recomputeInvoice(tx, inv.id);
  await (0, import_audit.audit)(tx, ctx, {
    action: type === "REFUND" ? "payment.refund" : "payment.create",
    entityType: "invoice",
    entityId: inv.id,
    summary: `${type === "REFUND" ? "\u0625\u0631\u062C\u0627\u0639" : "\u062F\u0641\u0639\u0629"} ${amount.toNumber()} (${method.name}) \u0639\u0644\u0649 ${inv.invoiceNumber} \u2014 \u0625\u064A\u0635\u0627\u0644 ${payment.receiptNumber}${over.gt(0) ? ` \u2014 \u0632\u064A\u0627\u062F\u0629 ${over.toNumber()}` : ""}`,
    before: { paidAmount: (0, import_money.D)(inv.paidAmount).toNumber(), balance: (0, import_money.D)(inv.balance).toNumber(), status: inv.status },
    after: { paidAmount: (0, import_money.D)(updated.paidAmount).toNumber(), balance: (0, import_money.D)(updated.balance).toNumber(), status: updated.status }
  });
  if (type === "PAYMENT" && updated.status === "PAID" && inv.visitId) {
    const visit = await tx.visit.findUnique({ where: { id: inv.visitId }, select: { status: true } });
    if (visit?.status === "WAITING_PAYMENT") await (0, import_service2.changeVisitStatus)(tx, ctx, inv.visitId, "COMPLETED", "\u062A\u0645 \u0627\u0644\u062F\u0641\u0639", { system: true });
  }
  await (0, import_link.enqueueInvoicePayments)(tx, inv.id);
  await (0, import_visa.trackVisa)(tx, "payment", payment.id);
  return { payment, invoice: updated };
}
async function cancelInvoice(tx, ctx, invoiceId, reason) {
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
  const inv = await tx.invoice.findUnique({ where: { id: invoiceId } });
  if (!inv) throw (0, import_errors.notFound)();
  if (inv.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0644\u063A\u0627\u0629 \u0645\u0633\u0628\u0642\u0627\u064B");
  const netPaid = (0, import_money.D)(inv.paidAmount).sub(inv.refundedAmount);
  if (netPaid.gt(0)) throw new import_errors.AppError(409, "HAS_PAYMENTS", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0621 \u0641\u0627\u062A\u0648\u0631\u0629 \u0639\u0644\u064A\u0647\u0627 \u0645\u062F\u0641\u0648\u0639\u0627\u062A. \u0642\u0645 \u0628\u0625\u0631\u062C\u0627\u0639 \u0627\u0644\u0645\u0628\u0644\u063A \u0623\u0648\u0644\u0627\u064B");
  await (0, import_service3.onInvoiceCancel)(tx, ctx, inv.id, reason);
  await (0, import_earn.clawbackForInvoice)(tx, ctx, inv.id, reason);
  await (0, import_claims.cancelClaimWithInvoice)(tx, ctx, inv.id, reason);
  const updated = await tx.invoice.update({
    where: { id: inv.id },
    data: { status: "CANCELLED", cancelledAt: /* @__PURE__ */ new Date(), cancelledById: ctx.userId, cancelReason: reason, balance: 0 }
  });
  if (inv.invoiceNumber) await moveStockForInvoice(tx, ctx, inv.id, inv.invoiceNumber, true);
  await (0, import_service4.cancelInvoiceMessages)(tx, inv.id);
  await (0, import_audit.audit)(tx, ctx, { action: "invoice.cancel", entityType: "invoice", entityId: inv.id, summary: `\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber ?? "(\u0645\u0633\u0648\u062F\u0629)"}: ${reason}`, before: { status: inv.status }, after: { status: "CANCELLED", reason } });
  await (0, import_link.enqueue)(tx, "invoice-cancel", inv.id);
  return updated;
}
const onDay = (day, time) => {
  const d = /* @__PURE__ */ new Date(`${day}T00:00:00`);
  d.setHours(time.getHours(), time.getMinutes(), time.getSeconds(), 0);
  return d;
};
function requestedInvoiceDate(ctx, day, current = null) {
  if (!day) return current;
  const today = (0, import_dates.ymd)(/* @__PURE__ */ new Date());
  if (day > today) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0646 \u064A\u0643\u0648\u0646 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0641\u064A \u0627\u0644\u0645\u0633\u062A\u0642\u0628\u0644");
  if (current && (0, import_dates.ymd)(current) === day) return current;
  if (day === today) return null;
  if (!(0, import_context.can)(ctx, "invoices.backdate")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u062D\u062F\u064A\u062F \u062A\u0627\u0631\u064A\u062E \u0633\u0627\u0628\u0642 \u0644\u0644\u0641\u0627\u062A\u0648\u0631\u0629");
  return onDay(day, /* @__PURE__ */ new Date());
}
async function changeInvoiceDate(tx, ctx, invoiceId, day, reason) {
  if (!(0, import_context.can)(ctx, "invoices.backdate")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u0639\u062F\u064A\u0644 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629");
  const inv = await tx.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      claim: { select: { claimNumber: true, status: true } },
      payments: { where: { voidedAt: null, type: "PAYMENT" }, orderBy: { paidAt: "asc" }, take: 1, select: { paidAt: true, receiptNumber: true } }
    }
  });
  if (!inv) throw (0, import_errors.notFound)();
  if (inv.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u062A\u0627\u0631\u064A\u062E \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0644\u063A\u0627\u0629");
  if (day > (0, import_dates.ymd)(/* @__PURE__ */ new Date())) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0646 \u064A\u0643\u0648\u0646 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0641\u064A \u0627\u0644\u0645\u0633\u062A\u0642\u0628\u0644");
  const old = inv.issuedAt ?? inv.createdAt;
  if ((0, import_dates.ymd)(old) === day) throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062C\u062F\u064A\u062F \u0645\u0637\u0627\u0628\u0642 \u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u062D\u0627\u0644\u064A");
  if (inv.claim && !["DRAFT", "READY", "CANCELLED"].includes(inv.claim.status)) {
    throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u062A\u0627\u0631\u064A\u062E: \u0645\u0637\u0627\u0644\u0628\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646 ${inv.claim.claimNumber} \u0623\u064F\u0631\u0633\u0644\u062A \u0644\u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0623\u0645\u064A\u0646. \u064A\u062C\u0628 \u0645\u0639\u0627\u0644\u062C\u0629 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629 \u0623\u0648\u0644\u0627\u064B (\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0648\u0625\u0635\u062F\u0627\u0631 \u0641\u0627\u062A\u0648\u0631\u0629 \u062C\u062F\u064A\u062F\u0629 \u0628\u0627\u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0635\u062D\u064A\u062D)`);
  }
  const first = inv.payments[0];
  if (first && (0, import_dates.ymd)(first.paidAt) < day) {
    throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u062C\u0639\u0644 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0628\u0639\u062F \u062A\u0627\u0631\u064A\u062E \u0623\u0648\u0644 \u062F\u0641\u0639\u0629 \u0639\u0644\u064A\u0647\u0627 (${(0, import_dates.ymd)(first.paidAt)}\u060C \u0633\u0646\u062F ${first.receiptNumber})`);
  }
  await (0, import_service3.onInvoiceDateChange)(tx, inv.id, day);
  const issuedAt = onDay(day, old);
  await tx.invoice.update({ where: { id: inv.id }, data: { issuedAt } });
  await (0, import_audit.audit)(tx, ctx, {
    action: "invoice.date_change",
    entityType: "invoice",
    entityId: inv.id,
    summary: `\u062A\u0639\u062F\u064A\u0644 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber ?? "(\u0645\u0633\u0648\u062F\u0629)"} \u0645\u0646 ${(0, import_dates.ymd)(old)} \u0625\u0644\u0649 ${day}${reason ? ` \u2014 \u0627\u0644\u0633\u0628\u0628: ${reason}` : ""}`,
    before: { invoiceNumber: inv.invoiceNumber, invoiceDate: (0, import_dates.ymd)(old) },
    after: { invoiceNumber: inv.invoiceNumber, invoiceDate: day, reason }
  });
  await (0, import_link.enqueue)(tx, "invoice", inv.id);
  return { oldDate: (0, import_dates.ymd)(old), newDate: day };
}
async function checkPaidAt(tx, ctx, inv, when, type, movingId) {
  const day = (0, import_dates.ymd)(when);
  if (day > (0, import_dates.ymd)(/* @__PURE__ */ new Date())) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0646 \u064A\u0643\u0648\u0646 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0642\u0628\u0636 \u0641\u064A \u0627\u0644\u0645\u0633\u062A\u0642\u0628\u0644");
  if (day < (0, import_dates.ymd)(/* @__PURE__ */ new Date()) && !(0, import_context.can)(ctx, "payments.backdate")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u062D\u062F\u064A\u062F \u062A\u0627\u0631\u064A\u062E \u0633\u0627\u0628\u0642 \u0644\u0644\u0642\u0628\u0636");
  const invDay = (0, import_dates.ymd)(inv.issuedAt ?? inv.createdAt);
  if (day < invDay) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0646 \u064A\u0643\u0648\u0646 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0642\u0628\u0636 \u0642\u0628\u0644 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (${invDay})`);
  const other = await tx.payment.findFirst({
    where: { invoiceId: inv.id, voidedAt: null, type: type === "REFUND" ? "PAYMENT" : "REFUND", ...movingId && { id: { not: movingId } } },
    orderBy: { paidAt: "asc" },
    select: { paidAt: true, receiptNumber: true }
  });
  if (!other) return;
  if (type === "REFUND" && day < (0, import_dates.ymd)(other.paidAt)) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0646 \u064A\u0643\u0648\u0646 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0625\u0631\u062C\u0627\u0639 \u0642\u0628\u0644 \u062A\u0627\u0631\u064A\u062E \u0623\u0648\u0644 \u062F\u0641\u0639\u0629 (${(0, import_dates.ymd)(other.paidAt)}\u060C \u0633\u0646\u062F ${other.receiptNumber})`);
  if (type === "PAYMENT" && movingId && day > (0, import_dates.ymd)(other.paidAt)) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u062C\u0639\u0644 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062F\u0641\u0639\u0629 \u0628\u0639\u062F \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0625\u0631\u062C\u0627\u0639 ${other.receiptNumber} (${(0, import_dates.ymd)(other.paidAt)})`);
}
async function changePaymentDate(tx, ctx, paymentId, day, reason) {
  if (!(0, import_context.can)(ctx, "payments.backdate")) throw (0, import_errors.forbidden)("\u0644\u0627 \u062A\u0645\u0644\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u062A\u0639\u062F\u064A\u0644 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0642\u0628\u0636");
  const p = await tx.payment.findUnique({ where: { id: paymentId }, include: { invoice: { select: { id: true, invoiceNumber: true, issuedAt: true, createdAt: true } } } });
  if (!p) throw (0, import_errors.notFound)();
  if (p.voidedAt) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u062A\u0627\u0631\u064A\u062E \u062F\u0641\u0639\u0629 \u0645\u0644\u063A\u0627\u0629");
  const old = (0, import_dates.ymd)(p.paidAt);
  if (old === day) throw (0, import_errors.badRequest)("\u0627\u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062C\u062F\u064A\u062F \u0645\u0637\u0627\u0628\u0642 \u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0642\u0628\u0636 \u0627\u0644\u062D\u0627\u0644\u064A");
  const paidAt = onDay(day, p.paidAt);
  await checkPaidAt(tx, ctx, p.invoice, paidAt, p.type, p.id);
  await tx.payment.update({ where: { id: p.id }, data: { paidAt } });
  await (0, import_audit.audit)(tx, ctx, {
    action: "payment.date_change",
    entityType: "payment",
    entityId: p.id,
    summary: `\u062A\u0639\u062F\u064A\u0644 \u062A\u0627\u0631\u064A\u062E ${p.type === "REFUND" ? "\u0627\u0644\u0625\u0631\u062C\u0627\u0639" : "\u0627\u0644\u0625\u064A\u0635\u0627\u0644"} ${p.receiptNumber} (\u0641\u0627\u062A\u0648\u0631\u0629 ${p.invoice.invoiceNumber}) \u0645\u0646 ${old} \u0625\u0644\u0649 ${day}${reason ? ` \u2014 \u0627\u0644\u0633\u0628\u0628: ${reason}` : ""}`,
    before: { paidAt: old },
    after: { paidAt: day, reason }
  });
  await (0, import_link.enqueueInvoicePayments)(tx, p.invoiceId);
  await (0, import_visa.trackVisa)(tx, "payment", p.id);
  return { receiptNumber: p.receiptNumber, oldDate: old, newDate: day };
}
const overpaidOf = (inv) => inv.status === "CANCELLED" ? 0 : Math.max(0, (0, import_money.D)(inv.paidAmount).sub(inv.refundedAmount).sub(inv.patientShare).sub(inv.transferredFromInsurance).toNumber());
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  addPayment,
  buildInvoice,
  cancelInvoice,
  changeInvoiceDate,
  changePaymentDate,
  editIssuedInvoice,
  issueInvoice,
  overpaidOf,
  recomputeInvoice,
  requestedInvoiceDate,
  templateAllowed
});
