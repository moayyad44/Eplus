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
var ubl_exports = {};
__export(ubl_exports, {
  ALLOWED_PERCENTS: () => ALLOWED_PERCENTS,
  buildXml: () => buildXml,
  isIncome: () => isIncome,
  isReceivable: () => isReceivable,
  lineAmounts: () => lineAmounts,
  totals: () => totals,
  typeCode: () => typeCode,
  validate: () => validate
});
module.exports = __toCommonJS(ubl_exports);
var import_client = require("@prisma/client");
const D = (v) => new import_client.Prisma.Decimal(v);
const R3 = (v) => v.toDecimalPlaces(3, import_client.Prisma.Decimal.ROUND_HALF_UP);
const ALLOWED_PERCENTS = [0, 1, 2, 3, 4, 5, 7, 8, 10, 16];
const typeCode = (scheme, receivable) => scheme === "INCOME" ? receivable ? "021" : "011" : receivable ? "022" : "012";
const isIncome = (t) => t.endsWith("1");
const isReceivable = (t) => t[1] === "2";
function lineAmounts(l) {
  const gross = D(l.quantity).mul(l.unitPrice);
  const extExact = gross.sub(l.discount);
  const ext = R3(extExact);
  const tax = R3(extExact.mul(l.taxPercent).div(100));
  return { gross, ext, tax, rounding: ext.add(tax) };
}
function totals(lines) {
  let gross = D(0), discount = D(0), tax = D(0), inclusive = D(0);
  for (const l of lines) {
    const a = lineAmounts(l);
    gross = gross.add(a.gross);
    discount = discount.add(l.discount);
    tax = tax.add(a.tax);
    inclusive = inclusive.add(a.rounding);
  }
  return { taxExclusive: R3(gross), discount: R3(discount), tax: R3(tax), inclusive: R3(inclusive), payable: R3(inclusive) };
}
function validate(doc) {
  const e = [];
  if (!doc.lines.length) e.push("\u0644\u0627 \u062A\u0648\u062C\u062F \u0628\u0646\u0648\u062F \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629");
  const ids = /* @__PURE__ */ new Set();
  for (const l of doc.lines) {
    if (ids.has(l.lineId)) e.push(`\u0631\u0642\u0645 \u0627\u0644\u0628\u0646\u062F ${l.lineId} \u0645\u0643\u0631\u0631`);
    ids.add(l.lineId);
    if (!D(l.quantity).gt(0)) e.push(`\u0643\u0645\u064A\u0629 \u0627\u0644\u0628\u0646\u062F "${l.name}" \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631`);
    if (D(l.unitPrice).lt(0)) e.push(`\u0633\u0639\u0631 \u0627\u0644\u0628\u0646\u062F "${l.name}" \u0633\u0627\u0644\u0628`);
    if (D(l.discount).lt(0)) e.push(`\u062E\u0635\u0645 \u0627\u0644\u0628\u0646\u062F "${l.name}" \u0633\u0627\u0644\u0628`);
    if (D(l.discount).gt(D(l.quantity).mul(l.unitPrice))) e.push(`\u062E\u0635\u0645 \u0627\u0644\u0628\u0646\u062F "${l.name}" \u0623\u0643\u0628\u0631 \u0645\u0646 \u0642\u064A\u0645\u062A\u0647`);
    const pct = D(l.taxPercent).toNumber();
    if (isIncome(doc.typeName)) {
      if (!l.name.trim()) e.push("\u0648\u0635\u0641 \u0627\u0644\u0628\u0646\u062F \u0641\u0627\u0631\u063A");
      continue;
    }
    if (!ALLOWED_PERCENTS.includes(pct)) e.push(`\u0646\u0633\u0628\u0629 \u0627\u0644\u0636\u0631\u064A\u0628\u0629 ${pct}% \u0639\u0644\u0649 "${l.name}" \u063A\u064A\u0631 \u0645\u0639\u062A\u0645\u062F\u0629 \u0641\u064A \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629`);
    if (pct === 0 && l.taxCategory === "S") e.push("\u0627\u0644\u0646\u0633\u0628\u0629 0% \u0644\u0627 \u062A\u0643\u0648\u0646 \u0628\u0641\u0626\u0629 S");
    if (pct > 0 && l.taxCategory !== "S") e.push("\u0627\u0644\u0646\u0633\u0628\u0629 \u0627\u0644\u0645\u0648\u062C\u0628\u0629 \u062A\u0643\u0648\u0646 \u0628\u0641\u0626\u0629 S");
    if (!l.name.trim()) e.push("\u0648\u0635\u0641 \u0627\u0644\u0628\u0646\u062F \u0641\u0627\u0631\u063A");
  }
  if (isIncome(doc.typeName) && doc.lines.some((l) => D(l.taxPercent).gt(0))) e.push("\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u062F\u062E\u0644 \u0644\u0627 \u062A\u062D\u0645\u0644 \u0636\u0631\u064A\u0628\u0629: \u064A\u0648\u062C\u062F \u0628\u0646\u062F \u0628\u0646\u0633\u0628\u0629 \u0636\u0631\u064A\u0628\u0629 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631");
  if (isReceivable(doc.typeName) && !doc.buyer.name?.trim()) e.push("\u0627\u0633\u0645 \u0627\u0644\u0645\u0634\u062A\u0631\u064A \u0625\u062C\u0628\u0627\u0631\u064A \u0641\u064A \u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0630\u0645\u0645");
  if (!isReceivable(doc.typeName) && totals(doc.lines).payable.gt(1e4) && !doc.buyer.name?.trim()) e.push("\u0627\u0633\u0645 \u0627\u0644\u0645\u0634\u062A\u0631\u064A \u0625\u062C\u0628\u0627\u0631\u064A \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0646\u0642\u062F\u064A\u0629 \u0627\u0644\u062A\u064A \u062A\u0632\u064A\u062F \u0639\u0644\u0649 10,000 \u062F\u064A\u0646\u0627\u0631");
  if (doc.buyer.taxNumber && !/^\d{1,20}$/.test(doc.buyer.taxNumber)) e.push("\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0636\u0631\u064A\u0628\u064A \u0644\u0644\u0645\u0634\u062A\u0631\u064A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0623\u0631\u0642\u0627\u0645\u0627\u064B \u0641\u0642\u0637");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(doc.issueDate)) e.push("\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  if (doc.kind === "RETURN" && (!doc.original || !doc.reason?.trim())) e.push("\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0625\u0631\u062C\u0627\u0639 \u062A\u062D\u062A\u0627\u062C \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0623\u0635\u0644\u064A\u0629 \u0648\u0633\u0628\u0628 \u0627\u0644\u0625\u0631\u062C\u0627\u0639");
  return e;
}
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const money = (v) => R3(v).toFixed(3);
const price = (v) => {
  const s = D(v).toDecimalPlaces(9, import_client.Prisma.Decimal.ROUND_HALF_UP).toFixed(9).replace(/0+$/, "");
  const [i, f = ""] = s.split(".");
  return `${i}.${f.padEnd(3, "0")}`;
};
const qty = (v) => price(v);
const amt = (tag, v) => `<cbc:${tag} currencyID="JO">${money(v)}</cbc:${tag}>`;
function buildXml(doc) {
  const t = totals(doc.lines);
  const x = [];
  x.push('<?xml version="1.0" encoding="UTF-8"?>');
  x.push('<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">');
  x.push("<cbc:ProfileID>reporting:1.0</cbc:ProfileID>");
  x.push(`<cbc:ID>${esc(doc.docNumber)}</cbc:ID>`);
  x.push(`<cbc:UUID>${esc(doc.uuid)}</cbc:UUID>`);
  x.push(`<cbc:IssueDate>${doc.issueDate}</cbc:IssueDate>`);
  x.push(`<cbc:InvoiceTypeCode name="${doc.typeName}">${doc.kind === "RETURN" ? "381" : "388"}</cbc:InvoiceTypeCode>`);
  x.push("<cbc:DocumentCurrencyCode>JOD</cbc:DocumentCurrencyCode>");
  x.push("<cbc:TaxCurrencyCode>JOD</cbc:TaxCurrencyCode>");
  if (doc.kind === "RETURN" && doc.original) {
    x.push("<cac:BillingReference><cac:InvoiceDocumentReference>");
    x.push(`<cbc:ID>${esc(doc.original.docNumber)}</cbc:ID><cbc:UUID>${esc(doc.original.uuid)}</cbc:UUID>`);
    x.push(`<cbc:DocumentDescription>${money(D(doc.original.total))}</cbc:DocumentDescription>`);
    x.push("</cac:InvoiceDocumentReference></cac:BillingReference>");
  }
  x.push(`<cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>${doc.icv}</cbc:UUID></cac:AdditionalDocumentReference>`);
  x.push("<cac:AccountingSupplierParty><cac:Party><cac:PostalAddress><cac:Country><cbc:IdentificationCode>JO</cbc:IdentificationCode></cac:Country></cac:PostalAddress>");
  x.push(`<cac:PartyTaxScheme><cbc:CompanyID>${esc(doc.seller.taxNumber)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`);
  x.push(`<cac:PartyLegalEntity><cbc:RegistrationName>${esc(doc.seller.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>`);
  x.push("<cac:AccountingCustomerParty><cac:Party>");
  if (doc.buyer.taxNumber) x.push(`<cac:PartyIdentification><cbc:ID schemeID="TN">${esc(doc.buyer.taxNumber)}</cbc:ID></cac:PartyIdentification>`);
  x.push("<cac:PostalAddress><cac:Country><cbc:IdentificationCode>JO</cbc:IdentificationCode></cac:Country></cac:PostalAddress>");
  x.push("<cac:PartyTaxScheme><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>");
  x.push(`<cac:PartyLegalEntity>${doc.buyer.name ? `<cbc:RegistrationName>${esc(doc.buyer.name)}</cbc:RegistrationName>` : ""}</cac:PartyLegalEntity>`);
  x.push("</cac:Party></cac:AccountingCustomerParty>");
  x.push(`<cac:SellerSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID>${esc(doc.seller.incomeSourceSeq)}</cbc:ID></cac:PartyIdentification></cac:Party></cac:SellerSupplierParty>`);
  if (doc.kind === "RETURN") {
    x.push(`<cac:PaymentMeans><cbc:PaymentMeansCode listID="UN/ECE 4461">10</cbc:PaymentMeansCode><cbc:InstructionNote>${esc(doc.reason ?? "")}</cbc:InstructionNote></cac:PaymentMeans>`);
  }
  x.push(`<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>discount</cbc:AllowanceChargeReason>${amt("Amount", t.discount)}</cac:AllowanceCharge>`);
  const income = isIncome(doc.typeName);
  if (!income) x.push(`<cac:TaxTotal>${amt("TaxAmount", t.tax)}</cac:TaxTotal>`);
  x.push(`<cac:LegalMonetaryTotal>${amt("TaxExclusiveAmount", t.taxExclusive)}${amt("TaxInclusiveAmount", t.inclusive)}${amt("AllowanceTotalAmount", t.discount)}${amt("PayableAmount", t.payable)}</cac:LegalMonetaryTotal>`);
  for (const l of doc.lines) {
    const a = lineAmounts(l);
    x.push("<cac:InvoiceLine>");
    x.push(`<cbc:ID>${l.lineId}</cbc:ID>`);
    x.push(`<cbc:InvoicedQuantity unitCode="PCE">${qty(l.quantity)}</cbc:InvoicedQuantity>`);
    x.push(amt("LineExtensionAmount", a.ext));
    if (!income) {
      x.push(`<cac:TaxTotal>${amt("TaxAmount", a.tax)}${amt("RoundingAmount", a.rounding)}`);
      x.push(`<cac:TaxSubtotal>${amt("TaxAmount", a.tax)}<cac:TaxCategory><cbc:ID schemeAgencyID="6" schemeID="UN/ECE 5305">${l.taxCategory}</cbc:ID>`);
      x.push(`<cbc:Percent>${D(l.taxPercent).toFixed(2)}</cbc:Percent><cac:TaxScheme><cbc:ID schemeAgencyID="6" schemeID="UN/ECE 5153">VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>`);
    }
    x.push(`<cac:Item><cbc:Name>${esc(l.name)}</cbc:Name></cac:Item>`);
    x.push(`<cac:Price><cbc:PriceAmount currencyID="JO">${price(l.unitPrice)}</cbc:PriceAmount>`);
    x.push(`<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>DISCOUNT</cbc:AllowanceChargeReason>${amt("Amount", D(l.discount))}</cac:AllowanceCharge></cac:Price>`);
    x.push("</cac:InvoiceLine>");
  }
  x.push("</Invoice>");
  return x.join("");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ALLOWED_PERCENTS,
  buildXml,
  isIncome,
  isReceivable,
  lineAmounts,
  totals,
  typeCode,
  validate
});
