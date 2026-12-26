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
var metrics_exports = {};
__export(metrics_exports, {
  CHANNELS: () => CHANNELS,
  computeMetrics: () => computeMetrics
});
module.exports = __toCommonJS(metrics_exports);
var import_prisma = require("../../lib/prisma");
var import_money = require("../../lib/money");
const pct = (a, b) => b ? Math.round(a / b * 1e3) / 10 : 0;
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const CHANNELS = ["PHONE", "WHATSAPP", "MESSENGER", "INSTAGRAM", "WALK_IN", "REFERRAL", "OTHER"];
async function computeMetrics(from, to) {
  const cohortWhere = { mergedIntoId: null, firstContactAt: { gte: from, lte: to } };
  const [cohort, confirmedIn, visitedIn, services, convs, msgs, handoffs, questions, openQuestions, calls, usage, spend, followUps, lost] = await Promise.all([
    import_prisma.prisma.growthLead.findMany({ where: cohortWhere, select: { id: true, source: true, status: true, growthServiceId: true, requestedAt: true, confirmedAt: true, visitedAt: true, interest: true, patientId: true, firstContactAt: true, conversations: { select: { id: true } }, calls: { select: { id: true } } } }),
    import_prisma.prisma.growthLead.count({ where: { mergedIntoId: null, confirmedAt: { gte: from, lte: to } } }),
    import_prisma.prisma.growthLead.count({ where: { mergedIntoId: null, visitedAt: { gte: from, lte: to } } }),
    import_prisma.prisma.growthService.findMany({ select: { id: true, name: true } }),
    import_prisma.prisma.growthConversation.findMany({ where: { createdAt: { gte: from, lte: to } }, select: { id: true, channel: true } }),
    import_prisma.prisma.growthMessage.groupBy({ by: ["direction", "author"], where: { at: { gte: from, lte: to } }, _count: true }),
    import_prisma.prisma.growthLeadActivity.count({ where: { type: "handoff", createdAt: { gte: from, lte: to } } }),
    import_prisma.prisma.growthQuestion.count({ where: { createdAt: { gte: from, lte: to } } }),
    import_prisma.prisma.growthQuestion.findMany({ where: { status: "OPEN" }, orderBy: { askedCount: "desc" }, take: 10, select: { question: true, askedCount: true } }),
    import_prisma.prisma.growthCall.findMany({ where: { startedAt: { gte: from, lte: to } }, select: { durationSec: true, successful: true } }),
    import_prisma.prisma.growthUsage.groupBy({ by: ["agent"], where: { day: { gte: new Date(from.toISOString().slice(0, 10)), lte: new Date(to.toISOString().slice(0, 10)) } }, _sum: { costUsd: true, calls: true } }),
    import_prisma.prisma.growthAdSpend.groupBy({ by: ["channel"], where: { date: { gte: new Date(from.toISOString().slice(0, 10)), lte: new Date(to.toISOString().slice(0, 10)) } }, _sum: { amount: true } }),
    import_prisma.prisma.growthLeadActivity.findMany({ where: { type: "follow_up", createdAt: { gte: from, lte: to } }, select: { leadId: true, createdAt: true } }),
    import_prisma.prisma.growthLead.groupBy({ by: ["lostReason"], where: { ...cohortWhere, status: "NOT_INTERESTED" }, _count: true })
  ]);
  const firstResponse = [];
  for (const c of convs.slice(0, 500)) {
    const ms = await import_prisma.prisma.growthMessage.findMany({ where: { conversationId: c.id }, orderBy: { at: "asc" }, take: 20, select: { direction: true, at: true } });
    const i = ms.findIndex((m) => m.direction === "IN");
    const o = i >= 0 ? ms.slice(i).find((m) => m.direction === "OUT") : void 0;
    if (o) firstResponse.push((o.at.getTime() - ms[i].at.getTime()) / 1e3);
  }
  const linked = await import_prisma.prisma.growthLead.findMany({ where: { mergedIntoId: null, patientId: { not: null } }, select: { patientId: true, firstContactAt: true, source: true } });
  let revenue = 0;
  const revenueByChannel = {};
  for (const l of linked) {
    const s = await import_prisma.prisma.invoice.aggregate({ where: { patientId: l.patientId, status: { in: ["ISSUED", "PARTIALLY_PAID", "PAID", "OVERDUE"] }, createdAt: { gte: from > l.firstContactAt ? from : l.firstContactAt, lte: to } }, _sum: { total: true } });
    const v = (0, import_money.num)(s._sum.total);
    revenue += v;
    revenueByChannel[l.source] = (revenueByChannel[l.source] ?? 0) + v;
  }
  const svcName = Object.fromEntries(services.map((s) => [s.id, s.name]));
  const spendBy = Object.fromEntries(spend.map((s) => [s.channel ?? "ALL", (0, import_money.num)(s._sum.amount)]));
  const totalSpend = Object.values(spendBy).reduce((a, b) => a + b, 0);
  const count = (f) => cohort.filter(f).length;
  const byChannel = CHANNELS.map((ch) => {
    const leads = count((l) => l.source === ch);
    const requested = count((l) => l.source === ch && (Boolean(l.requestedAt) || l.status === "APPOINTMENT_REQUESTED" || Boolean(l.confirmedAt)));
    const confirmed = count((l) => l.source === ch && Boolean(l.confirmedAt));
    const visited = count((l) => l.source === ch && Boolean(l.visitedAt));
    const sp = spendBy[ch] ?? 0;
    return {
      channel: ch,
      leads,
      requested,
      confirmed,
      visited,
      conversion: pct(visited, leads),
      revenue: round(revenueByChannel[ch] ?? 0, 3),
      adSpend: sp,
      costPerLead: sp && leads ? round(sp / leads, 3) : null,
      costPerBooking: sp && confirmed ? round(sp / confirmed, 3) : null,
      costPerVisit: sp && visited ? round(sp / visited, 3) : null
    };
  }).filter((c) => c.leads || c.adSpend || c.revenue);
  const byService = Object.entries(cohort.reduce((acc, l) => {
    const k = l.growthServiceId ?? "none";
    acc[k] ??= { leads: 0, confirmed: 0, visited: 0 };
    acc[k].leads++;
    if (l.confirmedAt) acc[k].confirmed++;
    if (l.visitedAt) acc[k].visited++;
    return acc;
  }, {})).map(([id, v]) => ({ service: id === "none" ? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F" : svcName[id] ?? "\u2014", ...v, conversion: pct(v.visited, v.leads) })).sort((a, b) => b.leads - a.leads);
  const msgCount = (dir, author) => msgs.filter((m) => m.direction === dir && (!author || m.author === author)).reduce((a, m) => a + m._count, 0);
  const aiCost = Object.fromEntries(usage.map((u) => [u.agent, round((0, import_money.num)(u._sum.costUsd), 4)]));
  const fuLeads = [...new Set(followUps.map((f) => f.leadId))];
  const fuConverted = fuLeads.length ? await import_prisma.prisma.growthLead.count({ where: { id: { in: fuLeads }, confirmedAt: { not: null } } }) : 0;
  return {
    period: { from: from.toISOString(), to: to.toISOString() },
    leads: {
      total: cohort.length,
      requested: count((l) => Boolean(l.requestedAt) || l.status === "APPOINTMENT_REQUESTED" || Boolean(l.confirmedAt)),
      confirmed: count((l) => Boolean(l.confirmedAt)),
      visited: count((l) => Boolean(l.visitedAt)),
      byStatus: Object.fromEntries(["NEW", "INTERESTED", "APPOINTMENT_REQUESTED", "APPOINTMENT_CONFIRMED", "VISITED", "NOT_INTERESTED", "FOLLOW_UP", "HUMAN_SUPPORT"].map((s) => [s, count((l) => l.status === s)])),
      highInterest: count((l) => (l.interest ?? 0) >= 4),
      byAgent: { social: count((l) => l.conversations.length > 0), voice: count((l) => l.calls.length > 0), staff: count((l) => !l.conversations.length && !l.calls.length) }
    },
    conversion: {
      leadToBooking: pct(count((l) => Boolean(l.confirmedAt)), cohort.length),
      bookingToVisit: pct(count((l) => Boolean(l.visitedAt)), count((l) => Boolean(l.confirmedAt))),
      leadToVisit: pct(count((l) => Boolean(l.visitedAt)), cohort.length)
    },
    activityInPeriod: { bookingsConfirmed: confirmedIn, visits: visitedIn },
    byChannel,
    byService,
    conversations: {
      started: convs.length,
      inbound: msgCount("IN"),
      agentReplies: msgCount("OUT", "AGENT"),
      staffReplies: msgCount("OUT", "STAFF"),
      systemMessages: msgCount("OUT", "SYSTEM"),
      handoffs,
      medianFirstResponseSec: median(firstResponse) === null ? null : round(median(firstResponse), 0)
    },
    calls: { count: calls.length, minutes: round(calls.reduce((a, c) => a + c.durationSec, 0) / 60, 1), successful: calls.filter((c) => c.successful === "success").length },
    questions: { newInPeriod: questions, topOpen: openQuestions },
    followUps: { sent: followUps.length, leads: fuLeads.length, laterBooked: fuConverted },
    lostReasons: lost.map((l) => ({ reason: l.lostReason ?? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F", count: l._count })).sort((a, b) => b.count - a.count),
    money: { revenue: round(revenue, 3), adSpend: round(totalSpend, 3), adSpendByChannel: spendBy, aiCostUsd: aiCost, aiCostTotalUsd: round(Object.values(aiCost).reduce((a, b) => a + b, 0), 4) }
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CHANNELS,
  computeMetrics
});
