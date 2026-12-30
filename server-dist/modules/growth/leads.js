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
var leads_exports = {};
__export(leads_exports, {
  LEAD_STATUSES: () => LEAD_STATUSES,
  cleanPhone: () => cleanPhone,
  findLeadByPhone: () => findLeadByPhone,
  recordContact: () => recordContact,
  resolveLead: () => resolveLead,
  statusSideEffects: () => statusSideEffects
});
module.exports = __toCommonJS(leads_exports);
var import_phone = require("../../lib/phone");
const LEAD_STATUSES = [
  "NEW",
  "INTERESTED",
  "APPOINTMENT_REQUESTED",
  "APPOINTMENT_CONFIRMED",
  "VISITED",
  "NOT_INTERESTED",
  "FOLLOW_UP",
  "HUMAN_SUPPORT"
];
function cleanPhone(raw) {
  if (!raw) return null;
  const p = (0, import_phone.normalizePhone)(raw);
  return /^0\d{8,9}$/.test(p) || /^\d{10,15}$/.test(p) ? p : null;
}
async function lock(tx, key) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"growth-lead:" + key}))`;
}
async function resolveLead(tx, id) {
  let lead = await tx.growthLead.findUnique({ where: { id } });
  for (let i = 0; lead?.mergedIntoId && i < 10; i++) lead = await tx.growthLead.findUnique({ where: { id: lead.mergedIntoId } });
  return lead;
}
async function findLeadByPhone(tx, phone) {
  return tx.growthLead.findFirst({ where: { phone, mergedIntoId: null }, orderBy: { createdAt: "asc" } });
}
async function recordContact(tx, input) {
  const phone = cleanPhone(input.phone ?? (input.channel === "WHATSAPP" || input.channel === "PHONE" ? input.externalId : null));
  const extId = input.externalId?.trim() || null;
  if (phone) await lock(tx, phone);
  if (extId) await lock(tx, `${input.channel}:${extId}`);
  let lead = null;
  if (extId) {
    const ident = await tx.growthLeadIdentity.findUnique({ where: { channel_externalId: { channel: input.channel, externalId: extId } } });
    if (ident) lead = await resolveLead(tx, ident.leadId);
  }
  if (!lead && phone) lead = await findLeadByPhone(tx, phone);
  const now = /* @__PURE__ */ new Date();
  let created = false;
  if (!lead) {
    lead = await tx.growthLead.create({
      data: {
        fullName: input.fullName?.trim() || input.displayName?.trim() || null,
        phone,
        source: input.channel,
        sourceDetail: input.sourceDetail ?? null,
        growthServiceId: input.growthServiceId ?? null,
        createdById: input.userId ?? null,
        firstContactAt: now,
        lastContactAt: now
      }
    });
    created = true;
  } else {
    lead = await tx.growthLead.update({
      where: { id: lead.id },
      data: {
        lastContactAt: now,
        ...!lead.fullName && (input.fullName || input.displayName) && { fullName: (input.fullName || input.displayName).trim() },
        ...!lead.phone && phone && { phone },
        ...!lead.growthServiceId && input.growthServiceId && { growthServiceId: input.growthServiceId }
      }
    });
  }
  if (extId) {
    await tx.growthLeadIdentity.upsert({
      where: { channel_externalId: { channel: input.channel, externalId: extId } },
      create: { leadId: lead.id, channel: input.channel, externalId: extId, displayName: input.displayName ?? null },
      update: {}
    });
  }
  await tx.growthLeadActivity.create({
    data: { leadId: lead.id, type: created ? "created" : "contact", channel: input.channel, body: input.note ?? null, actor: input.actor, userId: input.userId ?? null }
  });
  return { lead, created };
}
function statusSideEffects(lead, status) {
  const now = /* @__PURE__ */ new Date();
  const d = { status };
  if (status === "APPOINTMENT_CONFIRMED" && !lead.confirmedAt) d.confirmedAt = now;
  if (status === "VISITED") {
    if (!lead.visitedAt) d.visitedAt = now;
    if (!lead.confirmedAt) d.confirmedAt = now;
  }
  if (status === "NOT_INTERESTED" || status === "VISITED" || status === "APPOINTMENT_CONFIRMED") d.nextFollowUpAt = null;
  return d;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LEAD_STATUSES,
  cleanPhone,
  findLeadByPhone,
  recordContact,
  resolveLead,
  statusSideEffects
});
