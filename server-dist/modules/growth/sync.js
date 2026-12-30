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
var sync_exports = {};
__export(sync_exports, {
  applyEvent: () => applyEvent,
  buildSnapshot: () => buildSnapshot,
  loadSyncState: () => loadSyncState,
  pruneEventLog: () => pruneEventLog,
  runGrowthSync: () => runGrowthSync
});
module.exports = __toCommonJS(sync_exports);
var import_prisma = require("../../lib/prisma");
var import_dates = require("../../lib/dates");
var import_notify = require("../../lib/notify");
var import_env = require("../../config/env");
var import_config = require("./config");
var import_knowledge = require("./knowledge");
var import_availability = require("./availability");
var import_connections = require("./connections");
var import_engine = require("./engine");
var import_leads = require("./leads");
var import_questions = require("./questions");
var import_service = require("../whatsapp/service");
const STATE = "growth.sync";
const emptyState = { cursor: 0, lastOkAt: null, lastError: null, lastErrorAt: null, snapshotHash: null, snapshotAt: null };
async function loadSyncState() {
  const row = await import_prisma.prisma.setting.findUnique({ where: { key: STATE } });
  return { ...emptyState, ...row?.value ?? {} };
}
async function saveSyncState(s) {
  await import_prisma.prisma.setting.upsert({ where: { key: STATE }, create: { key: STATE, value: s }, update: { value: s } });
}
async function buildSnapshot(cfg) {
  const c = cfg ?? await (0, import_config.loadGrowthConfig)();
  const [k, slots] = await Promise.all([(0, import_knowledge.agentKnowledge)(), (0, import_availability.freeSlots)()]);
  return {
    clinic: k.clinic,
    currency: k.currency,
    services: k.services.map((s) => ({ id: s.id, name: s.name, description: s.description, audience: s.audience, valueProposition: s.valueProposition, approach: s.approach, offerings: s.offerings })),
    knowledge: k.knowledge,
    availability: slots.map((s) => ({ serviceId: s.serviceId, serviceName: s.serviceName, slots: s.slots.map((x) => x.at.toISOString()) })),
    config: {
      timezone: import_env.env.TZ,
      social: { enabled: c.agents.social.enabled, model: c.agents.social.model, dailyCapUsd: c.agents.social.dailyCapUsd, whatsapp: c.agents.social.whatsapp, messenger: c.agents.social.messenger, instagram: c.agents.social.instagram },
      voice: { enabled: c.agents.voice.enabled, model: c.agents.voice.model, dailyCapUsd: c.agents.voice.dailyCapUsd, costPerMinUsd: c.agents.voice.costPerMinUsd },
      disclosure: c.disclosure,
      handoffMessage: c.handoffMessage,
      unknownAnswerMessage: c.unknownAnswerMessage,
      emergencyMessage: c.emergencyMessage,
      emergencyKeywords: c.emergencyKeywords,
      stopKeywords: c.stopKeywords,
      retentionDays: c.privacy.cloudRetentionDays
    }
  };
}
const AGENT_NAME = { WHATSAPP: "\u0648\u0643\u064A\u0644 \u0627\u0644\u062A\u0648\u0627\u0635\u0644", MESSENGER: "\u0648\u0643\u064A\u0644 \u0627\u0644\u062A\u0648\u0627\u0635\u0644", INSTAGRAM: "\u0648\u0643\u064A\u0644 \u0627\u0644\u062A\u0648\u0627\u0635\u0644", PHONE: "\u0627\u0644\u0648\u0643\u064A\u0644 \u0627\u0644\u0635\u0648\u062A\u064A" };
const actorOf = (ch) => AGENT_NAME[ch] ?? "\u0627\u0644\u0648\u0643\u064A\u0644";
const LOCKED = ["APPOINTMENT_CONFIRMED", "VISITED"];
async function conversationFor(tx, c, cfg) {
  const channel = c.channel;
  const existing = await tx.growthConversation.findUnique({ where: { engineId: c.id } });
  let leadId = existing?.leadId ?? null;
  if (leadId) leadId = (await (0, import_leads.resolveLead)(tx, leadId))?.id ?? null;
  if (!leadId) {
    const { lead } = await (0, import_leads.recordContact)(tx, { channel, externalId: c.externalId, displayName: c.displayName, phone: c.phone, actor: actorOf(channel) });
    leadId = lead.id;
    if (lead.status === "NEW" && cfg.followUp.enabled && !lead.doNotContact && !lead.nextFollowUpAt) {
      await tx.growthLead.update({ where: { id: lead.id }, data: { nextFollowUpAt: new Date(Date.now() + cfg.followUp.delaysHours[0] * 36e5) } });
    }
  }
  const data = {
    leadId,
    displayName: c.displayName ?? existing?.displayName ?? null,
    ...c.mode && { mode: c.mode },
    ...c.lastInboundAt && { lastInboundAt: new Date(c.lastInboundAt) }
  };
  const conv = existing ? await tx.growthConversation.update({ where: { id: existing.id }, data }) : await tx.growthConversation.upsert({ where: { channel_externalId: { channel, externalId: c.externalId } }, create: { engineId: c.id, channel, externalId: c.externalId, ...data }, update: { engineId: c.id, ...data } });
  return conv;
}
async function leadOf(tx, c, cfg) {
  const conv = await conversationFor(tx, c, cfg);
  return { conv, lead: await (0, import_leads.resolveLead)(tx, conv.leadId) };
}
const activity = (tx, leadId, type, channel, body, meta) => tx.growthLeadActivity.create({ data: { leadId, type, channel: channel === "TEST" ? null : channel, body: body ?? null, meta, actor: actorOf(channel) } });
async function applyEvent(e, cfg) {
  await import_prisma.prisma.$transaction(async (tx) => {
    const seen = await tx.growthEventLog.findUnique({ where: { id: e.id } });
    if (seen) return;
    await tx.growthEventLog.create({ data: { id: e.id, type: e.type } });
    const c = e.conversation;
    if (c?.channel === "TEST") return;
    switch (e.type) {
      case "message": {
        const { conv, lead } = await leadOf(tx, c, cfg);
        const m = e.message;
        const at = new Date(m.at);
        const exists = await tx.growthMessage.findUnique({ where: { engineId: m.id } });
        if (exists) break;
        await tx.growthMessage.create({ data: { conversationId: conv.id, engineId: m.id, direction: m.direction, author: m.author, type: m.type, body: m.body, meta: m.meta ?? void 0, status: m.status, at } });
        const preview = (m.body ?? `[${m.type}]`).slice(0, 140);
        await tx.growthConversation.update({
          where: { id: conv.id },
          data: { lastMessageAt: at, preview, ...m.direction === "IN" ? { unread: { increment: 1 }, lastInboundAt: at } : {}, ...m.author === "STAFF" && { needsAttention: false, urgent: false } }
        });
        if (m.direction === "IN") {
          const followUp = cfg.followUp.enabled && !lead.doNotContact && ["NEW", "INTERESTED", "FOLLOW_UP", "APPOINTMENT_REQUESTED"].includes(lead.status);
          await tx.growthLead.update({
            where: { id: lead.id },
            data: { lastContactAt: at, followUpAttempts: 0, nextFollowUpAt: followUp ? new Date(at.getTime() + cfg.followUp.delaysHours[0] * 36e5) : lead.nextFollowUpAt }
          });
        }
        break;
      }
      case "lead_info": {
        const { lead } = await leadOf(tx, c, cfg);
        const phone = (0, import_leads.cleanPhone)(e.phone);
        const svc = e.serviceId ? await tx.growthService.findUnique({ where: { id: e.serviceId }, select: { id: true } }) : null;
        let phoneNote = null;
        let setPhone = null;
        if (phone && !lead.phone) {
          const other = await tx.growthLead.findFirst({ where: { phone, mergedIntoId: null, id: { not: lead.id } } });
          if (other) phoneNote = `\u0627\u0644\u0631\u0642\u0645 ${phone} \u0645\u0633\u062C\u0651\u0644 \u0644\u0639\u0645\u064A\u0644 \u0622\u062E\u0631 \u2014 \u0631\u0627\u062C\u0639 \xAB\u062F\u0645\u062C \u0633\u062C\u0644 \u0645\u0643\u0631\u0631\xBB`;
          else setPhone = phone;
        }
        await tx.growthLead.update({
          where: { id: lead.id },
          data: {
            // The name the person gives replaces the social-profile display name (which may be a nickname).
            ...(!lead.fullName || lead.fullName === c.displayName) && e.name && { fullName: String(e.name).slice(0, 120) },
            ...setPhone && { phone: setPhone },
            ...svc && { growthServiceId: svc.id },
            ...e.interest && { interest: Number(e.interest) },
            ...e.notes && { agentNotes: String(e.notes).slice(0, 2e3) },
            ...lead.status === "NEW" && e.interest && { status: "INTERESTED" }
          }
        });
        await activity(tx, lead.id, "agent_info", c.channel, [e.name && `\u0627\u0644\u0627\u0633\u0645: ${e.name}`, e.interest && `\u0627\u0644\u0627\u0647\u062A\u0645\u0627\u0645 ${e.interest}/5`, e.notes, phoneNote].filter(Boolean).join(" \u2014 "));
        break;
      }
      case "booking_request": {
        const { conv, lead } = await leadOf(tx, c, cfg);
        const phone = (0, import_leads.cleanPhone)(e.phone);
        const svc = e.serviceId ? await tx.growthService.findUnique({ where: { id: e.serviceId }, select: { id: true } }) : null;
        const when = /^\d{4}-\d{2}-\d{2}T/.test(String(e.preferredTime)) ? new Date(e.preferredTime) : null;
        const free = phone && !lead.phone ? !await tx.growthLead.findFirst({ where: { phone, mergedIntoId: null, id: { not: lead.id } } }) : false;
        await tx.growthLead.update({
          where: { id: lead.id },
          data: {
            // The name the person gives replaces the social-profile display name (which may be a nickname).
            ...(!lead.fullName || lead.fullName === c.displayName) && e.name && { fullName: String(e.name).slice(0, 120) },
            ...free && { phone },
            ...svc && { growthServiceId: svc.id },
            ...!LOCKED.includes(lead.status) && { status: "APPOINTMENT_REQUESTED" },
            requestedAt: when,
            requestNote: `${when ? "" : `${e.preferredTime} \u2014 `}${e.note ?? ""}`.trim().replace(/—\s*$/, "").slice(0, 300) || null
          }
        });
        await activity(tx, lead.id, "booking_request", c.channel, `\u0637\u0644\u0628 \u062D\u062C\u0632: ${e.serviceName ?? ""} \u2014 ${e.preferredTime}${e.note ? ` \u2014 ${e.note}` : ""}`, { preferredTime: e.preferredTime });
        await (0, import_notify.notifyPermission)("growth.leads.manage", { type: "SYSTEM", title: `\u0637\u0644\u0628 \u062D\u062C\u0632 \u062C\u062F\u064A\u062F: ${e.name ?? lead.fullName ?? "\u0639\u0645\u064A\u0644"}`, body: `${e.serviceName ?? ""} \u2014 ${e.preferredTime}`, link: `/growth/leads/${lead.id}`, dedupeKey: `growth-book:${e.id}` }, tx);
        if (conv.mode === "AGENT") await tx.growthConversation.update({ where: { id: conv.id }, data: { needsAttention: true, attentionReason: "\u0637\u0644\u0628 \u062D\u062C\u0632 \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u062A\u0623\u0643\u064A\u062F" } });
        break;
      }
      case "handoff": {
        const { conv, lead } = await leadOf(tx, c, cfg);
        await tx.growthConversation.update({ where: { id: conv.id }, data: { mode: "HUMAN", needsAttention: true, urgent: Boolean(e.urgent), attentionReason: String(e.reason ?? "").slice(0, 300) } });
        if (!LOCKED.includes(lead.status)) await tx.growthLead.update({ where: { id: lead.id }, data: (0, import_leads.statusSideEffects)(lead, "HUMAN_SUPPORT") });
        await activity(tx, lead.id, "handoff", c.channel, e.reason, { urgent: Boolean(e.urgent) });
        await (0, import_notify.notifyPermission)("growth.leads.manage", {
          type: "SYSTEM",
          title: e.urgent ? `\u26A0\uFE0F \u062D\u0627\u0644\u0629 \u0642\u062F \u062A\u0643\u0648\u0646 \u0637\u0627\u0631\u0626\u0629 \u2014 ${lead.fullName ?? c.displayName ?? "\u0639\u0645\u064A\u0644"}` : `\u0645\u062D\u0627\u062F\u062B\u0629 \u062A\u062D\u062A\u0627\u062C \u0645\u0648\u0638\u0641 \u2014 ${lead.fullName ?? c.displayName ?? "\u0639\u0645\u064A\u0644"}`,
          body: String(e.reason ?? "").slice(0, 200),
          link: `/growth/inbox/${conv.id}`,
          dedupeKey: `growth-handoff:${e.id}`
        }, tx);
        break;
      }
      case "question": {
        const { lead } = await leadOf(tx, c, cfg);
        await (0, import_questions.askQuestion)(tx, { question: String(e.question).slice(0, 1e3), channel: c.channel, leadId: lead.id, context: null, growthServiceId: lead.growthServiceId });
        await activity(tx, lead.id, "question", c.channel, e.question);
        break;
      }
      case "dnc": {
        if (c.channel === "WHATSAPP") await (0, import_service.revokeMarketingByPhone)(tx, c.externalId);
        const { lead } = await leadOf(tx, c, cfg);
        await tx.growthLead.update({ where: { id: lead.id }, data: { doNotContact: true, doNotContactAt: /* @__PURE__ */ new Date(), nextFollowUpAt: null, marketingConsent: false } });
        await activity(tx, lead.id, "do_not_contact", c.channel, "\u0637\u0644\u0628 \u0627\u0644\u0639\u0645\u064A\u0644 \u0639\u062F\u0645 \u0627\u0644\u062A\u0648\u0627\u0635\u0644 \u0645\u0639\u0647");
        break;
      }
      case "consent": {
        const { lead } = await leadOf(tx, c, cfg);
        await tx.growthLead.update({ where: { id: lead.id }, data: { marketingConsent: Boolean(e.agreed), consentAt: /* @__PURE__ */ new Date() } });
        await activity(tx, lead.id, "consent", c.channel, e.agreed ? "\u0648\u0627\u0641\u0642 \u0639\u0644\u0649 \u0627\u0633\u062A\u0642\u0628\u0627\u0644 \u0627\u0644\u0639\u0631\u0648\u0636 \u0648\u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629" : "\u0631\u0641\u0636 \u0627\u0633\u062A\u0642\u0628\u0627\u0644 \u0627\u0644\u0639\u0631\u0648\u0636");
        break;
      }
      case "status": {
        const m = await tx.growthMessage.findUnique({ where: { engineId: e.messageId } });
        if (m) await tx.growthMessage.update({ where: { id: m.id }, data: { status: e.status, ...e.error && { meta: { ...m.meta ?? {}, error: e.error } } } });
        break;
      }
      case "notify_status": {
        await (0, import_service.applyNotifyStatus)(tx, e);
        break;
      }
      case "usage": {
        const day = (0, import_dates.dateOnly)(/* @__PURE__ */ new Date(`${e.day}T12:00:00`));
        await tx.growthUsage.upsert({
          where: { day_agent: { day, agent: e.agent } },
          create: { day, agent: e.agent, costUsd: e.costUsd ?? 0, inputTokens: e.input ?? 0, outputTokens: e.output ?? 0, cacheRead: e.cacheRead ?? 0, calls: 1 },
          update: { costUsd: { increment: e.costUsd ?? 0 }, inputTokens: { increment: e.input ?? 0 }, outputTokens: { increment: e.output ?? 0 }, cacheRead: { increment: e.cacheRead ?? 0 }, calls: { increment: 1 } }
        });
        break;
      }
      case "call": {
        const phone = (0, import_leads.cleanPhone)(c.externalId);
        const { lead } = await leadOf(tx, { ...c, phone: phone ?? c.phone }, cfg);
        const exists = await tx.growthCall.findUnique({ where: { engineId: e.callId } });
        if (exists) break;
        await tx.growthCall.create({
          data: { engineId: e.callId, leadId: lead.id, caller: c.externalId, startedAt: new Date(e.startedAt), durationSec: Number(e.durationSec) || 0, summary: e.summary, successful: e.successful, transcript: e.transcript ?? [], costUsd: e.estimatedCostUsd ?? 0 }
        });
        await tx.growthLead.update({ where: { id: lead.id }, data: { lastContactAt: new Date(e.startedAt) } });
        await activity(tx, lead.id, "call", "PHONE", e.summary ?? "\u0645\u0643\u0627\u0644\u0645\u0629 \u0645\u0639 \u0627\u0644\u0648\u0643\u064A\u0644 \u0627\u0644\u0635\u0648\u062A\u064A", { callId: e.callId, durationSec: e.durationSec });
        break;
      }
      case "alert": {
        const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
        await (0, import_notify.notifyPermission)("growth.agents.manage", { type: "SYSTEM", title: e.kind === "cap" ? "\u0648\u0643\u064A\u0644 \u0627\u0644\u062A\u0648\u0627\u0635\u0644 \u0648\u0635\u0644 \u0633\u0642\u0641 \u0627\u0644\u0625\u0646\u0641\u0627\u0642 \u0627\u0644\u064A\u0648\u0645\u064A" : "\u062A\u0646\u0628\u064A\u0647 \u0645\u0646 \u0648\u0643\u064A\u0644 \u0627\u0644\u062A\u0648\u0627\u0635\u0644", body: String(e.message ?? "").slice(0, 300), link: "/growth/agents", dedupeKey: `growth-alert:${e.kind}:${day}` }, tx);
        break;
      }
      default:
        break;
    }
  }, { timeout: 2e4 });
}
let running = false;
async function runGrowthSync(opts = {}) {
  if (running) {
    if (!opts.forcePush) return { skipped: true };
    for (let i = 0; i < 150 && running; i++) await new Promise((r) => setTimeout(r, 200));
    if (running) return { skipped: true };
  }
  running = true;
  const state = await loadSyncState();
  try {
    const conn = await (0, import_connections.loadConnections)();
    if (!(0, import_engine.engineReady)(conn)) return { skipped: true };
    const cfg = await (0, import_config.loadGrowthConfig)();
    const pushed = await (0, import_engine.pushSecrets)(conn, opts.forcePush);
    if (pushed) {
      conn.pushedHash = pushed;
      await (0, import_connections.saveConnections)(import_prisma.prisma, conn, null);
    }
    const snap = await buildSnapshot(cfg);
    const h = (0, import_engine.snapshotHash)(snap);
    const stale = !state.snapshotAt || Date.now() - new Date(state.snapshotAt).getTime() > 10 * 6e4;
    if (opts.forcePush || h !== state.snapshotHash || stale) {
      await (0, import_engine.engineCall)(conn, "PUT", "/sync/snapshot", { ...snap, pushedAt: (/* @__PURE__ */ new Date()).toISOString() });
      state.snapshotHash = h;
      state.snapshotAt = (/* @__PURE__ */ new Date()).toISOString();
    }
    let applied = 0;
    for (let round = 0; round < 20; round++) {
      const r = await (0, import_engine.engineCall)(conn, "GET", `/sync/pull?after=${state.cursor}&limit=200`);
      for (const ev of r.events) {
        await applyEvent(ev, cfg);
        state.cursor = ev.seq;
        applied++;
      }
      await saveSyncState(state);
      if (!r.more) break;
    }
    state.lastOkAt = (/* @__PURE__ */ new Date()).toISOString();
    state.lastError = null;
    await saveSyncState(state);
    return { applied };
  } catch (e) {
    state.lastError = e.message;
    state.lastErrorAt = (/* @__PURE__ */ new Date()).toISOString();
    await saveSyncState(state);
    if (state.lastOkAt && Date.now() - new Date(state.lastOkAt).getTime() > 10 * 6e4) {
      await (0, import_notify.notifyPermission)("growth.agents.manage", { type: "SYSTEM", title: "\u0627\u0646\u0642\u0637\u0639 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u0645\u062D\u0631\u0651\u0643 \u0627\u0644\u0648\u0643\u0644\u0627\u0621", body: state.lastError.slice(0, 200), link: "/growth/connections", dedupeKey: `growth-sync-down:${(/* @__PURE__ */ new Date()).toISOString().slice(0, 13)}` });
    }
    if (e instanceof import_engine.EngineError) return { error: e.message };
    throw e;
  } finally {
    running = false;
  }
}
async function pruneEventLog() {
  await import_prisma.prisma.growthEventLog.deleteMany({ where: { processedAt: { lt: (0, import_dates.addDays)(/* @__PURE__ */ new Date(), -60) } } });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  applyEvent,
  buildSnapshot,
  loadSyncState,
  pruneEventLog,
  runGrowthSync
});
