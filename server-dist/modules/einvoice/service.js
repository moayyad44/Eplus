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
var service_exports = {};
__export(service_exports, {
  DOC_STATUSES: () => DOC_STATUSES,
  createReturn: () => createReturn,
  flushDocs: () => flushDocs,
  flushInvoice: () => flushInvoice,
  invoiceDocs: () => invoiceDocs,
  kick: () => kick,
  onInvoiceCancel: () => onInvoiceCancel,
  onInvoiceDateChange: () => onInvoiceDateChange,
  prepareSaleDocs: () => prepareSaleDocs,
  processQueue: () => processQueue,
  remainingLines: () => remainingLines,
  sendDocument: () => sendDocument
});
module.exports = __toCommonJS(service_exports);
var import_node_crypto = require("node:crypto");
var import_client = require("@prisma/client");
var import_qrcode = __toESM(require("qrcode"));
var import_prisma = require("../../lib/prisma");
var import_audit = require("../../lib/audit");
var import_counters = require("../../lib/counters");
var import_errors = require("../../lib/errors");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_notify = require("../../lib/notify");
var import_config = require("./config");
var import_ubl = require("./ubl");
var import_client2 = require("./client");
function buildLines(inv, part, zero) {
  const errors = [];
  const items = [...inv.items].sort((a, b) => a.sortOrder - b.sortOrder);
  const rows = items.map((it, k) => {
    const qty = (0, import_money.D)(it.quantity);
    const taxed = (0, import_money.D)(it.taxRate).gt(0);
    const covered = (0, import_money.D)(it.insuranceShare).gt(0);
    let unitPrice, discount, base;
    if (part === "FULL" || part === "PATIENT_SHARE" && !covered) {
      unitPrice = (0, import_money.D)(it.unitPrice);
      discount = (0, import_money.D)(it.discount);
      base = (0, import_money.r3)(unitPrice.mul(qty)).sub(discount);
    } else {
      const amount = part === "PATIENT_SHARE" ? (0, import_money.D)(it.patientShare) : (0, import_money.D)(it.insuranceShare);
      if (taxed && amount.gt(0)) errors.push(`\u0627\u0644\u0628\u0646\u062F "${it.description}" \u062E\u0627\u0636\u0639 \u0644\u0644\u0636\u0631\u064A\u0628\u0629 \u0648\u0645\u0642\u0633\u0648\u0645 \u0628\u064A\u0646 \u0627\u0644\u0645\u0631\u064A\u0636 \u0648\u0627\u0644\u062A\u0623\u0645\u064A\u0646\u060C \u0648\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0642\u0633\u064A\u0645\u0647 \u0622\u0644\u064A\u0627\u064B`);
      unitPrice = amount.div(qty).toDecimalPlaces(9, import_client.Prisma.Decimal.ROUND_HALF_UP);
      discount = (0, import_money.D)(0);
      base = amount;
    }
    return { it, lineId: k + 1, qty, unitPrice, discount, base, taxed };
  });
  const invDisc = part === "COMPANY_SHARE" ? (0, import_money.D)(0) : (0, import_money.D)(inv.invoiceDiscount);
  if (invDisc.gt(0)) {
    const weighted = rows.filter((r) => r.base.gt(0));
    if (weighted.some((r) => r.taxed)) errors.push("\u062E\u0635\u0645 \u0639\u0644\u0649 \u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0639 \u0628\u0646\u0648\u062F \u062E\u0627\u0636\u0639\u0629 \u0644\u0644\u0636\u0631\u064A\u0628\u0629: \u064A\u062C\u0628 \u062C\u0639\u0644 \u0627\u0644\u062E\u0635\u0645 \u0639\u0644\u0649 \u0627\u0644\u0628\u0646\u0648\u062F");
    const W = weighted.reduce((t, r) => t.add(r.base), (0, import_money.D)(0));
    let left = invDisc;
    weighted.forEach((r, i) => {
      const share = i === weighted.length - 1 ? left : import_client.Prisma.Decimal.min((0, import_money.r3)(invDisc.mul(r.base).div(W)), left);
      r.discount = r.discount.add(share);
      left = left.sub(share);
    });
  }
  const lines = rows.filter((r) => r.base.gt(0) || r.discount.gt(0)).map((r) => ({
    lineId: r.lineId,
    itemId: r.it.id,
    name: r.it.description,
    quantity: r.qty.toString(),
    unitPrice: r.unitPrice.toString(),
    discount: (0, import_money.r3)(r.discount).toString(),
    taxPercent: (0, import_money.D)(r.it.taxRate).toString(),
    taxCategory: r.taxed ? "S" : zero
  }));
  const expected = part === "FULL" ? (0, import_money.D)(inv.total) : part === "PATIENT_SHARE" ? (0, import_money.D)(inv.patientShare) : (0, import_money.D)(inv.insuranceShare);
  return { lines, expected, errors };
}
function docInput(cfg, d, buyer, lines, original) {
  return {
    docNumber: d.docNumber,
    uuid: d.uuid,
    icv: d.icv ?? 0,
    issueDate: (0, import_dates.dateOnlyStr)(d.issueDate),
    typeName: d.typeName,
    kind: d.kind,
    seller: { taxNumber: cfg.taxNumber, name: cfg.sellerName.trim(), incomeSourceSeq: cfg.incomeSourceSeq },
    buyer,
    lines,
    original,
    reason: d.reason
  };
}
async function render(db, cfg, doc) {
  let original;
  if (doc.kind === "RETURN") {
    const o = doc.originalId ? await db.eInvoice.findUnique({ where: { id: doc.originalId } }) : null;
    if (!o) return { xml: "", errors: ["\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0623\u0635\u0644\u064A\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629"] };
    original = { docNumber: o.docNumber, uuid: o.uuid, total: (0, import_money.D)(o.total).toFixed(3) };
  }
  const input = docInput(cfg, doc, doc.buyer, doc.lines, original);
  const errors = [...(0, import_config.missing)(cfg).map((m) => `\u0646\u0627\u0642\u0635 \u0641\u064A \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A: ${m}`), ...(0, import_ubl.validate)(input)];
  return { xml: errors.length ? "" : (0, import_ubl.buildXml)(input), errors };
}
const sealedNumber = (invoiceNumber, party) => party === "PATIENT" ? invoiceNumber : `${invoiceNumber}-C`;
async function prepareSaleDocs(tx, ctx, invoiceId) {
  const cfg = await (0, import_config.loadStored)(tx);
  if (!cfg.enabled) return [];
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { items: true, patient: { select: { fullName: true } }, insuranceCompany: true }
  });
  if (!inv.invoiceNumber || !inv.issuedAt) return [];
  const parts = [];
  if (inv.payerType !== "INSURANCE" || !inv.insuranceCompany) parts.push({ party: "PATIENT", part: "FULL" });
  else {
    const mode = inv.insuranceCompany.einvoiceMode;
    if (mode === "NONE") return [];
    parts.push({ party: "PATIENT", part: mode === "FULL_TO_PATIENT" ? "FULL" : "PATIENT_SHARE" });
    if (mode === "PATIENT_AND_COMPANY") parts.push({ party: "COMPANY", part: "COMPANY_SHARE" });
  }
  const ids = [];
  for (const { party, part } of parts) {
    const { lines, expected, errors } = buildLines(inv, part, cfg.zeroCategory);
    if (expected.lte(0) && !errors.length) continue;
    const t = (0, import_ubl.totals)(lines);
    if (!errors.length && t.payable.sub(expected).abs().gt(1e-3)) errors.push(`\u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A\u0629 (${t.payable.toFixed(3)}) \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 \u0645\u0628\u0644\u063A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (${expected.toFixed(3)})`);
    const buyer = party === "COMPANY" ? { name: inv.insuranceCompany.nameAr, taxNumber: inv.insuranceCompany.taxNumber?.trim() || null } : { name: t.payable.gt(1e4) ? inv.patient.fullName : null };
    const doc = await tx.eInvoice.create({
      data: {
        invoiceId: inv.id,
        kind: "SALE",
        party,
        docNumber: sealedNumber(inv.invoiceNumber, party),
        uuid: (0, import_node_crypto.randomUUID)(),
        typeName: (0, import_ubl.typeCode)(cfg.scheme, party === "COMPANY"),
        issueDate: (0, import_dates.dateOnly)(inv.issuedAt),
        total: t.payable,
        taxTotal: t.tax,
        lines,
        buyer,
        xml: "",
        status: "PENDING",
        createdById: ctx.userId
      }
    });
    const r = errors.length ? { errors } : await render(tx, cfg, doc);
    if (r.errors.length) await tx.eInvoice.update({ where: { id: doc.id }, data: { status: "FAILED", lastError: r.errors.join(" \u2014 ") } });
    ids.push(doc.id);
  }
  return ids;
}
const BACKOFF_MIN = [1, 5, 15, 60, 180];
const stillOpen = ["PENDING", "FAILED", "REJECTED", "UNKNOWN"];
async function record(doc, r, xml, userId) {
  const attempts = doc.attempts + 1;
  const status = r.outcome;
  const updated = await import_prisma.prisma.$transaction(async (tx) => {
    await tx.eInvoiceAttempt.create({
      data: {
        eInvoiceId: doc.id,
        httpStatus: r.httpStatus,
        einvStatus: r.einvStatus,
        outcome: r.outcome,
        message: r.message,
        errors: r.errors ?? void 0,
        durationMs: r.durationMs,
        userId
      }
    });
    return tx.eInvoice.update({
      where: { id: doc.id },
      data: {
        status,
        attempts,
        lastAttemptAt: /* @__PURE__ */ new Date(),
        xml: xml || doc.xml,
        lastError: r.message,
        nextAttemptAt: status === "UNKNOWN" ? new Date(Date.now() + BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] * 6e4) : null,
        ...status === "SUBMITTED" && {
          qr: r.qr,
          signedInvoice: r.signedInvoice,
          einvNum: r.einvNum,
          einvUuid: r.einvUuid,
          submittedAt: doc.submittedAt ?? /* @__PURE__ */ new Date(),
          lastError: null
        }
      }
    });
  });
  if (status === "REJECTED" || status === "FAILED" || status === "UNKNOWN" && attempts >= 3) {
    await (0, import_notify.notifyPermission)("einvoice.view", {
      type: "SYSTEM",
      title: `\u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A\u0629: \u0644\u0645 \u062A\u064F\u0639\u062A\u0645\u062F ${doc.kind === "RETURN" ? "\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0625\u0631\u062C\u0627\u0639" : "\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629"} ${doc.docNumber}`,
      body: r.message ?? void 0,
      link: `/einvoice?doc=${doc.id}`,
      dedupeKey: `einv:${doc.id}:${status}`
    }).catch(() => void 0);
  }
  return updated;
}
async function sendDocument(id, opts = {}) {
  const doc = await import_prisma.prisma.eInvoice.findUnique({ where: { id } });
  if (!doc) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0633\u062A\u0646\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const allowed = opts.manual ? stillOpen : ["PENDING", "UNKNOWN"];
  if (!allowed.includes(doc.status)) return doc;
  const claimed = await import_prisma.prisma.eInvoice.updateMany({ where: { id, status: doc.status, updatedAt: doc.updatedAt }, data: { status: "SENDING" } });
  if (!claimed.count) return import_prisma.prisma.eInvoice.findUniqueOrThrow({ where: { id } });
  const local = (message) => record(doc, { outcome: "FAILED", httpStatus: null, einvStatus: null, qr: null, signedInvoice: null, einvNum: null, einvUuid: null, message, errors: null, durationMs: 0 }, "", opts.userId ?? null);
  try {
    const cfg = await (0, import_config.loadStored)();
    if (!cfg.enabled) return await local("\u0627\u0644\u0631\u0628\u0637 \u0645\u0639 \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A \u0645\u062A\u0648\u0642\u0641 \u0645\u0646 \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A");
    const url = (0, import_config.endpoint)();
    if (!url) return await local("\u0644\u0627 \u064A\u0648\u062C\u062F \u0639\u0646\u0648\u0627\u0646 \u0631\u0628\u0637 \u0645\u0633\u0645\u0648\u062D \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u0628\u064A\u0626\u0629 (\u0627\u0644\u0625\u0631\u0633\u0627\u0644 \u0644\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u062D\u0642\u064A\u0642\u064A \u064A\u062A\u0645 \u0645\u0646 \u0627\u0644\u062E\u0627\u062F\u0645 \u0627\u0644\u0641\u0639\u0644\u064A \u0641\u0642\u0637)");
    const creds = (0, import_config.credentials)(cfg);
    if (!creds) return await local("\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0631\u0628\u0637 (Client ID / Secret Key) \u063A\u064A\u0631 \u0645\u062D\u0641\u0648\u0638\u0629 \u0623\u0648 \u062A\u062D\u062A\u0627\u062C \u0625\u0639\u0627\u062F\u0629 \u0625\u062F\u062E\u0627\u0644");
    let xml = doc.xml;
    if (doc.status !== "UNKNOWN" || !xml) {
      if (doc.kind === "SALE") {
        const want = (0, import_ubl.typeCode)(cfg.scheme, (0, import_ubl.isReceivable)(doc.typeName));
        if (want !== doc.typeName) {
          doc.typeName = want;
          await import_prisma.prisma.eInvoice.update({ where: { id }, data: { typeName: want } });
        }
      }
      const r = await render(import_prisma.prisma, cfg, doc);
      if (r.errors.length) return await local(r.errors.join(" \u2014 "));
      if (doc.icv == null) {
        doc.icv = await (0, import_counters.nextCounter)(import_prisma.prisma, "einvoice-icv");
        await import_prisma.prisma.eInvoice.update({ where: { id }, data: { icv: doc.icv, status: "SENDING" } });
      }
      xml = (await render(import_prisma.prisma, cfg, doc)).xml;
    }
    const result = await (0, import_client2.postInvoice)(url, creds, xml, cfg.timeoutSec * 1e3);
    return await record(doc, result, xml, opts.userId ?? null);
  } catch (e) {
    await import_prisma.prisma.eInvoice.update({ where: { id }, data: { status: doc.status === "PENDING" ? "PENDING" : "UNKNOWN", nextAttemptAt: new Date(Date.now() + 6e4) } });
    throw e;
  }
}
async function flushDocs(ids, waitMs = 15e3) {
  if (!ids.length) return;
  const work = (async () => {
    for (const id of ids) await sendDocument(id).catch((e) => console.error("[einvoice] send failed", e?.message));
  })();
  await Promise.race([work, new Promise((r) => setTimeout(r, waitMs))]);
}
async function flushInvoice(invoiceId, waitMs = 15e3) {
  const docs = await import_prisma.prisma.eInvoice.findMany({ where: { invoiceId, status: "PENDING" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  await flushDocs(docs.map((d) => d.id), waitMs);
}
let running = false;
async function processQueue(limit = 25) {
  if (running) return;
  running = true;
  try {
    await import_prisma.prisma.eInvoice.updateMany({ where: { status: "SENDING", updatedAt: { lt: new Date(Date.now() - 5 * 6e4) } }, data: { status: "UNKNOWN", nextAttemptAt: /* @__PURE__ */ new Date() } });
    const cfg = await (0, import_config.loadStored)();
    if (!cfg.enabled) return;
    const due = await import_prisma.prisma.eInvoice.findMany({
      where: { OR: [{ status: "PENDING" }, { status: "UNKNOWN", nextAttemptAt: { lte: /* @__PURE__ */ new Date() } }] },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true }
    });
    for (const d of due) await sendDocument(d.id).catch((e) => console.error("[einvoice] send failed", e?.message));
  } finally {
    running = false;
  }
}
const kick = () => void processQueue().catch((e) => console.error("[einvoice]", e?.message));
async function returnedQty(tx, saleId) {
  const rets = await tx.eInvoice.findMany({ where: { originalId: saleId, kind: "RETURN", status: { not: "VOID" } }, select: { lines: true } });
  const qty = /* @__PURE__ */ new Map();
  const disc = /* @__PURE__ */ new Map();
  for (const r of rets) {
    for (const l of r.lines) {
      qty.set(l.lineId, (qty.get(l.lineId) ?? (0, import_money.D)(0)).add(l.quantity));
      disc.set(l.lineId, (disc.get(l.lineId) ?? (0, import_money.D)(0)).add(l.discount));
    }
  }
  return { qty, disc };
}
async function remainingLines(tx, sale) {
  const { qty } = await returnedQty(tx, sale.id);
  return sale.lines.map((l) => ({ ...l, returned: (qty.get(l.lineId) ?? (0, import_money.D)(0)).toString(), remaining: (0, import_money.D)(l.quantity).sub(qty.get(l.lineId) ?? (0, import_money.D)(0)).toString() }));
}
async function createReturn(tx, ctx, saleId, req, reason) {
  const sale = await tx.eInvoice.findUnique({ where: { id: saleId } });
  if (!sale || sale.kind !== "SALE") throw (0, import_errors.notFound)("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${sale.invoiceId} FOR UPDATE`;
  if (sale.status !== "SUBMITTED") throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0644\u0625\u0631\u062C\u0627\u0639 \u0625\u0644\u0627 \u0645\u0646 \u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0639\u062A\u0645\u062F\u0629 \u0641\u064A \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629");
  if (!reason.trim()) throw (0, import_errors.badRequest)("\u0633\u0628\u0628 \u0627\u0644\u0625\u0631\u062C\u0627\u0639 \u0645\u0637\u0644\u0648\u0628");
  const { qty, disc } = await returnedQty(tx, sale.id);
  const byId = new Map(sale.lines.map((l) => [l.lineId, l]));
  const lines = [];
  for (const r2 of req) {
    const l = byId.get(r2.lineId);
    if (!l) throw (0, import_errors.badRequest)("\u0628\u0646\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0623\u0635\u0644\u064A\u0629");
    const q = (0, import_money.D)(r2.quantity);
    if (q.lte(0)) continue;
    const done = qty.get(l.lineId) ?? (0, import_money.D)(0);
    const left = (0, import_money.D)(l.quantity).sub(done);
    if (q.gt(left)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0631\u062A\u062C\u0639\u0629 \u0645\u0646 "${l.name}" \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0645\u062A\u0628\u0642\u064A (${left.toString()})`);
    const discount = q.eq(left) ? (0, import_money.D)(l.discount).sub(disc.get(l.lineId) ?? (0, import_money.D)(0)) : (0, import_money.r3)((0, import_money.D)(l.discount).mul(q).div(l.quantity));
    lines.push({ ...l, quantity: q.toString(), discount: import_client.Prisma.Decimal.max(discount, 0).toString() });
  }
  if (!lines.length) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0643\u0645\u064A\u0629 \u0648\u0627\u062D\u062F\u0629 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0644\u0644\u0625\u0631\u062C\u0627\u0639");
  const t = (0, import_ubl.totals)(lines);
  const n = await tx.eInvoice.count({ where: { originalId: sale.id, kind: "RETURN" } });
  const cfg = await (0, import_config.loadStored)(tx);
  const doc = await tx.eInvoice.create({
    data: {
      invoiceId: sale.invoiceId,
      kind: "RETURN",
      party: sale.party,
      docNumber: `${sale.docNumber}-R${n + 1}`,
      uuid: (0, import_node_crypto.randomUUID)(),
      typeName: sale.typeName,
      issueDate: (0, import_dates.dateOnly)(),
      originalId: sale.id,
      reason: reason.trim().slice(0, 300),
      total: t.payable,
      taxTotal: t.tax,
      lines,
      buyer: sale.buyer,
      xml: "",
      status: "PENDING",
      createdById: ctx.userId
    }
  });
  const r = await render(tx, cfg, doc);
  if (r.errors.length) await tx.eInvoice.update({ where: { id: doc.id }, data: { status: "FAILED", lastError: r.errors.join(" \u2014 ") } });
  await (0, import_audit.audit)(tx, ctx, {
    action: "einvoice.return",
    entityType: "invoice",
    entityId: sale.invoiceId,
    summary: `\u0641\u0627\u062A\u0648\u0631\u0629 \u0625\u0631\u062C\u0627\u0639 ${doc.docNumber} \u0641\u064A \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0645\u0646 ${sale.docNumber} \u0628\u0642\u064A\u0645\u0629 ${t.payable.toFixed(3)} \u2014 \u0627\u0644\u0633\u0628\u0628: ${doc.reason}`,
    after: { docNumber: doc.docNumber, original: sale.docNumber, total: t.payable.toNumber(), lines: lines.map((l) => ({ line: l.lineId, name: l.name, qty: l.quantity })) }
  });
  return doc.id;
}
async function onInvoiceCancel(tx, ctx, invoiceId, reason) {
  const docs = await tx.eInvoice.findMany({ where: { invoiceId }, orderBy: { createdAt: "asc" } });
  if (docs.some((d) => d.status === "SENDING" || d.status === "UNKNOWN")) {
    throw (0, import_errors.conflict)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0644\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0622\u0646: \u0646\u062A\u064A\u062C\u0629 \u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641\u0629 \u0628\u0639\u062F. \u0623\u0639\u062F \u0627\u0644\u0625\u0631\u0633\u0627\u0644 \u0645\u0646 \u0628\u0637\u0627\u0642\u0629 \xAB\u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A\u0629\xBB \u062B\u0645 \u0623\u0644\u063A\u0650 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629");
  }
  const ids = [];
  for (const d of docs) {
    if (d.kind === "SALE" && ["PENDING", "FAILED", "REJECTED"].includes(d.status)) {
      await tx.eInvoice.update({ where: { id: d.id }, data: { status: "VOID", nextAttemptAt: null, lastError: "\u0623\u064F\u0644\u063A\u064A\u062A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0642\u0628\u0644 \u0627\u0639\u062A\u0645\u0627\u062F\u0647\u0627 \u0641\u064A \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629" } });
    }
    if (d.kind === "SALE" && d.status === "SUBMITTED") {
      const left = (await remainingLines(tx, d)).filter((l) => (0, import_money.D)(l.remaining).gt(0));
      if (left.length) ids.push(await createReturn(tx, ctx, d.id, left.map((l) => ({ lineId: l.lineId, quantity: (0, import_money.D)(l.remaining).toNumber() })), `\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629: ${reason}`));
    }
  }
  return ids;
}
async function onInvoiceDateChange(tx, invoiceId, day) {
  const docs = await tx.eInvoice.findMany({ where: { invoiceId, kind: "SALE", status: { not: "VOID" } } });
  const sent = docs.find((d) => ["SUBMITTED", "UNKNOWN", "SENDING"].includes(d.status));
  if (sent) {
    throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u062A\u0627\u0631\u064A\u062E: \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${sent.status === "SUBMITTED" ? "\u0645\u0639\u062A\u0645\u062F\u0629" : "\u0645\u0631\u0633\u0644\u0629"} \u0641\u064A \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0648\u0637\u0646\u064A \u0628\u062A\u0627\u0631\u064A\u062E ${(0, import_dates.dateOnlyStr)(sent.issueDate)}. \u0644\u062A\u0635\u062D\u064A\u062D\u0647\u0627: \u0623\u0644\u063A\u0650 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (\u062A\u0635\u062F\u0631 \u0641\u0627\u062A\u0648\u0631\u0629 \u0625\u0631\u062C\u0627\u0639 \u062A\u0644\u0642\u0627\u0626\u064A\u0627\u064B) \u062B\u0645 \u0623\u0635\u062F\u0631 \u0641\u0627\u062A\u0648\u0631\u0629 \u062C\u062F\u064A\u062F\u0629 \u0628\u0627\u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0635\u062D\u064A\u062D`);
  }
  if (docs.length) await tx.eInvoice.updateMany({ where: { id: { in: docs.map((d) => d.id) } }, data: { issueDate: (0, import_dates.dateOnly)(day) } });
}
const qrSvg = (qr) => qr ? import_qrcode.default.toString(qr, { type: "svg", margin: 0, errorCorrectionLevel: "M" }) : Promise.resolve(null);
async function invoiceDocs(invoiceId) {
  const docs = await import_prisma.prisma.eInvoice.findMany({ where: { invoiceId }, orderBy: { createdAt: "asc" } });
  return Promise.all(docs.map(async (d) => ({
    id: d.id,
    kind: d.kind,
    party: d.party,
    docNumber: d.docNumber,
    uuid: d.uuid,
    icv: d.icv,
    typeName: d.typeName,
    issueDate: (0, import_dates.dateOnlyStr)(d.issueDate),
    total: (0, import_money.D)(d.total).toNumber(),
    status: d.status,
    attempts: d.attempts,
    lastAttemptAt: d.lastAttemptAt,
    submittedAt: d.submittedAt,
    lastError: d.lastError,
    reason: d.reason,
    originalId: d.originalId,
    qrSvg: await qrSvg(d.qr),
    lines: d.kind === "SALE" && d.status === "SUBMITTED" ? await remainingLines(import_prisma.prisma, d) : d.lines
  })));
}
const DOC_STATUSES = ["PENDING", "SENDING", "SUBMITTED", "REJECTED", "FAILED", "UNKNOWN", "VOID"];
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DOC_STATUSES,
  createReturn,
  flushDocs,
  flushInvoice,
  invoiceDocs,
  kick,
  onInvoiceCancel,
  onInvoiceDateChange,
  prepareSaleDocs,
  processQueue,
  remainingLines,
  sendDocument
});
