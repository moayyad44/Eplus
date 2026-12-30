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
  emergencyHits: () => emergencyHits,
  growthConfigSchema: () => growthConfigSchema,
  loadGrowthConfig: () => loadGrowthConfig,
  saveGrowthConfig: () => saveGrowthConfig
});
module.exports = __toCommonJS(config_exports);
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
const KEY = "growth";
const agent = (model, dailyCapUsd) => import_zod.z.object({
  /** Switched off = the agent does not answer at all (staff work by hand). Each agent stops on its own. */
  enabled: import_zod.z.boolean().default(false),
  /** The AI model, changeable later without code. */
  model: import_zod.z.string().trim().min(3).max(80).default(model),
  /** Spending ceiling per day; when reached the agent stops and staff are alerted. */
  dailyCapUsd: import_zod.z.number().min(0).max(1e3).default(dailyCapUsd)
});
const hhmm = import_zod.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "\u0627\u0644\u0648\u0642\u062A \u0628\u0635\u064A\u063A\u0629 24 \u0633\u0627\u0639\u0629 \u0645\u062B\u0644 21:00");
const growthConfigSchema = import_zod.z.object({
  agents: import_zod.z.object({
    voice: agent("claude-sonnet-5-5", 10).extend({
      /** When calls reach the agent: only after hours, when nobody answers, or always. */
      mode: import_zod.z.enum(["AFTER_HOURS", "NO_ANSWER", "ALWAYS"]).default("NO_ANSWER"),
      /** Estimated cost per call minute (voice platform + AI), used for the daily cap and reports. */
      costPerMinUsd: import_zod.z.number().min(0).max(5).default(0.1)
    }).default({}),
    social: agent("claude-sonnet-5-5", 5).extend({
      whatsapp: import_zod.z.boolean().default(true),
      messenger: import_zod.z.boolean().default(true),
      instagram: import_zod.z.boolean().default(true)
    }).default({}),
    cmo: agent("claude-opus-5-5", 3).extend({
      /** Daily report written automatically after this hour (clinic time); weekly on Sundays, monthly on the 1st. */
      reportHour: import_zod.z.number().int().min(0).max(23).default(7)
    }).default({})
  }).default({}),
  /** Said at the start of every conversation: the customer must know it is an AI assistant. */
  disclosure: import_zod.z.string().trim().min(5).max(300).default("\u0623\u0647\u0644\u0627\u064B \u0648\u0633\u0647\u0644\u0627\u064B\u060C \u0645\u0639\u0643 \u0627\u0644\u0645\u0633\u0627\u0639\u062F \u0627\u0644\u0630\u0643\u064A \u0644\u0639\u064A\u0627\u062F\u0629 EmergencyPlus. \u0643\u064A\u0641 \u0628\u0642\u062F\u0631 \u0623\u0633\u0627\u0639\u062F\u0643\u061F"),
  handoffMessage: import_zod.z.string().trim().min(5).max(300).default("\u0631\u062D \u0623\u062D\u0648\u0651\u0644\u0643 \u0647\u0644\u0651\u0642 \u0644\u0623\u062D\u062F \u0632\u0645\u0644\u0627\u0626\u0646\u0627 \u0628\u0627\u0644\u0639\u064A\u0627\u062F\u0629\u060C \u0644\u062D\u0638\u0627\u062A \u0645\u0646 \u0641\u0636\u0644\u0643."),
  unknownAnswerMessage: import_zod.z.string().trim().min(5).max(300).default("\u0633\u0624\u0627\u0644 \u0645\u0647\u0645\u060C \u062E\u0644\u064A\u0646\u064A \u0623\u062A\u0623\u0643\u062F \u0645\u0646 \u0627\u0644\u0645\u0639\u0644\u0648\u0645\u0629 \u0648\u0623\u0631\u062C\u0639\u0644\u0643 \u0628\u0623\u0642\u0631\u0628 \u0648\u0642\u062A."),
  emergencyMessage: import_zod.z.string().trim().min(5).max(400).default("\u0625\u0630\u0627 \u0627\u0644\u062D\u0627\u0644\u0629 \u0637\u0627\u0631\u0626\u0629 \u0644\u0627 \u062A\u0633\u062A\u0646\u0649: \u0627\u062A\u0635\u0644 \u0641\u0648\u0631\u0627\u064B \u0639\u0644\u0649 911 \u0623\u0648 \u062A\u0648\u062C\u0651\u0647 \u0644\u0623\u0642\u0631\u0628 \u0642\u0633\u0645 \u0637\u0648\u0627\u0631\u0626."),
  /** Words that stop any selling and trigger the emergency message + an alert. Checked by code, not by the AI. */
  emergencyKeywords: import_zod.z.array(import_zod.z.string().trim().min(2).max(40)).max(80).default([
    "\u0623\u0644\u0645 \u0628\u0627\u0644\u0635\u062F\u0631",
    "\u0648\u062C\u0639 \u0635\u062F\u0631",
    "\u0636\u064A\u0642 \u0646\u0641\u0633",
    "\u0645\u0627 \u0628\u0642\u062F\u0631 \u0623\u062A\u0646\u0641\u0633",
    "\u0646\u0632\u064A\u0641",
    "\u0641\u0642\u062F\u0627\u0646 \u0648\u0639\u064A",
    "\u063A\u0627\u0628 \u0639\u0646 \u0627\u0644\u0648\u0639\u064A",
    "\u0625\u063A\u0645\u0627\u0621",
    "\u062A\u0634\u0646\u062C\u0627\u062A",
    "\u062C\u0644\u0637\u0629",
    "\u0633\u0643\u062A\u0629",
    "\u062D\u0627\u062F\u062B",
    "\u062A\u0633\u0645\u0645",
    "\u0627\u0646\u062A\u062D\u0627\u0631"
  ]),
  /** A message made only of one of these words means "stop messaging me" (handled by code). */
  stopKeywords: import_zod.z.array(import_zod.z.string().trim().min(2).max(40)).max(30).default(["stop", "\u0627\u064A\u0642\u0627\u0641", "\u0625\u064A\u0642\u0627\u0641", "\u0627\u0644\u063A\u0627\u0621 \u0627\u0644\u0627\u0634\u062A\u0631\u0627\u0643", "\u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0627\u0634\u062A\u0631\u0627\u0643"]),
  followUp: import_zod.z.object({
    enabled: import_zod.z.boolean().default(false),
    /** Hours after the last contact for each attempt (e.g. 24, then 72). */
    delaysHours: import_zod.z.array(import_zod.z.number().int().min(1).max(24 * 60)).min(1).max(5).default([24, 72]),
    maxAttempts: import_zod.z.number().int().min(0).max(5).default(2),
    quietStart: hhmm.default("21:00"),
    quietEnd: hhmm.default("09:00"),
    /** Marketing follow-ups only to customers who agreed (WhatsApp / Meta rules). */
    requireConsent: import_zod.z.boolean().default(true),
    /** Text of each attempt inside Meta's 24h window. {name} and {service} are filled in. */
    messages: import_zod.z.array(import_zod.z.string().trim().min(5).max(600)).min(1).max(5).default([
      "\u0645\u0631\u062D\u0628\u0627 {name} \u{1F44B} \u062D\u0628\u064A\u0646\u0627 \u0646\u0637\u0645\u0651\u0646 \u0639\u0644\u064A\u0643\u060C \u0625\u0630\u0627 \u062D\u0627\u0628 \u062A\u062D\u062C\u0632 \u0645\u0648\u0639\u062F {service} \u0623\u0648 \u0639\u0646\u062F\u0643 \u0623\u064A \u0633\u0624\u0627\u0644 \u0625\u062D\u0646\u0627 \u062C\u0627\u0647\u0632\u064A\u0646.",
      '\u0623\u0647\u0644\u064A\u0646 {name}\u060C \u0628\u0633 \u062A\u0630\u0643\u064A\u0631 \u0644\u0637\u064A\u0641 \u0625\u0646\u0647 \u0641\u064A\u0646\u0627 \u0646\u0631\u062A\u0628\u0644\u0643 \u0645\u0648\u0639\u062F {service} \u0628\u0627\u0644\u0648\u0642\u062A \u0627\u0644\u0644\u064A \u0628\u0646\u0627\u0633\u0628\u0643. \u0625\u0630\u0627 \u0645\u0627 \u0628\u062A\u062D\u0628 \u0646\u062A\u0648\u0627\u0635\u0644 \u0645\u0639\u0643 \u0627\u0643\u062A\u0628 "\u0627\u064A\u0642\u0627\u0641".'
    ]),
    /** WhatsApp after 24h: only an approved template (name + language from Meta). Empty = skip, staff decide. */
    waTemplate: import_zod.z.object({ name: import_zod.z.string().trim().max(120).default(""), language: import_zod.z.string().trim().max(10).default("ar") }).default({})
  }).default({}),
  privacy: import_zod.z.object({
    /** Days a finished conversation may stay on the cloud engine before it is deleted there. */
    cloudRetentionDays: import_zod.z.number().int().min(1).max(365).default(30)
  }).default({})
});
async function loadGrowthConfig(db = import_prisma.prisma) {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const p = growthConfigSchema.safeParse(row?.value ?? {});
  return p.success ? p.data : growthConfigSchema.parse({});
}
async function saveGrowthConfig(db, value, userId) {
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedBy: userId }, update: { value, updatedBy: userId } });
}
const norm = (s) => s.replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "\u0627").replace(/ة/g, "\u0647").replace(/ى/g, "\u064A").replace(/\s+/g, " ").trim().toLowerCase();
function emergencyHits(text, keywords) {
  const t = norm(text);
  return keywords.filter((k) => t.includes(norm(k)));
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  emergencyHits,
  growthConfigSchema,
  loadGrowthConfig,
  saveGrowthConfig
});
