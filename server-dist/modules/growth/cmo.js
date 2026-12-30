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
var cmo_exports = {};
__export(cmo_exports, {
  CmoError: () => CmoError,
  chat: () => chat,
  conversationSamples: () => conversationSamples,
  generateReport: () => generateReport,
  mask: () => mask,
  runScheduledReports: () => runScheduledReports
});
module.exports = __toCommonJS(cmo_exports);
var import_sdk = __toESM(require("@anthropic-ai/sdk"));
var import_prisma = require("../../lib/prisma");
var import_dates = require("../../lib/dates");
var import_notify = require("../../lib/notify");
var import_env = require("../../config/env");
var import_config = require("./config");
var import_connections = require("./connections");
var import_metrics = require("./metrics");
const PRICES = {
  "claude-opus-5-5": { in: 4, out: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { in: 2, out: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, cacheRead: 0.01 }
};
const costOf = (model, u) => {
  const p = PRICES[model] ?? PRICES["claude-opus-5-5"];
  return ((u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.in * 1.25) / 1e6;
};
class CmoError extends Error {
}
async function client() {
  const key = (0, import_connections.secret)(await (0, import_connections.loadConnections)(), "anthropicKey");
  if (!key) throw new CmoError("\u0645\u0641\u062A\u0627\u062D Claude \u063A\u064A\u0631 \u0645\u064F\u062F\u062E\u0644 (\u0634\u0627\u0634\u0629 \u0627\u0644\u0627\u062A\u0635\u0627\u0644\u0627\u062A)");
  return new import_sdk.default({ apiKey: key, ...!import_env.isProd && import_env.env.ANTHROPIC_BASE_URL && { baseURL: import_env.env.ANTHROPIC_BASE_URL }, maxRetries: 2, timeout: 12e4 });
}
async function capReached(capUsd) {
  const u = await import_prisma.prisma.growthUsage.findUnique({ where: { day_agent: { day: (0, import_dates.dateOnly)(), agent: "cmo" } } });
  return Number(u?.costUsd ?? 0) >= capUsd;
}
async function recordUsage(model, u) {
  const cost = costOf(model, u);
  const day2 = (0, import_dates.dateOnly)();
  await import_prisma.prisma.growthUsage.upsert({
    where: { day_agent: { day: day2, agent: "cmo" } },
    create: { day: day2, agent: "cmo", costUsd: cost, inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, calls: 1 },
    update: { costUsd: { increment: cost }, inputTokens: { increment: u.input_tokens ?? 0 }, outputTokens: { increment: u.output_tokens ?? 0 }, cacheRead: { increment: u.cache_read_input_tokens ?? 0 }, calls: { increment: 1 } }
  });
  return cost;
}
function mask(text, names = []) {
  let t = text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[\u0628\u0631\u064A\u062F]").replace(/(?:\+|00)?\d[\d\s-]{6,}\d/g, "[\u0631\u0642\u0645]");
  for (const n of names.filter((x) => x && x.trim().length >= 2)) {
    for (const part of n.split(/\s+/).filter((p) => p.length >= 3)) t = t.split(part).join("[\u0627\u0633\u0645]");
  }
  return t;
}
async function conversationSamples(from, to, limit = 12) {
  const convs = await import_prisma.prisma.growthConversation.findMany({
    where: { lastMessageAt: { gte: from, lte: to } },
    orderBy: { lastMessageAt: "desc" },
    take: limit,
    include: { lead: { select: { fullName: true, status: true, lostReason: true } }, messages: { orderBy: { at: "asc" }, take: 30, select: { direction: true, author: true, body: true } } }
  });
  return convs.map((c, i) => {
    const names = [c.lead?.fullName ?? "", c.displayName ?? ""];
    const lines = c.messages.map((m) => `${m.direction === "IN" ? "\u0627\u0644\u0639\u0645\u064A\u0644" : m.author === "STAFF" ? "\u0627\u0644\u0645\u0648\u0638\u0641" : m.author === "SYSTEM" ? "\u0627\u0644\u0646\u0638\u0627\u0645" : "\u0627\u0644\u0648\u0643\u064A\u0644"}: ${mask(m.body ?? "", names)}`);
    return `### \u0645\u062D\u0627\u062F\u062B\u0629 ${i + 1} (${c.channel}) \u2014 \u0627\u0644\u0646\u062A\u064A\u062C\u0629: ${c.lead?.status ?? "\u2014"}${c.lead?.lostReason ? ` \u2014 \u0633\u0628\u0628 \u0627\u0644\u062E\u0633\u0627\u0631\u0629: ${mask(c.lead.lostReason, names)}` : ""}
${lines.join("\n")}`;
  }).join("\n\n");
}
const CMO_SYSTEM = `\u0623\u0646\u062A \u0645\u062F\u064A\u0631 \u062A\u0633\u0648\u064A\u0642 (CMO) \u0644\u0639\u064A\u0627\u062F\u0629 \u0637\u0628\u064A\u0629 \u0641\u064A \u0627\u0644\u0623\u0631\u062F\u0646. \u0645\u0647\u0645\u062A\u0643 \u062A\u062D\u0644\u064A\u0644 \u0623\u062F\u0627\u0621 \u0646\u0638\u0627\u0645 \u0627\u0633\u062A\u0642\u0637\u0627\u0628 \u0627\u0644\u0645\u0631\u0636\u0649 \u0648\u0643\u062A\u0627\u0628\u0629 \u062A\u0648\u0635\u064A\u0627\u062A \u0639\u0645\u0644\u064A\u0629.
\u0642\u0648\u0627\u0639\u062F:
- \u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0623\u0631\u0642\u0627\u0645 \u0627\u0644\u0645\u0639\u0637\u0627\u0629 \u0641\u0642\u0637 \u0643\u0645\u0627 \u0647\u064A\u061B \u0644\u0627 \u062A\u062D\u0633\u0628 \u0623\u0631\u0642\u0627\u0645\u0627\u064B \u062C\u062F\u064A\u062F\u0629 \u0648\u0644\u0627 \u062A\u062E\u062A\u0631\u0639 \u0623\u0631\u0642\u0627\u0645\u0627\u064B. \u0625\u0630\u0627 \u0627\u0644\u0631\u0642\u0645 \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u0642\u0644 \u0630\u0644\u0643.
- \u0627\u0630\u0643\u0631 \u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0630\u064A \u0627\u0639\u062A\u0645\u062F\u062A \u0639\u0644\u064A\u0647 \u0628\u062C\u0627\u0646\u0628 \u0643\u0644 \u0627\u0633\u062A\u0646\u062A\u0627\u062C.
- \u0644\u0627 \u062A\u0642\u062F\u0651\u0645 \u0646\u0635\u0627\u0626\u062D \u0637\u0628\u064A\u0629 \u0648\u0644\u0627 \u0627\u062F\u0639\u0627\u0621\u0627\u062A \u0639\u0644\u0627\u062C\u064A\u0629 \u0641\u064A \u0627\u0644\u062D\u0645\u0644\u0627\u062A \u0627\u0644\u0645\u0642\u062A\u0631\u062D\u0629\u060C \u0648\u0627\u0644\u062A\u0632\u0645 \u0628\u0633\u064A\u0627\u0633\u0627\u062A \u0645\u064A\u062A\u0627 \u0644\u0644\u0625\u0639\u0644\u0627\u0646\u0627\u062A \u0627\u0644\u0635\u062D\u064A\u0629.
- \u0627\u0642\u062A\u0631\u0627\u062D\u0627\u062A\u0643 \u062A\u0646\u062A\u0638\u0631 \u0645\u0648\u0627\u0641\u0642\u0629 \u0627\u0644\u0645\u062F\u064A\u0631 \u0648\u0644\u0627 \u062A\u0646\u0641\u0651\u0630 \u062A\u0644\u0642\u0627\u0626\u064A\u0627\u064B\u061B \u0627\u0643\u062A\u0628 \u0644\u0643\u0644 \u0627\u0642\u062A\u0631\u0627\u062D \u0627\u0644\u0633\u0628\u0628 \u0648\u0627\u0644\u0623\u062B\u0631 \u0627\u0644\u0645\u062A\u0648\u0642\u0639.
- \u0627\u0643\u062A\u0628 \u0628\u0627\u0644\u0639\u0631\u0628\u064A\u0629 \u0627\u0644\u0648\u0627\u0636\u062D\u0629 \u0648\u0627\u0644\u0645\u062E\u062A\u0635\u0631\u0629.`;
const REPORT_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "\u0645\u0644\u062E\u0635 \u062A\u0646\u0641\u064A\u0630\u064A \u0645\u0646 3-6 \u062C\u0645\u0644 \u0645\u0639 \u0627\u0644\u0623\u0631\u0642\u0627\u0645" },
    insights: { type: "array", items: { type: "object", properties: { title: { type: "string" }, detail: { type: "string" } }, required: ["title", "detail"], additionalProperties: false } },
    proposals: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["KNOWLEDGE", "OBJECTION", "AGENT_INSTRUCTION", "CAMPAIGN", "OFFER", "FOLLOW_UP", "OTHER"] },
          title: { type: "string" },
          rationale: { type: "string" },
          expectedImpact: { type: "string" },
          content: { type: "string", description: "\u0627\u0644\u0646\u0635 \u0627\u0644\u0645\u0642\u062A\u0631\u062D \u0628\u0627\u0644\u0636\u0628\u0637 (\u0631\u062F\u060C \u062A\u0639\u0644\u064A\u0645\u0627\u062A\u060C \u0646\u0635 \u062D\u0645\u0644\u0629)" }
        },
        required: ["type", "title", "rationale", "expectedImpact", "content"],
        additionalProperties: false
      }
    }
  },
  required: ["summary", "insights", "proposals"],
  additionalProperties: false
};
const previous = (from, to) => {
  const len = to.getTime() - from.getTime();
  return { from: new Date(from.getTime() - len - 1), to: new Date(from.getTime() - 1) };
};
async function generateReport(kind, from, to, userId = null) {
  const cfg = await (0, import_config.loadGrowthConfig)();
  const metrics = await (0, import_metrics.computeMetrics)(from, to);
  const prev = previous(from, to);
  const before = await (0, import_metrics.computeMetrics)(prev.from, prev.to);
  const base = { kind, periodFrom: from, periodTo: to, metrics: { current: metrics, previous: before }, createdById: userId };
  let why = null;
  if (!cfg.agents.cmo.enabled) why = "\u0645\u062F\u064A\u0631 \u0627\u0644\u062A\u0633\u0648\u064A\u0642 \u0627\u0644\u0630\u0643\u064A \u0645\u062A\u0648\u0642\u0641 \u2014 \u0627\u0644\u0623\u0631\u0642\u0627\u0645 \u0641\u0642\u0637";
  else if (await capReached(cfg.agents.cmo.dailyCapUsd)) why = "\u0648\u0635\u0644 \u0645\u062F\u064A\u0631 \u0627\u0644\u062A\u0633\u0648\u064A\u0642 \u0644\u0633\u0642\u0641 \u0627\u0644\u0625\u0646\u0641\u0627\u0642 \u0627\u0644\u064A\u0648\u0645\u064A \u2014 \u0627\u0644\u0623\u0631\u0642\u0627\u0645 \u0641\u0642\u0637";
  if (why) return import_prisma.prisma.growthReport.create({ data: { ...base, status: "METRICS_ONLY", error: why } });
  try {
    const ai = await client();
    const samples = await conversationSamples(from, to);
    const model = cfg.agents.cmo.model;
    const r = await ai.beta.messages.create({
      model,
      max_tokens: 16e3,
      system: CMO_SYSTEM,
      messages: [{ role: "user", content: `\u062A\u0642\u0631\u064A\u0631 ${kind} \u0644\u0644\u0641\u062A\u0631\u0629 ${from.toISOString().slice(0, 10)} \u0625\u0644\u0649 ${to.toISOString().slice(0, 10)}.

# \u0627\u0644\u0623\u0631\u0642\u0627\u0645 (\u0645\u062D\u0633\u0648\u0628\u0629 \u0645\u0646 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A)
${JSON.stringify(metrics)}

# \u0627\u0644\u0641\u062A\u0631\u0629 \u0627\u0644\u0633\u0627\u0628\u0642\u0629 \u0644\u0644\u0645\u0642\u0627\u0631\u0646\u0629
${JSON.stringify(before)}

# \u0639\u064A\u0646\u0629 \u0645\u062D\u0627\u062F\u062B\u0627\u062A (\u0628\u0639\u062F \u0625\u062E\u0641\u0627\u0621 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0634\u062E\u0635\u064A\u0629)
${samples || "(\u0644\u0627 \u064A\u0648\u062C\u062F)"}

\u0627\u0643\u062A\u0628: \u0627\u0644\u0645\u0644\u062E\u0635\u060C \u0623\u0647\u0645 \u0627\u0644\u0645\u0644\u0627\u062D\u0638\u0627\u062A (\u0645\u0627 \u0646\u062C\u062D\u060C \u0623\u064A\u0646 \u0646\u062E\u0633\u0631 \u0627\u0644\u0639\u0645\u0644\u0627\u0621\u060C \u0627\u0644\u0627\u0639\u062A\u0631\u0627\u0636\u0627\u062A \u063A\u064A\u0631 \u0627\u0644\u0645\u0639\u0627\u0644\u062C\u0629\u060C \u0627\u0644\u0623\u0633\u0626\u0644\u0629 \u0628\u0644\u0627 \u0625\u062C\u0627\u0628\u0629)\u060C \u0648\u0627\u0642\u062A\u0631\u0627\u062D\u0627\u062A \u0645\u062D\u062F\u062F\u0629 \u0642\u0627\u0628\u0644\u0629 \u0644\u0644\u062A\u0646\u0641\u064A\u0630.` }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: REPORT_SCHEMA } },
      ...model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }
    });
    const cost = await recordUsage(r.model, r.usage);
    if (r.stop_reason === "refusal") throw new CmoError("\u0631\u0641\u0636 \u0627\u0644\u0646\u0645\u0648\u0630\u062C \u0643\u062A\u0627\u0628\u0629 \u0627\u0644\u062A\u062D\u0644\u064A\u0644");
    const text = r.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    const out = JSON.parse(text);
    const report = await import_prisma.prisma.growthReport.create({
      data: {
        ...base,
        status: "READY",
        summary: out.summary,
        insights: out.insights,
        model: r.model,
        costUsd: cost,
        proposals: { create: out.proposals.slice(0, 10).map((p) => ({ type: p.type, title: p.title.slice(0, 200), rationale: p.rationale, expectedImpact: p.expectedImpact, content: p.content })) }
      }
    });
    if (out.proposals.length) await (0, import_notify.notifyPermission)("growth.agents.manage", { type: "SYSTEM", title: `\u0645\u0642\u062A\u0631\u062D\u0627\u062A \u062C\u062F\u064A\u062F\u0629 \u0645\u0646 \u0645\u062F\u064A\u0631 \u0627\u0644\u062A\u0633\u0648\u064A\u0642 (${out.proposals.length})`, body: out.summary.slice(0, 200), link: "/growth/cmo", dedupeKey: `growth-report:${report.id}` });
    return report;
  } catch (e) {
    return import_prisma.prisma.growthReport.create({ data: { ...base, status: "FAILED", error: e.message.slice(0, 500) } });
  }
}
const CHAT_TOOLS = [
  {
    name: "get_metrics",
    description: "\u0623\u0631\u0642\u0627\u0645 \u0627\u0644\u0646\u0645\u0648 \u0644\u0641\u062A\u0631\u0629 (\u0645\u0646 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A): \u0627\u0644\u0639\u0645\u0644\u0627\u0621\u060C \u0627\u0644\u062A\u062D\u0648\u064A\u0644\u060C \u0627\u0644\u0642\u0646\u0648\u0627\u062A\u060C \u0627\u0644\u062E\u062F\u0645\u0627\u062A\u060C \u0627\u0644\u0645\u062D\u0627\u062F\u062B\u0627\u062A\u060C \u0627\u0644\u0645\u0643\u0627\u0644\u0645\u0627\u062A\u060C \u0627\u0644\u0625\u064A\u0631\u0627\u062F\u0627\u062A\u060C \u0627\u0644\u0625\u0646\u0641\u0627\u0642 \u0627\u0644\u0625\u0639\u0644\u0627\u0646\u064A \u0648\u062A\u0643\u0644\u0641\u0629 \u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064A.",
    input_schema: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" } }, required: ["from", "to"], additionalProperties: false }
  },
  {
    name: "conversation_samples",
    description: "\u0639\u064A\u0646\u0629 \u0645\u062D\u0627\u062F\u062B\u0627\u062A \u062D\u062F\u064A\u062B\u0629 \u0644\u0641\u062A\u0631\u0629 \u0628\u0639\u062F \u0625\u062E\u0641\u0627\u0621 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0634\u062E\u0635\u064A\u0629 (\u0644\u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0623\u0633\u0644\u0648\u0628 \u0648\u0627\u0644\u0627\u0639\u062A\u0631\u0627\u0636\u0627\u062A).",
    input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 20 } }, required: ["from", "to"], additionalProperties: false }
  },
  {
    name: "open_questions",
    description: "\u0623\u0633\u0626\u0644\u0629 \u0627\u0644\u0639\u0645\u0644\u0627\u0621 \u0627\u0644\u062A\u064A \u0644\u0627 \u064A\u0648\u062C\u062F \u0644\u0647\u0627 \u062C\u0648\u0627\u0628 \u0645\u0639\u062A\u0645\u062F \u0628\u0639\u062F.",
    input_schema: { type: "object", properties: {}, additionalProperties: false }
  }
];
const day = (s, end = false) => {
  const d = /* @__PURE__ */ new Date(`${String(s).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) throw new Error("\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u062D\u064A\u062D");
  if (end) d.setHours(23, 59, 59, 999);
  return d;
};
async function runChatTool(name, input) {
  try {
    if (name === "get_metrics") return JSON.stringify(await (0, import_metrics.computeMetrics)(day(String(input.from)), day(String(input.to), true)));
    if (name === "conversation_samples") return await conversationSamples(day(String(input.from)), day(String(input.to), true), Math.min(20, Number(input.limit) || 10)) || "\u0644\u0627 \u062A\u0648\u062C\u062F \u0645\u062D\u0627\u062F\u062B\u0627\u062A";
    if (name === "open_questions") return JSON.stringify(await import_prisma.prisma.growthQuestion.findMany({ where: { status: "OPEN" }, orderBy: { askedCount: "desc" }, take: 30, select: { question: true, askedCount: true, channel: true } }));
    return "\u0623\u062F\u0627\u0629 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641\u0629";
  } catch (e) {
    return `\u062E\u0637\u0623: ${e.message}`;
  }
}
async function chat(userId, message) {
  const cfg = await (0, import_config.loadGrowthConfig)();
  if (!cfg.agents.cmo.enabled) throw new CmoError("\u0645\u062F\u064A\u0631 \u0627\u0644\u062A\u0633\u0648\u064A\u0642 \u0627\u0644\u0630\u0643\u064A \u0645\u062A\u0648\u0642\u0641 \u2014 \u0634\u063A\u0651\u0644\u0647 \u0645\u0646 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0648\u0643\u0644\u0627\u0621");
  if (await capReached(cfg.agents.cmo.dailyCapUsd)) throw new CmoError("\u0648\u0635\u0644 \u0645\u062F\u064A\u0631 \u0627\u0644\u062A\u0633\u0648\u064A\u0642 \u0644\u0633\u0642\u0641 \u0627\u0644\u0625\u0646\u0641\u0627\u0642 \u0627\u0644\u064A\u0648\u0645\u064A");
  const ai = await client();
  const past = await import_prisma.prisma.growthCmoMessage.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 16 });
  const msgs = past.reverse().map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.content }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  msgs.push({ role: "user", content: message });
  await import_prisma.prisma.growthCmoMessage.create({ data: { userId, role: "user", content: message } });
  const model = cfg.agents.cmo.model;
  const system = `${CMO_SYSTEM}
\u0627\u0644\u064A\u0648\u0645: ${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}. \u0644\u0644\u0623\u0631\u0642\u0627\u0645 \u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0623\u062F\u0648\u0627\u062A \u062F\u0627\u0626\u0645\u0627\u064B \u0648\u0627\u0630\u0643\u0631 \u0627\u0644\u0641\u062A\u0631\u0629 \u0648\u0627\u0644\u0623\u0631\u0642\u0627\u0645 \u0627\u0644\u062A\u064A \u0627\u0639\u062A\u0645\u062F\u062A \u0639\u0644\u064A\u0647\u0627.`;
  let total = 0;
  for (let i = 0; i < 6; i++) {
    const r = await ai.beta.messages.create({
      model,
      max_tokens: 8e3,
      system,
      tools: CHAT_TOOLS,
      messages: msgs,
      output_config: { effort: "medium" },
      ...model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }
    });
    total += await recordUsage(r.model, r.usage);
    if (r.stop_reason === "refusal") throw new CmoError("\u0631\u0641\u0636 \u0627\u0644\u0646\u0645\u0648\u0630\u062C \u0627\u0644\u0625\u062C\u0627\u0628\u0629 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628");
    const calls = r.content.filter((b) => b.type === "tool_use");
    if (r.stop_reason !== "tool_use" || !calls.length) {
      const text = r.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim() || "\u2014";
      return import_prisma.prisma.growthCmoMessage.create({ data: { userId, role: "assistant", content: text, costUsd: total } });
    }
    msgs.push({ role: "assistant", content: r.content });
    msgs.push({ role: "user", content: await Promise.all(calls.map(async (c) => ({ type: "tool_result", tool_use_id: c.id, content: await runChatTool(c.name, c.input ?? {}) }))) });
  }
  return import_prisma.prisma.growthCmoMessage.create({ data: { userId, role: "assistant", content: "\u0644\u0645 \u0623\u0635\u0644 \u0644\u0625\u062C\u0627\u0628\u0629 \u0643\u0627\u0645\u0644\u0629\u060C \u062C\u0631\u0651\u0628 \u0633\u0624\u0627\u0644\u0627\u064B \u0623\u062F\u0642.", costUsd: total } });
}
async function runScheduledReports(now = /* @__PURE__ */ new Date()) {
  const cfg = await (0, import_config.loadGrowthConfig)();
  if (!cfg.agents.cmo.enabled || now.getHours() < cfg.agents.cmo.reportHour) return [];
  const made = [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const plan = [{ kind: "DAILY", from: new Date(today.getTime() - 864e5), to: new Date(today.getTime() - 1) }];
  if (now.getDay() === 0) plan.push({ kind: "WEEKLY", from: new Date(today.getTime() - 7 * 864e5), to: new Date(today.getTime() - 1) });
  if (now.getDate() === 1) plan.push({ kind: "MONTHLY", from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(today.getTime() - 1) });
  for (const p of plan) {
    const exists = await import_prisma.prisma.growthReport.findFirst({ where: { kind: p.kind, periodFrom: p.from } });
    if (exists) continue;
    const r = await generateReport(p.kind, p.from, p.to);
    made.push(r.id);
  }
  return made;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CmoError,
  chat,
  conversationSamples,
  generateReport,
  mask,
  runScheduledReports
});
