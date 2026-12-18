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
var routes_exports = {};
__export(routes_exports, {
  shiftsRouter: () => shiftsRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_context = require("../../auth/context");
var import_dates = require("../../lib/dates");
var import_settings = require("../../lib/settings");
var import_penalty = require("../ecoin/penalty");
var import_core = require("./core");
var import_actions = require("./actions");
const shiftsRouter = (0, import_express.Router)();
const ymdStr = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
const names = async (ids) => {
  const list = [...new Set(ids.filter(Boolean))];
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true, staffType: true } });
  return Object.fromEntries(users.map((u) => [u.id, u]));
};
shiftsRouter.get(
  "/board",
  (0, import_auth.requirePerm)("shifts.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ from: ymdStr, to: ymdStr, staffType: import_zod.z.enum(["DOCTOR", "NURSE", "RECEPTIONIST", "LAB_TECHNICIAN", "ACCOUNTANT", "ADMIN", "OTHER"]).optional() }), req.query);
    const from = (0, import_dates.dateOnly)(q.from), to = (0, import_dates.dateOnly)(q.to);
    if (to < from || (to.getTime() - from.getTime()) / 864e5 > 42) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0641\u062A\u0631\u0629 \u062D\u062A\u0649 6 \u0623\u0633\u0627\u0628\u064A\u0639");
    const now = /* @__PURE__ */ new Date();
    const [cfg, ex, viewer] = await Promise.all([(0, import_settings.getSetting)("ecoin"), (0, import_settings.getSetting)("shiftExchange"), (0, import_core.viewerOf)(import_prisma.prisma, req.ctx)]);
    const showPrices = cfg.enabled && (viewer.isDoctor && viewer.canEcoin || (0, import_context.can)(req.ctx, "ecoin.view_all"));
    const [slots, templates, rules, coverages, handovers, mine] = await Promise.all([
      import_prisma.prisma.shiftAssignment.findMany({ where: { date: { gte: from, lte: to }, ...q.staffType && { staffType: q.staffType } }, include: { ...import_core.slotInclude, user: { select: { id: true, fullName: true, staffType: true } } }, orderBy: [{ date: "asc" }, { startTime: "asc" }] }),
      import_prisma.prisma.shift.findMany({ where: { isActive: true }, orderBy: { startTime: "asc" } }),
      import_prisma.prisma.shiftPriceRule.findMany({ where: { isActive: true } }),
      import_prisma.prisma.shiftCoverage.findMany({ where: { status: { in: ["PENDING", "ACCEPTED"] }, assignment: { date: { gte: from, lte: to } } } }),
      import_prisma.prisma.shiftHandover.findMany({ where: { plannedStart: { gte: (0, import_dates.addDays)(from, -1), lte: (0, import_dates.addDays)(to, 2) } } }),
      import_prisma.prisma.shiftAssignment.findMany({ where: { userId: req.ctx.userId, date: { gte: (0, import_dates.addDays)(from, -1), lte: to } } })
    ]);
    const myEnds = new Set(mine.map((m) => (0, import_core.windowOf)(m).end.getTime()));
    const discounted = /* @__PURE__ */ new Map();
    let penalty = null;
    if (showPrices && cfg.penaltyEnabled) {
      const holders = [...new Set(slots.map((a) => a.userId).filter((x) => !!x)), ...viewer.isDoctor ? [req.ctx.userId] : []];
      for (const p of await import_prisma.prisma.eCoinPenalty.findMany({ where: { status: "ACTIVE", userId: { in: holders } } })) {
        const cov = await (0, import_penalty.penaltyCoverage)(import_prisma.prisma, p, now);
        for (const sid of cov.slotIds) discounted.set(sid, p.discount);
        if (p.userId === req.ctx.userId) penalty = { discount: p.discount, usesLeft: cov.usesLeft };
      }
    }
    const who = await names([...coverages.map((c) => c.requesterId), ...handovers.flatMap((h) => [h.nextUserId, h.prevUserId])]);
    const out = slots.map((a) => {
      const st = (0, import_core.slotState)(a, viewer, cfg, ex, now);
      const doctorSlot = a.staffType === "DOCTOR";
      const base = showPrices && doctorSlot ? (0, import_core.basePrice)(a, rules, cfg) : null;
      const discount = base ? Math.min(discounted.get(a.id) ?? 0, base.price) : 0;
      const w = (0, import_core.windowOf)(a);
      return {
        id: a.id,
        date: (0, import_dates.dateOnlyStr)(a.date),
        startTime: a.startTime,
        endTime: a.endTime,
        hours: Math.round((0, import_core.hoursOf)(a) * 100) / 100,
        start: w.start,
        end: w.end,
        shift: a.shift,
        staffType: a.staffType,
        holder: a.user,
        holding: a.holding,
        securedAt: a.securedAt,
        status: st.status,
        lockReason: st.lockReason,
        mine: st.mine,
        canBuy: st.canBuy,
        canSecure: st.canSecure,
        canRelease: st.canRelease,
        canSwapFrom: st.canSwapFrom,
        canSwapWith: st.canSwapWith,
        canCover: ex.coverEnabled && viewer.canCover && !!a.userId && !st.mine && w.end > now && myEnds.has(w.start.getTime()),
        price: base ? { base: base.price, source: base.source, discount, price: Math.max(0, base.price - discount) } : null,
        securePrice: showPrices && doctorSlot ? cfg.securePrice : null,
        coverages: coverages.filter((c) => c.assignmentId === a.id).map((c) => ({ id: c.id, minutes: c.minutes, status: c.status, startAt: c.startAt, endAt: c.endAt, by: who[c.requesterId]?.fullName ?? "" })),
        handovers: handovers.filter((h) => h.nextAssignmentId === a.id || h.prevAssignmentId === a.id).map((h) => ({
          id: h.id,
          lateMinutes: h.lateMinutes,
          extendedMinutes: h.extendedMinutes,
          reason: h.reason,
          role: h.nextAssignmentId === a.id ? "NEXT" : "PREV",
          prev: h.prevUserId ? who[h.prevUserId]?.fullName : null,
          next: h.nextUserId ? who[h.nextUserId]?.fullName : null
        }))
      };
    });
    const unassigned = [];
    for (let d = new Date(from); d <= to; d = (0, import_dates.addDays)(d, 1)) {
      const day = (0, import_dates.dateOnlyStr)(d);
      for (const t of templates) if (!slots.some((a) => a.shiftId === t.id && (0, import_dates.dateOnlyStr)(a.date) === day)) unassigned.push({ date: day, shift: { id: t.id, name: t.name, startTime: t.startTime, endTime: t.endTime, color: t.color } });
    }
    let balance = null;
    if (viewer.isDoctor && viewer.canEcoin && cfg.enabled) balance = (await import_prisma.prisma.eCoinWallet.findUnique({ where: { userId: req.ctx.userId } }))?.balance ?? 0;
    res.json({
      now,
      slots: out,
      unassigned,
      viewer: { ...viewer, showPrices, balance, penalty, canManage: (0, import_context.can)(req.ctx, "shifts.manage"), canHandover: (0, import_context.can)(req.ctx, "shifts.handover") },
      rules: { purchaseLeadMinutes: cfg.purchaseLeadMinutes, changeLeadMinutes: ex.changeLeadMinutes, minCoverMinutes: ex.minCoverMinutes, maxCoverMinutes: ex.maxCoverMinutes, ecoinEnabled: cfg.enabled }
    });
  })
);
shiftsRouter.get(
  "/:id",
  (0, import_auth.requirePerm)("shifts.view"),
  (0, import_http.ah)(async (req, res) => {
    const a = await import_prisma.prisma.shiftAssignment.findUnique({ where: { id: req.params.id }, include: { ...import_core.slotInclude, user: { select: { id: true, fullName: true } }, events: { orderBy: { createdAt: "asc" } } } });
    if (!a) throw (0, import_errors.notFound)("\u0627\u0644\u0634\u0641\u062A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    const [cfg, ex, viewer] = await Promise.all([(0, import_settings.getSetting)("ecoin"), (0, import_settings.getSetting)("shiftExchange"), (0, import_core.viewerOf)(import_prisma.prisma, req.ctx)]);
    const st = (0, import_core.slotState)(a, viewer, cfg, ex);
    const price = cfg.enabled && a.staffType === "DOCTOR" && (viewer.isDoctor && viewer.canEcoin || (0, import_context.can)(req.ctx, "ecoin.view_all")) ? await (0, import_core.purchasePrice)(import_prisma.prisma, a, cfg) : null;
    const who = await names([a.originalUserId, ...a.events.flatMap((e) => [e.fromUserId, e.toUserId, e.createdById])]);
    res.json({
      id: a.id,
      date: (0, import_dates.dateOnlyStr)(a.date),
      startTime: a.startTime,
      endTime: a.endTime,
      shift: a.shift,
      holder: a.user,
      holding: a.holding,
      staffType: a.staffType,
      originalHolder: a.originalUserId ? who[a.originalUserId]?.fullName ?? null : null,
      ...st,
      price: price && { base: price.base, discount: price.discount, price: price.price, source: price.source },
      events: a.events.map((e) => ({ ...e, from: e.fromUserId ? who[e.fromUserId]?.fullName : null, to: e.toUserId ? who[e.toUserId]?.fullName : null, by: e.createdById ? who[e.createdById]?.fullName : null }))
    });
  })
);
const requestId = import_zod.z.object({ requestId: import_zod.z.string().uuid().optional() });
async function coinOp(fn) {
  try {
    return await fn();
  } catch (e) {
    if ((0, import_actions.isUniqueViolation)(e)) return fn();
    throw e;
  }
}
shiftsRouter.post("/:id/buy", (0, import_auth.requirePerm)("ecoin.use"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(requestId, req.body);
  const r = await coinOp(() => import_prisma.prisma.$transaction((tx) => (0, import_actions.buyShift)(tx, req.ctx, req.params.id, b.requestId)));
  res.json({ ok: true, replayed: r.replayed, price: -r.txn.amount, balance: r.txn.balanceAfter, txnId: r.txn.id });
}));
shiftsRouter.post("/:id/secure", (0, import_auth.requirePerm)("ecoin.use"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(requestId, req.body);
  const r = await coinOp(() => import_prisma.prisma.$transaction((tx) => (0, import_actions.secureShift)(tx, req.ctx, req.params.id, b.requestId)));
  res.json({ ok: true, replayed: r.replayed, price: -r.txn.amount, balance: r.txn.balanceAfter, txnId: r.txn.id });
}));
shiftsRouter.post("/:id/release", (0, import_auth.requirePerm)("shifts.release"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ reason: (0, import_http.nullableStr)(300), confirm: import_zod.z.literal(true, { errorMap: () => ({ message: "\u064A\u062C\u0628 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u062A\u0646\u0627\u0632\u0644" }) }) }), req.body);
  await import_prisma.prisma.$transaction((tx) => (0, import_actions.releaseShift)(tx, req.ctx, req.params.id, b.reason ?? null));
  res.json({ ok: true });
}));
shiftsRouter.post("/:id/assign", (0, import_auth.requirePerm)("shifts.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ userId: import_zod.z.string().uuid(), reason: import_zod.z.string().trim().min(3, "\u0627\u0630\u0643\u0631 \u0627\u0644\u0633\u0628\u0628").max(300) }), req.body);
  await import_prisma.prisma.$transaction((tx) => (0, import_actions.adminAssign)(tx, req.ctx, req.params.id, b.userId, b.reason));
  res.json({ ok: true });
}));
shiftsRouter.post("/swaps", (0, import_auth.requirePerm)("shifts.swap"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ fromAssignmentId: import_zod.z.string().uuid(), toAssignmentId: import_zod.z.string().uuid(), note: (0, import_http.nullableStr)(300) }), req.body);
  res.status(201).json(await import_prisma.prisma.$transaction((tx) => (0, import_actions.requestSwap)(tx, req.ctx, b.fromAssignmentId, b.toAssignmentId, b.note ?? null)));
}));
shiftsRouter.post("/swaps/:id/respond", (0, import_auth.requireAnyPerm)("shifts.swap", "shifts.view"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ decision: import_zod.z.enum(["ACCEPT", "REJECT", "CANCEL"]) }), req.body);
  res.json(await import_prisma.prisma.$transaction((tx) => (0, import_actions.respondSwap)(tx, req.ctx, req.params.id, b.decision)));
}));
shiftsRouter.post("/coverages", (0, import_auth.requirePerm)("shifts.cover"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ assignmentId: import_zod.z.string().uuid(), minutes: import_zod.z.coerce.number().int().min(1).max(1440), note: (0, import_http.nullableStr)(300) }), req.body);
  res.status(201).json(await import_prisma.prisma.$transaction((tx) => (0, import_actions.requestCoverage)(tx, req.ctx, b.assignmentId, b.minutes, b.note ?? null)));
}));
shiftsRouter.post("/coverages/:id/respond", (0, import_auth.requireAnyPerm)("shifts.cover", "shifts.view"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ decision: import_zod.z.enum(["ACCEPT", "REJECT", "CANCEL"]) }), req.body);
  res.json(await import_prisma.prisma.$transaction((tx) => (0, import_actions.respondCoverage)(tx, req.ctx, req.params.id, b.decision)));
}));
shiftsRouter.get("/requests/list", (0, import_auth.requirePerm)("shifts.view"), (0, import_http.ah)(async (req, res) => {
  const all = req.query.all === "1" && (0, import_context.can)(req.ctx, "shifts.manage");
  const me = req.ctx.userId;
  const [swaps, covers] = await Promise.all([
    import_prisma.prisma.shiftSwap.findMany({ where: all ? {} : { OR: [{ requesterId: me }, { targetUserId: me }] }, orderBy: { createdAt: "desc" }, take: 100 }),
    import_prisma.prisma.shiftCoverage.findMany({ where: all ? {} : { OR: [{ requesterId: me }, { ownerId: me }] }, orderBy: { createdAt: "desc" }, take: 100, include: { assignment: { include: import_core.slotInclude } } })
  ]);
  const slots = await import_prisma.prisma.shiftAssignment.findMany({ where: { id: { in: swaps.flatMap((s) => [s.fromAssignmentId, s.toAssignmentId]) } }, include: import_core.slotInclude });
  const slot = (id) => {
    const a = slots.find((x) => x.id === id);
    return a && { id: a.id, date: (0, import_dates.dateOnlyStr)(a.date), startTime: a.startTime, endTime: a.endTime, shift: a.shift };
  };
  const who = await names([...swaps.flatMap((s) => [s.requesterId, s.targetUserId]), ...covers.flatMap((c) => [c.requesterId, c.ownerId])]);
  res.json({
    swaps: swaps.map((s) => ({ ...s, requester: who[s.requesterId]?.fullName, target: who[s.targetUserId]?.fullName, from: slot(s.fromAssignmentId), to: slot(s.toAssignmentId), incoming: s.targetUserId === me })),
    coverages: covers.map((c) => ({
      ...c,
      assignment: void 0,
      requester: who[c.requesterId]?.fullName,
      owner: who[c.ownerId]?.fullName,
      incoming: c.ownerId === me,
      slot: { id: c.assignment.id, date: (0, import_dates.dateOnlyStr)(c.assignment.date), startTime: c.assignment.startTime, endTime: c.assignment.endTime, shift: c.assignment.shift }
    }))
  });
}));
shiftsRouter.post("/handovers", (0, import_auth.requirePerm)("shifts.handover"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ nextAssignmentId: import_zod.z.string().uuid(), lateMinutes: import_zod.z.coerce.number().int().min(0).max(720), extendedMinutes: import_zod.z.coerce.number().int().min(0).max(720), reason: (0, import_http.nullableStr)(300) }), req.body);
  res.status(201).json(await import_prisma.prisma.$transaction((tx) => (0, import_actions.recordHandover)(tx, req.ctx, { ...b, reason: b.reason ?? null })));
}));
shiftsRouter.get("/handovers/list", (0, import_auth.requirePerm)("shifts.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({ from: ymdStr.optional(), to: ymdStr.optional(), userId: import_zod.z.string().uuid().optional() }), req.query);
  const seeAll = (0, import_context.can)(req.ctx, "shifts.manage") || (0, import_context.can)(req.ctx, "shifts.handover");
  const who = seeAll ? q.userId : req.ctx.userId;
  const { from, to } = (0, import_dates.rangeFromQuery)(q.from ?? (0, import_dates.dateOnlyStr)((0, import_dates.addDays)(/* @__PURE__ */ new Date(), -30)), q.to ?? (0, import_dates.dateOnlyStr)(/* @__PURE__ */ new Date()));
  const where = { createdAt: { gte: from, lte: to }, ...who && { OR: [{ nextUserId: who }, { prevUserId: who }] } };
  const [items, total, sums] = await Promise.all([
    import_prisma.prisma.shiftHandover.findMany({ where, orderBy: { createdAt: "desc" }, ...(0, import_http.paginate)(q) }),
    import_prisma.prisma.shiftHandover.count({ where }),
    import_prisma.prisma.shiftHandover.aggregate({ where, _sum: { lateMinutes: true, extendedMinutes: true } })
  ]);
  const u = await names(items.flatMap((h) => [h.nextUserId, h.prevUserId, h.recordedById]));
  res.json({ ...(0, import_http.paged)(items.map((h) => ({ ...h, next: h.nextUserId ? u[h.nextUserId]?.fullName : null, prev: h.prevUserId ? u[h.prevUserId]?.fullName : null, recordedBy: u[h.recordedById]?.fullName })), total, q), totals: sums._sum });
}));
shiftsRouter.get("/events/list", (0, import_auth.requirePerm)("shifts.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({ from: ymdStr.optional(), to: ymdStr.optional(), userId: import_zod.z.string().uuid().optional(), type: import_zod.z.string().optional() }), req.query);
  const seeAll = (0, import_context.can)(req.ctx, "shifts.manage") || (0, import_context.can)(req.ctx, "ecoin.view_all");
  const who = seeAll ? q.userId : req.ctx.userId;
  const { from, to } = (0, import_dates.rangeFromQuery)(q.from ?? (0, import_dates.dateOnlyStr)((0, import_dates.addDays)(/* @__PURE__ */ new Date(), -30)), q.to ?? (0, import_dates.dateOnlyStr)(/* @__PURE__ */ new Date()));
  const where = {
    createdAt: { gte: from, lte: to },
    ...q.type && { type: q.type },
    ...who && { OR: [{ fromUserId: who }, { toUserId: who }] }
    // A nurse never sees coin details of doctors' shifts beyond his own history.
  };
  const [items, total] = await Promise.all([
    import_prisma.prisma.shiftEvent.findMany({ where, orderBy: { createdAt: "desc" }, ...(0, import_http.paginate)(q), include: { assignment: { include: import_core.slotInclude } } }),
    import_prisma.prisma.shiftEvent.count({ where })
  ]);
  const u = await names(items.flatMap((e) => [e.fromUserId, e.toUserId, e.createdById]));
  res.json((0, import_http.paged)(items.map((e) => ({
    id: e.id,
    type: e.type,
    createdAt: e.createdAt,
    price: e.price,
    note: e.note,
    from: e.fromUserId ? u[e.fromUserId]?.fullName : null,
    to: e.toUserId ? u[e.toUserId]?.fullName : null,
    by: e.createdById ? u[e.createdById]?.fullName : null,
    slot: { id: e.assignment.id, date: (0, import_dates.dateOnlyStr)(e.assignment.date), startTime: e.assignment.startTime, endTime: e.assignment.endTime, shift: e.assignment.shift }
  })), total, q));
}));
shiftsRouter.get("/settings/exchange", (0, import_auth.requireAnyPerm)("shifts.manage", "shifts.view"), (0, import_http.ah)(async (_req, res) => res.json(await (0, import_settings.getSetting)("shiftExchange"))));
shiftsRouter.put("/settings/exchange", (0, import_auth.requirePerm)("shifts.manage"), (0, import_http.ah)(async (req, res) => {
  const current = await (0, import_settings.getSetting)("shiftExchange");
  const value = import_settings.settingSchemas.shiftExchange.parse({ ...current, ...req.body });
  if (value.minCoverMinutes > value.maxCoverMinutes) throw (0, import_errors.badRequest)("\u0627\u0644\u062D\u062F \u0627\u0644\u0623\u062F\u0646\u0649 \u0644\u0644\u062A\u063A\u0637\u064A\u0629 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0642\u0635\u0649");
  await import_prisma.prisma.$transaction(async (tx) => {
    await tx.setting.upsert({ where: { key: "shiftExchange" }, create: { key: "shiftExchange", value, updatedBy: req.ctx.userId }, update: { value, updatedBy: req.ctx.userId } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "settings.update", entityType: "setting", entityId: "shiftExchange", before: current, after: value });
  });
  res.json(value);
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  shiftsRouter
});
