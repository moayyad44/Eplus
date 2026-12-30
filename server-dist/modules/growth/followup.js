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
var followup_exports = {};
__export(followup_exports, {
  inQuietHours: () => inQuietHours,
  runFollowUps: () => runFollowUps,
  syncLeadsWithAppointments: () => syncLeadsWithAppointments
});
module.exports = __toCommonJS(followup_exports);
var import_prisma = require("../../lib/prisma");
var import_dates = require("../../lib/dates");
var import_notify = require("../../lib/notify");
var import_config = require("./config");
var import_connections = require("./connections");
var import_engine = require("./engine");
var import_messaging = require("./messaging");
var import_leads = require("./leads");
function inQuietHours(now, start, end) {
  const m = now.getHours() * 60 + now.getMinutes();
  const s = (0, import_dates.minutesOf)(start);
  const e = (0, import_dates.minutesOf)(end);
  return s <= e ? m >= s && m < e : m >= s || m < e;
}
const fill = (t, v) => t.replace(/\{name\}/g, v.name).replace(/\{service\}/g, v.service).replace(/\s+/g, " ").trim();
async function runFollowUps(now = /* @__PURE__ */ new Date()) {
  const cfg = await (0, import_config.loadGrowthConfig)();
  const f = cfg.followUp;
  if (!f.enabled || f.maxAttempts === 0) return { sent: 0, skipped: "off" };
  if (inQuietHours(now, f.quietStart, f.quietEnd)) return { sent: 0, skipped: "quiet" };
  if (!(0, import_engine.engineReady)(await (0, import_connections.loadConnections)())) return { sent: 0, skipped: "not_connected" };
  const due = await import_prisma.prisma.growthLead.findMany({
    where: {
      mergedIntoId: null,
      doNotContact: false,
      nextFollowUpAt: { lte: now },
      followUpAttempts: { lt: f.maxAttempts },
      status: { in: ["NEW", "INTERESTED", "FOLLOW_UP", "APPOINTMENT_REQUESTED"] },
      ...f.requireConsent && { marketingConsent: true },
      conversations: { some: { channel: { in: ["WHATSAPP", "MESSENGER", "INSTAGRAM"] }, mode: "AGENT" } }
    },
    include: {
      growthService: { select: { name: true } },
      conversations: { where: { channel: { in: ["WHATSAPP", "MESSENGER", "INSTAGRAM"] }, mode: "AGENT" }, orderBy: { lastInboundAt: { sort: "desc", nulls: "last" } }, take: 1 }
    },
    take: 30
  });
  let sent = 0;
  for (const lead of due) {
    const conv = lead.conversations[0];
    const attempt = lead.followUpAttempts;
    const vars = { name: lead.fullName?.split(" ")[0] ?? "", service: lead.growthService?.name ?? "" };
    const text = fill(f.messages[Math.min(attempt, f.messages.length - 1)], vars);
    const useTemplate = !(0, import_messaging.windowOpen)(conv, now);
    const nextAttempt = attempt + 1;
    const nextAt = nextAttempt < f.maxAttempts ? new Date(Math.max(now.getTime() + 36e5, lead.lastContactAt.getTime() + f.delaysHours[Math.min(nextAttempt, f.delaysHours.length - 1)] * 36e5)) : null;
    try {
      if (useTemplate && !(conv.channel === "WHATSAPP" && f.waTemplate.name)) throw new import_engine.EngineError("\u0627\u0646\u062A\u0647\u062A \u0646\u0627\u0641\u0630\u0629 \u0627\u0644\u0640 24 \u0633\u0627\u0639\u0629 \u0648\u0644\u0627 \u064A\u0648\u062C\u062F \u0642\u0627\u0644\u0628 \u0645\u0639\u062A\u0645\u062F", 409, "WINDOW_CLOSED");
      await (0, import_messaging.sendInConversation)(conv, useTemplate ? { template: { name: f.waTemplate.name, language: f.waTemplate.language, params: vars.name ? [vars.name] : [] }, author: "SYSTEM", ref: `followup:${lead.id}:${attempt}` } : { text, author: "SYSTEM", ref: `followup:${lead.id}:${attempt}` });
      await import_prisma.prisma.$transaction([
        import_prisma.prisma.growthLead.update({ where: { id: lead.id }, data: { followUpAttempts: nextAttempt, nextFollowUpAt: nextAt, ...lead.status === "NEW" || lead.status === "INTERESTED" ? { status: "FOLLOW_UP" } : {} } }),
        import_prisma.prisma.growthLeadActivity.create({ data: { leadId: lead.id, type: "follow_up", channel: conv.channel, body: useTemplate ? `\u0642\u0627\u0644\u0628 \u0648\u0627\u062A\u0633\u0627\u0628: ${f.waTemplate.name}` : text, actor: "\u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u062A\u0644\u0642\u0627\u0626\u064A\u0629", meta: { attempt: nextAttempt } } })
      ]);
      sent++;
    } catch (e) {
      await import_prisma.prisma.$transaction([
        import_prisma.prisma.growthLead.update({ where: { id: lead.id }, data: { ...(0, import_leads.statusSideEffects)(lead, "FOLLOW_UP"), nextFollowUpAt: null } }),
        import_prisma.prisma.growthLeadActivity.create({ data: { leadId: lead.id, type: "follow_up_manual", channel: conv.channel, body: `\u0645\u062A\u0627\u0628\u0639\u0629 \u064A\u062F\u0648\u064A\u0629 \u0645\u0637\u0644\u0648\u0628\u0629: ${e.message}`, actor: "\u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629 \u0627\u0644\u062A\u0644\u0642\u0627\u0626\u064A\u0629" } })
      ]);
      await (0, import_notify.notifyPermission)("growth.leads.manage", { type: "SYSTEM", title: `\u0645\u062A\u0627\u0628\u0639\u0629 \u064A\u062F\u0648\u064A\u0629: ${lead.fullName ?? "\u0639\u0645\u064A\u0644"}`, body: e.message.slice(0, 200), link: `/growth/leads/${lead.id}`, dedupeKey: `growth-fu-manual:${lead.id}:${attempt}` });
    }
  }
  return { sent };
}
async function syncLeadsWithAppointments() {
  const leads = await import_prisma.prisma.growthLead.findMany({
    where: { mergedIntoId: null, appointmentId: { not: null }, status: "APPOINTMENT_CONFIRMED" },
    include: { appointment: { select: { status: true, startAt: true, visit: { select: { id: true, createdAt: true } } } } },
    take: 500
  });
  const cfg = await (0, import_config.loadGrowthConfig)();
  let changed = 0;
  for (const l of leads) {
    const a = l.appointment;
    if (!a) continue;
    if (a.visit || a.status === "ARRIVED" || a.status === "COMPLETED") {
      await import_prisma.prisma.$transaction([
        import_prisma.prisma.growthLead.update({ where: { id: l.id }, data: { ...(0, import_leads.statusSideEffects)(l, "VISITED"), visitedAt: a.visit?.createdAt ?? /* @__PURE__ */ new Date() } }),
        import_prisma.prisma.growthLeadActivity.create({ data: { leadId: l.id, type: "status", body: "\u062D\u0636\u0631 \u0644\u0644\u0639\u064A\u0627\u062F\u0629 (\u0645\u0646 \u0627\u0644\u0645\u0648\u0639\u062F)", actor: "\u0627\u0644\u0646\u0638\u0627\u0645", meta: { to: "VISITED" } } })
      ]);
      changed++;
    } else if (a.status === "NO_SHOW" || a.status === "CANCELLED") {
      await import_prisma.prisma.$transaction([
        import_prisma.prisma.growthLead.update({
          where: { id: l.id },
          data: { status: "FOLLOW_UP", appointmentId: null, nextFollowUpAt: cfg.followUp.enabled && !l.doNotContact ? new Date(Date.now() + cfg.followUp.delaysHours[0] * 36e5) : null, followUpAttempts: 0 }
        }),
        import_prisma.prisma.growthLeadActivity.create({ data: { leadId: l.id, type: "status", body: a.status === "NO_SHOW" ? "\u0644\u0645 \u064A\u062D\u0636\u0631 \u0644\u0644\u0645\u0648\u0639\u062F \u2014 \u064A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629" : "\u0623\u064F\u0644\u063A\u064A \u0627\u0644\u0645\u0648\u0639\u062F \u2014 \u064A\u062D\u062A\u0627\u062C \u0645\u062A\u0627\u0628\u0639\u0629", actor: "\u0627\u0644\u0646\u0638\u0627\u0645", meta: { to: "FOLLOW_UP" } } })
      ]);
      changed++;
    }
  }
  return changed;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  inQuietHours,
  runFollowUps,
  syncLeadsWithAppointments
});
