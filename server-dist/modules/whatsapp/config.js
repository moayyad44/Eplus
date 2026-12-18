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
var config_exports = {};
__export(config_exports, {
  DEFAULT_INVOICE_TEXT: () => DEFAULT_INVOICE_TEXT,
  DEFAULT_REVIEW_URL: () => DEFAULT_REVIEW_URL,
  loadWaConfig: () => loadWaConfig,
  saveWaConfig: () => saveWaConfig,
  waConfigSchema: () => waConfigSchema
});
module.exports = __toCommonJS(config_exports);
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
const KEY = "whatsapp";
const hhmm = import_zod.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "\u0627\u0644\u0648\u0642\u062A \u0628\u0635\u064A\u063A\u0629 24 \u0633\u0627\u0639\u0629 \u0645\u062B\u0644 21:00");
const templateName = import_zod.z.string().trim().regex(/^[a-z0-9_]{1,512}$/, "\u0627\u0633\u0645 \u0627\u0644\u0642\u0627\u0644\u0628: \u0623\u062D\u0631\u0641 \u0625\u0646\u062C\u0644\u064A\u0632\u064A\u0629 \u0635\u063A\u064A\u0631\u0629 \u0648\u0623\u0631\u0642\u0627\u0645 \u0648 _ \u0641\u0642\u0637 (\u0645\u062B\u0644 invoice_thanks)");
const DEFAULT_REVIEW_URL = "https://maps.app.goo.gl/h5gvH51g3rKWc7zL9";
const DEFAULT_INVOICE_TEXT = [
  "\u0623\u0647\u0644\u0627\u064B \u0648\u0633\u0647\u0644\u0627\u064B \u0628\u0643 \u0641\u064A EmergencyPlus.",
  "",
  "\u0646\u0634\u0643\u0631\u0643 \u0639\u0644\u0649 \u0632\u064A\u0627\u0631\u062A\u0643 \u0644\u0646\u0627 \u0648\u062B\u0642\u062A\u0643 \u0628\u062E\u062F\u0645\u0627\u062A\u0646\u0627\u060C \u0648\u0646\u062A\u0645\u0646\u0649 \u0644\u0643 \u062F\u0648\u0627\u0645 \u0627\u0644\u0635\u062D\u0629 \u0648\u0627\u0644\u0639\u0627\u0641\u064A\u0629.",
  "",
  "\u064A\u0633\u0639\u062F\u0646\u0627 \u0645\u0639\u0631\u0641\u0629 \u0631\u0623\u064A\u0643 \u0628\u062A\u062C\u0631\u0628\u062A\u0643 \u0645\u0639\u0646\u0627\u060C \u0648\u0646\u0642\u062F\u0651\u0631 \u0645\u0646\u0643 \u062A\u062E\u0635\u064A\u0635 \u062F\u0642\u064A\u0642\u0629 \u0644\u062A\u0642\u064A\u064A\u0645 \u0627\u0644\u0639\u064A\u0627\u062F\u0629 \u0639\u0644\u0649 Google Maps\u060C \u0641\u0645\u0644\u0627\u062D\u0638\u0627\u062A\u0643 \u062A\u0633\u0627\u0639\u062F\u0646\u0627 \u0639\u0644\u0649 \u062A\u0637\u0648\u064A\u0631 \u062E\u062F\u0645\u0627\u062A\u0646\u0627 \u0648\u062A\u0642\u062F\u064A\u0645 \u0627\u0644\u0623\u0641\u0636\u0644 \u062F\u0627\u0626\u0645\u0627\u064B.",
  "",
  "\u0631\u0627\u0628\u0637 \u0627\u0644\u062A\u0642\u064A\u064A\u0645:",
  "{review_link}",
  "",
  "EmergencyPlus \u2013 \u0635\u062D\u062A\u0643 \u0623\u0648\u0644\u0648\u064A\u062A\u0646\u0627."
].join("\n");
const waConfigSchema = import_zod.z.object({
  /** Master switch: nothing is sent (or queued) while off. */
  enabled: import_zod.z.boolean().default(false),
  /** Thanks + review request after each issued invoice. */
  invoice: import_zod.z.object({
    enabled: import_zod.z.boolean().default(true),
    templateName: templateName.default("invoice_thanks"),
    language: import_zod.z.string().trim().min(2).max(10).default("ar"),
    text: import_zod.z.string().trim().min(10, "\u0646\u0635 \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0642\u0635\u064A\u0631").max(1024, "\u0648\u0627\u062A\u0633\u0627\u0628 \u064A\u0633\u0645\u062D \u0628\u0640 1024 \u062D\u0631\u0641 \u0643\u062D\u062F \u0623\u0642\u0635\u0649").default(DEFAULT_INVOICE_TEXT),
    /** Minutes after the invoice is issued (an invoice cancelled meanwhile sends nothing). */
    delayMinutes: import_zod.z.number().int().min(0).max(1440).default(10)
  }).default({}),
  reviewUrl: import_zod.z.string().trim().url("\u0631\u0627\u0628\u0637 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D").max(300).default(DEFAULT_REVIEW_URL),
  /** Messages wait for this window (a message due at night goes out in the morning). */
  sendFrom: hhmm.default("09:00"),
  sendTo: hhmm.default("21:00"),
  /** Campaigns and greetings (next stages): off until the manager switches them on. */
  campaignsEnabled: import_zod.z.boolean().default(false),
  /** At most this many marketing messages per patient in 30 days. */
  maxMarketingPer30Days: import_zod.z.number().int().min(1).max(30).default(4),
  /** At least this many days between two campaigns to the same patient. */
  minDaysBetweenCampaigns: import_zod.z.number().int().min(0).max(365).default(7)
});
async function loadWaConfig(db = import_prisma.prisma) {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const p = waConfigSchema.safeParse(row?.value ?? {});
  return p.success ? p.data : waConfigSchema.parse({});
}
async function saveWaConfig(db, value, userId) {
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedBy: userId }, update: { value, updatedBy: userId } });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEFAULT_INVOICE_TEXT,
  DEFAULT_REVIEW_URL,
  loadWaConfig,
  saveWaConfig,
  waConfigSchema
});
