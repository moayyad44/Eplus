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
  applyNotifyStatus: () => applyNotifyStatus,
  cancelInvoiceMessages: () => cancelInvoiceMessages,
  inSendWindow: () => inSendWindow,
  processWaQueue: () => processWaQueue,
  queueInvoiceThanks: () => queueInvoiceThanks,
  revokeMarketingByPhone: () => revokeMarketingByPhone,
  sendClaimed: () => sendClaimed,
  varsFor: () => varsFor
});
module.exports = __toCommonJS(service_exports);
var import_prisma = require("../../lib/prisma");
var import_settings = require("../../lib/settings");
var import_dates = require("../../lib/dates");
var import_phone = require("../../lib/phone");
var import_notify = require("../../lib/notify");
var import_connections = require("../growth/connections");
var import_engine = require("../growth/engine");
var import_config = require("./config");
var import_template = require("./template");
const RETRY_MINUTES = [5, 30];
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
const STALE_MS = 10 * 6e4;
const fmtDay = (d) => d ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}` : null;
function inSendWindow(cfg, now = /* @__PURE__ */ new Date()) {
  const m = now.getHours() * 60 + now.getMinutes();
  const s = (0, import_dates.minutesOf)(cfg.sendFrom);
  const e = (0, import_dates.minutesOf)(cfg.sendTo);
  return s <= e ? m >= s && m < e : m >= s || m < e;
}
async function varsFor(db, patient, cfg, invoiceNumber) {
  const clinic = await (0, import_settings.getSetting)("clinic", db);
  return {
    patient_name: patient.fullName.split(" ")[0] || patient.fullName,
    clinic_name: clinic.name,
    birthday: fmtDay(patient.dateOfBirth),
    last_visit: fmtDay(patient.lastVisitAt),
    invoice_number: invoiceNumber ?? null,
    review_link: cfg.reviewUrl
  };
}
async function queueInvoiceThanks(tx, invoiceId, userId) {
  const cfg = await (0, import_config.loadWaConfig)(tx);
  if (!cfg.enabled || !cfg.invoice.enabled) return null;
  const inv = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { id: true, invoiceNumber: true, patient: { select: { id: true, fullName: true, phone: true, dateOfBirth: true, lastVisitAt: true, waServiceConsent: true } } } });
  if (!inv?.patient) return null;
  const p = inv.patient;
  const vars = await varsFor(tx, p, cfg, inv.invoiceNumber);
  const { params, missing } = (0, import_template.paramsFor)(cfg.invoice.text, vars);
  const phone = (0, import_template.waNumber)(p.phone);
  const skip = !phone ? "\u0644\u0627 \u064A\u0648\u062C\u062F \u0631\u0642\u0645 \u0647\u0627\u062A\u0641 \u0635\u0627\u0644\u062D \u0644\u0648\u0627\u062A\u0633\u0627\u0628" : !p.waServiceConsent ? "\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u0627\u0641\u0642 \u0639\u0644\u0649 \u0631\u0633\u0627\u0626\u0644 \u0627\u0644\u062E\u062F\u0645\u0629" : missing.length ? `\u0628\u064A\u0627\u0646\u0627\u062A \u0646\u0627\u0642\u0635\u0629: ${missing.join("\u060C ")}` : null;
  const key = `invoice:${inv.id}`;
  return tx.waMessage.upsert({
    where: { dedupeKey: key },
    update: {},
    create: {
      dedupeKey: key,
      kind: "INVOICE_THANKS",
      category: "SERVICE",
      patientId: p.id,
      invoiceId: inv.id,
      phone,
      templateName: cfg.invoice.templateName,
      templateLanguage: cfg.invoice.language,
      params,
      body: (0, import_template.render)(cfg.invoice.text, vars),
      status: skip ? "SKIPPED" : "PENDING",
      error: skip,
      nextAttemptAt: new Date(Date.now() + cfg.invoice.delayMinutes * 6e4),
      createdById: userId
    }
  });
}
async function cancelInvoiceMessages(tx, invoiceId) {
  await tx.waMessage.updateMany({ where: { invoiceId, status: "PENDING" }, data: { status: "CANCELLED", error: "\u0623\u064F\u0644\u063A\u064A\u062A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0642\u0628\u0644 \u0627\u0644\u0625\u0631\u0633\u0627\u0644" } });
}
async function deliver(m) {
  const c = await (0, import_connections.loadConnections)();
  if (!(0, import_engine.engineReady)(c) || !(0, import_connections.secret)(c, "waToken") || !c.waPhoneNumberId) return { ok: false, error: "\u0648\u0627\u062A\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0631\u0628\u0648\u0637 \u0628\u0639\u062F (\u0634\u0627\u0634\u0629 \u0627\u0644\u0627\u062A\u0635\u0627\u0644\u0627\u062A \u0641\u064A \u0646\u0638\u0627\u0645 \u0627\u0644\u0646\u0645\u0648)", final: false };
  try {
    const r = await (0, import_engine.engineCall)(c, "POST", "/sync/notify", { ref: `wa:${m.id}`, to: m.phone, template: { name: m.templateName, language: m.templateLanguage, params: m.params } });
    return { ok: true, platformId: r.platformId ?? null };
  } catch (e) {
    const code = e.code;
    return { ok: false, error: e.message.slice(0, 500), final: code === "BAD_NUMBER" || code === "NO_TEMPLATE" };
  }
}
async function stillWanted(m) {
  if (m.invoiceId) {
    const inv = await import_prisma.prisma.invoice.findUnique({ where: { id: m.invoiceId }, select: { status: true } });
    if (!inv || inv.status === "CANCELLED") return { status: "CANCELLED", error: "\u0623\u064F\u0644\u063A\u064A\u062A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0642\u0628\u0644 \u0627\u0644\u0625\u0631\u0633\u0627\u0644" };
  }
  if (m.patientId && m.kind !== "TEST") {
    const p = await import_prisma.prisma.patient.findUnique({ where: { id: m.patientId }, select: { waServiceConsent: true, waMarketingConsent: true, deletedAt: true } });
    if (!p || p.deletedAt) return { status: "SKIPPED", error: "\u0645\u0644\u0641 \u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    if (m.category === "SERVICE" && !p.waServiceConsent) return { status: "SKIPPED", error: "\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u0627\u0641\u0642 \u0639\u0644\u0649 \u0631\u0633\u0627\u0626\u0644 \u0627\u0644\u062E\u062F\u0645\u0629" };
    if (m.category === "MARKETING" && !p.waMarketingConsent) return { status: "SKIPPED", error: "\u0627\u0644\u0645\u0631\u064A\u0636 \u0623\u0644\u063A\u0649 \u0645\u0648\u0627\u0641\u0642\u062A\u0647 \u0639\u0644\u0649 \u0627\u0644\u0631\u0633\u0627\u0626\u0644 \u0627\u0644\u062A\u0633\u0648\u064A\u0642\u064A\u0629" };
  }
  return null;
}
async function sendClaimed(m, now = /* @__PURE__ */ new Date()) {
  const stop = await stillWanted(m);
  if (stop) return import_prisma.prisma.waMessage.update({ where: { id: m.id }, data: stop });
  const r = await deliver(m);
  if (r.ok) return import_prisma.prisma.waMessage.update({ where: { id: m.id }, data: { status: "SENT", platformId: r.platformId, sentAt: now, error: null } });
  const last = r.final || m.attempts >= MAX_ATTEMPTS;
  const updated = await import_prisma.prisma.waMessage.update({
    where: { id: m.id },
    data: last ? { status: "FAILED", error: r.error, failedAt: now } : { status: "PENDING", error: r.error, nextAttemptAt: new Date(now.getTime() + RETRY_MINUTES[Math.min(m.attempts - 1, RETRY_MINUTES.length - 1)] * 6e4) }
  });
  if (last) {
    const day = now.toISOString().slice(0, 10);
    await (0, import_notify.notifyPermission)("whatsapp.view", { type: "SYSTEM", title: "\u0641\u0634\u0644 \u0625\u0631\u0633\u0627\u0644 \u0631\u0633\u0627\u0644\u0629 \u0648\u0627\u062A\u0633\u0627\u0628", body: r.error.slice(0, 200), link: "/whatsapp?tab=messages&status=FAILED", dedupeKey: `wa-failed:${day}` }).catch(() => void 0);
  }
  return updated;
}
async function claim(id) {
  const r = await import_prisma.prisma.waMessage.updateMany({ where: { id, status: "PENDING" }, data: { status: "SENDING", attempts: { increment: 1 } } });
  return r.count === 1 ? import_prisma.prisma.waMessage.findUnique({ where: { id } }) : null;
}
let running = false;
async function processWaQueue(now = /* @__PURE__ */ new Date()) {
  if (running) return { sent: 0, skipped: "busy" };
  running = true;
  try {
    const cfg = await (0, import_config.loadWaConfig)();
    if (!cfg.enabled) return { sent: 0, skipped: "off" };
    await import_prisma.prisma.waMessage.updateMany({ where: { status: "SENDING", updatedAt: { lt: new Date(now.getTime() - STALE_MS) } }, data: { status: "PENDING" } });
    if (!inSendWindow(cfg, now)) return { sent: 0, skipped: "window" };
    const c = await (0, import_connections.loadConnections)();
    if (!(0, import_engine.engineReady)(c) || !(0, import_connections.secret)(c, "waToken") || !c.waPhoneNumberId) return { sent: 0, skipped: "not_connected" };
    const due = await import_prisma.prisma.waMessage.findMany({ where: { status: "PENDING", nextAttemptAt: { lte: now } }, orderBy: { nextAttemptAt: "asc" }, take: 20, select: { id: true } });
    let sent = 0;
    for (const { id } of due) {
      const m = await claim(id);
      if (!m) continue;
      const r = await sendClaimed(m, now);
      if (r.status === "SENT") sent++;
    }
    return { sent };
  } finally {
    running = false;
  }
}
async function applyNotifyStatus(db, e) {
  if (!e.ref?.startsWith("wa:")) return;
  const id = e.ref.slice(3);
  const m = await db.waMessage.findUnique({ where: { id }, select: { status: true } });
  if (!m) return;
  const at = e.at ? new Date(e.at) : /* @__PURE__ */ new Date();
  const rank = { SENT: 1, DELIVERED: 2, READ: 3 };
  if (e.status === "failed") {
    await db.waMessage.update({ where: { id }, data: { status: "FAILED", failedAt: at, error: `\u0645\u064A\u062A\u0627: ${e.error ?? "\u062A\u0639\u0630\u0651\u0631 \u0627\u0644\u062A\u0633\u0644\u064A\u0645"}`.slice(0, 500) } });
    return;
  }
  const next = e.status === "read" ? "READ" : e.status === "delivered" ? "DELIVERED" : null;
  if (!next) return;
  const data = next === "READ" ? { readAt: at } : { deliveredAt: at };
  if ((rank[m.status] ?? 0) < rank[next]) data.status = next;
  await db.waMessage.update({ where: { id }, data });
}
async function revokeMarketingByPhone(db, rawPhone) {
  const local = (0, import_phone.normalizePhone)(rawPhone.startsWith("962") ? `+${rawPhone}` : rawPhone);
  const r = await db.patient.updateMany({
    where: { deletedAt: null, waMarketingConsent: true, OR: [{ phone: local }, { altPhone: local }] },
    data: { waMarketingConsent: false, waMarketingRevokedAt: /* @__PURE__ */ new Date(), waConsentSource: "\u0627\u0644\u0645\u0631\u064A\u0636 \u0637\u0644\u0628 \u0627\u0644\u0625\u064A\u0642\u0627\u0641 \u0639\u0628\u0631 \u0648\u0627\u062A\u0633\u0627\u0628" }
  });
  if (r.count) await db.waMessage.updateMany({ where: { category: "MARKETING", status: "PENDING", phone: (0, import_template.waNumber)(local) }, data: { status: "CANCELLED", error: "\u0627\u0644\u0645\u0631\u064A\u0636 \u0637\u0644\u0628 \u0625\u064A\u0642\u0627\u0641 \u0627\u0644\u0631\u0633\u0627\u0626\u0644 \u0627\u0644\u062A\u0633\u0648\u064A\u0642\u064A\u0629" } });
  return r.count;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  applyNotifyStatus,
  cancelInvoiceMessages,
  inSendWindow,
  processWaQueue,
  queueInvoiceThanks,
  revokeMarketingByPhone,
  sendClaimed,
  varsFor
});
