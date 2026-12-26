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
  staffRouter: () => staffRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_notify = require("../../lib/notify");
var import_context = require("../../auth/context");
var import_attendance = require("./attendance");
var import_policy = require("./policy");
const staffRouter = (0, import_express.Router)();
const hhmm = import_zod.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "\u0627\u0644\u0648\u0642\u062A \u0628\u0635\u064A\u063A\u0629 HH:mm");
const ymdStr = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
const userMini = { select: { id: true, fullName: true, staffType: true } };
staffRouter.get(
  "/schedule",
  (0, import_auth.requirePerm)("shifts.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ from: ymdStr, to: ymdStr, userId: import_zod.z.string().uuid().optional(), staffType: import_zod.z.string().optional() }), req.query);
    const userFilter = { ...q.staffType && { staffType: q.staffType } };
    const range = { gte: (0, import_dates.dateOnly)(q.from), lte: (0, import_dates.dateOnly)(q.to) };
    const [assignments, leaves, attendance] = await Promise.all([
      import_prisma.prisma.shiftAssignment.findMany({
        where: { date: range, ...q.userId && { userId: q.userId }, user: userFilter },
        include: { user: userMini, shift: { select: { id: true, name: true, type: true, color: true } } },
        orderBy: [{ date: "asc" }, { startTime: "asc" }]
      }),
      import_prisma.prisma.leave.findMany({
        where: { status: "APPROVED", startDate: { lte: range.lte }, endDate: { gte: range.gte }, ...q.userId && { userId: q.userId }, user: userFilter },
        include: { user: userMini }
      }),
      import_prisma.prisma.attendance.findMany({ where: { date: range, ...q.userId && { userId: q.userId } }, select: { userId: true, date: true, status: true, shiftAssignmentId: true, recordedById: true } })
    ]);
    const roster = (await (0, import_policy.getPolicy)()).method === "ROSTER";
    res.json({ assignments, leaves, roster, attendance: roster ? attendance.filter((a) => a.status === "ABSENT" && a.recordedById) : attendance });
  })
);
staffRouter.post(
  "/schedule/bulk",
  (0, import_auth.requirePerm)("shifts.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({
        userIds: import_zod.z.array(import_zod.z.string().uuid()).min(1, "\u0627\u062E\u062A\u0631 \u0645\u0648\u0638\u0641\u0627\u064B \u0648\u0627\u062D\u062F\u0627\u064B \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644").max(200),
        shiftId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0634\u0641\u062A"),
        from: ymdStr,
        to: ymdStr,
        weekdays: import_zod.z.array(import_zod.z.number().int().min(0).max(6)).min(1, "\u0627\u062E\u062A\u0631 \u0623\u064A\u0627\u0645 \u0627\u0644\u0639\u0645\u0644"),
        startTime: hhmm.optional(),
        endTime: hhmm.optional(),
        notes: (0, import_http.nullableStr)(300)
      }),
      req.body
    );
    const from = (0, import_dates.dateOnly)(body.from), to = (0, import_dates.dateOnly)(body.to);
    if (to < from) throw (0, import_errors.badRequest)("\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0646\u0647\u0627\u064A\u0629 \u0642\u0628\u0644 \u0627\u0644\u0628\u062F\u0627\u064A\u0629");
    if ((to.getTime() - from.getTime()) / 864e5 > 180) throw (0, import_errors.badRequest)("\u0627\u0644\u062D\u062F \u0627\u0644\u0623\u0642\u0635\u0649 180 \u064A\u0648\u0645\u0627\u064B \u0641\u064A \u0627\u0644\u0645\u0631\u0629 \u0627\u0644\u0648\u0627\u062D\u062F\u0629");
    const shift = await import_prisma.prisma.shift.findFirst({ where: { id: body.shiftId, isActive: true } });
    if (!shift) throw (0, import_errors.badRequest)("\u0627\u0644\u0634\u0641\u062A \u063A\u064A\u0631 \u0645\u062A\u0627\u062D");
    const leaves = await import_prisma.prisma.leave.findMany({ where: { userId: { in: body.userIds }, status: "APPROVED", startDate: { lte: to }, endDate: { gte: from } } });
    const staffTypes = new Map((await import_prisma.prisma.user.findMany({ where: { id: { in: body.userIds } }, select: { id: true, staffType: true } })).map((u) => [u.id, u.staffType]));
    const data = [];
    let skippedLeave = 0;
    for (let d = new Date(from); d <= to; d = new Date(d.getTime() + 864e5)) {
      if (!body.weekdays.includes(d.getUTCDay())) continue;
      for (const userId of body.userIds) {
        if (leaves.some((l) => l.userId === userId && l.startDate <= d && l.endDate >= d)) {
          skippedLeave++;
          continue;
        }
        data.push({
          userId,
          shiftId: shift.id,
          date: new Date(d),
          startTime: body.startTime ?? shift.startTime,
          endTime: body.endTime ?? shift.endTime,
          notes: body.notes,
          createdById: req.ctx.userId,
          staffType: staffTypes.get(userId) ?? null,
          originalUserId: userId
        });
      }
    }
    const created = await import_prisma.prisma.$transaction(async (tx) => {
      const r = await tx.shiftAssignment.createMany({ data, skipDuplicates: true });
      await (0, import_audit.audit)(tx, req.ctx, { action: "schedule.bulk_create", entityType: "shift", entityId: shift.id, summary: `\u062C\u062F\u0648\u0644\u0629 ${r.count} \u062F\u0648\u0627\u0645 (${shift.name}) \u0645\u0646 ${body.from} \u0625\u0644\u0649 ${body.to}` });
      return r.count;
    });
    res.status(201).json({ created, skippedLeave, skippedExisting: data.length - created });
  })
);
staffRouter.put(
  "/schedule/:id",
  (0, import_auth.requirePerm)("shifts.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ startTime: hhmm, endTime: hhmm, notes: (0, import_http.nullableStr)(300).optional() }), req.body);
    if (body.startTime === body.endTime) throw (0, import_errors.badRequest)("\u0648\u0642\u062A \u0627\u0644\u0646\u0647\u0627\u064A\u0629 \u0646\u0641\u0633 \u0648\u0642\u062A \u0627\u0644\u0628\u062F\u0627\u064A\u0629");
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const a = await tx.shiftAssignment.findUnique({ where: { id: req.params.id }, include: { user: { select: { fullName: true } } } });
      if (!a) throw (0, import_errors.notFound)();
      await (0, import_policy.assertOpen)(tx, [a.date]);
      const updated = await tx.shiftAssignment.update({ where: { id: a.id }, data: { startTime: body.startTime, endTime: body.endTime, ...body.notes !== void 0 && { notes: body.notes } } });
      if (a.userId) await (0, import_policy.reevaluate)(tx, [a.userId], a.date, a.date, await (0, import_policy.getPolicy)(tx), await (0, import_policy.empPolicies)(tx, [a.userId]));
      await (0, import_audit.audit)(tx, req.ctx, { action: "schedule.update", entityType: "shift_assignment", entityId: a.id, summary: `${a.user?.fullName ?? "\u0634\u0627\u063A\u0631"} ${(0, import_dates.dateOnlyStr)(a.date)}: ${a.startTime}\u2013${a.endTime} \u2190 ${body.startTime}\u2013${body.endTime}`, before: a, after: updated });
      return updated;
    });
    res.json(row);
  })
);
staffRouter.delete(
  "/schedule/:id",
  (0, import_auth.requirePerm)("shifts.manage"),
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.$transaction(async (tx) => {
      const a = await tx.shiftAssignment.findUnique({ where: { id: req.params.id }, include: { attendance: true, _count: { select: { events: true, coverages: true } }, user: { select: { fullName: true } } } });
      if (!a) throw (0, import_errors.notFound)();
      const autoOnly = a.attendance.every((r) => !r.checkIn && !r.checkOut && ["NO_RECORD", "ABSENT", "LEAVE"].includes(r.status) && !r.recordedById && !r.editedById && !r.reviewedAt && !r.excused && !r.lateDecision && !r.lateExcuse && !r.overtimeDecision);
      const roster = (await (0, import_policy.getPolicy)(tx)).method === "ROSTER";
      const ownOnly = roster && a.attendance.every((r) => (!r.recordedById || r.recordedById === r.userId) && !r.editedById && !r.reviewedAt);
      if (!autoOnly && !ownOnly) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u062F\u0648\u0627\u0645 \u0639\u0644\u064A\u0647 \u062D\u0636\u0648\u0631 \u0645\u0633\u062C\u0644");
      if (a._count.events || a._count.coverages || await tx.eCoinTxn.count({ where: { assignmentId: a.id } })) {
        throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u062F\u0648\u0627\u0645 \u0639\u0644\u064A\u0647 \u0639\u0645\u0644\u064A\u0627\u062A (\u0634\u0631\u0627\u0621\u060C \u062A\u0623\u0645\u064A\u0646\u060C \u062A\u0628\u062F\u064A\u0644\u060C \u062A\u0646\u0627\u0632\u0644 \u0623\u0648 \u062A\u063A\u0637\u064A\u0629). \u0623\u0639\u062F \u062A\u0648\u0632\u064A\u0639\u0647 \u0628\u062F\u0644\u0627\u064B \u0645\u0646 \u062D\u0630\u0641\u0647");
      }
      if (a.attendance.length) {
        await (0, import_policy.assertOpen)(tx, a.attendance.map((r) => r.date));
        await tx.attendance.deleteMany({ where: { id: { in: a.attendance.map((r) => r.id) } } });
      }
      await tx.shiftAssignment.delete({ where: { id: a.id } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "schedule.delete", entityType: "shift_assignment", entityId: a.id, summary: `${a.user?.fullName ?? "\u0634\u0627\u063A\u0631"} ${(0, import_dates.dateOnlyStr)(a.date)}`, before: a });
    });
    res.json({ ok: true });
  })
);
staffRouter.get(
  "/leaves",
  (0, import_auth.requireAnyPerm)("shifts.view", "shifts.manage"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ status: import_zod.z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]).optional(), userId: import_zod.z.string().uuid().optional() }), req.query);
    const where = {
      ...q.status && { status: q.status },
      ...!(0, import_context.can)(req.ctx, "shifts.manage") ? { userId: req.ctx.userId } : q.userId ? { userId: q.userId } : {}
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.leave.findMany({ where, ...(0, import_http.paginate)(q), orderBy: { startDate: "desc" }, include: { user: userMini } }),
      import_prisma.prisma.leave.count({ where })
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
staffRouter.post(
  "/leaves",
  (0, import_auth.requireAnyPerm)("shifts.view", "shifts.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ userId: import_zod.z.string().uuid().optional(), type: import_zod.z.nativeEnum(import_client.LeaveType), startDate: ymdStr, endDate: ymdStr, reason: (0, import_http.nullableStr)(500) }), req.body);
    const manager = (0, import_context.can)(req.ctx, "shifts.manage");
    const userId = body.userId ?? req.ctx.userId;
    if (userId !== req.ctx.userId && !manager) throw (0, import_errors.forbidden)();
    if (body.endDate < body.startDate) throw (0, import_errors.badRequest)("\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0646\u0647\u0627\u064A\u0629 \u0642\u0628\u0644 \u0627\u0644\u0628\u062F\u0627\u064A\u0629");
    const approved = manager || !(await (0, import_policy.getPolicy)()).leaves.needsApproval;
    const leave = await import_prisma.prisma.$transaction(async (tx) => {
      const l = await tx.leave.create({
        data: {
          userId,
          type: body.type,
          startDate: (0, import_dates.dateOnly)(body.startDate),
          endDate: (0, import_dates.dateOnly)(body.endDate),
          reason: body.reason,
          createdById: req.ctx.userId,
          ...approved && { status: "APPROVED", decidedById: manager ? req.ctx.userId : null, decidedAt: /* @__PURE__ */ new Date() }
        },
        include: { user: userMini }
      });
      if (approved) await syncLeave(tx, l, true);
      await (0, import_audit.audit)(tx, req.ctx, { action: "leave.create", entityType: "leave", entityId: l.id, summary: `\u0625\u062C\u0627\u0632\u0629 ${l.user.fullName} ${body.startDate} \u2192 ${body.endDate}`, after: l });
      if (!approved) await (0, import_notify.notifyPermission)("shifts.manage", { type: "SYSTEM", title: `\u0637\u0644\u0628 \u0625\u062C\u0627\u0632\u0629 \u0645\u0646 ${l.user.fullName}`, body: `${body.startDate} \u2192 ${body.endDate}`, link: "/staff/leaves" }, tx);
      return l;
    });
    res.status(201).json(leave);
  })
);
staffRouter.post(
  "/leaves/:id/decision",
  (0, import_auth.requirePerm)("shifts.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { status } = (0, import_validate.parse)(import_zod.z.object({ status: import_zod.z.enum(["APPROVED", "REJECTED", "CANCELLED"]) }), req.body);
    const l = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.leave.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      const row = await tx.leave.update({ where: { id: before.id }, data: { status, decidedById: req.ctx.userId, decidedAt: /* @__PURE__ */ new Date() } });
      if (status === "APPROVED" && before.status !== "APPROVED") await syncLeave(tx, row, true);
      if (status !== "APPROVED" && before.status === "APPROVED") await syncLeave(tx, row, false);
      await (0, import_audit.audit)(tx, req.ctx, { action: "leave.decision", entityType: "leave", entityId: row.id, before: { status: before.status }, after: { status } });
      return row;
    });
    res.json(l);
  })
);
staffRouter.get(
  "/leaves/balances",
  (0, import_auth.requireAnyPerm)("shifts.view", "shifts.manage"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ year: import_zod.z.coerce.number().int().min(2e3).max(2100).optional() }), req.query);
    const year = q.year ?? (/* @__PURE__ */ new Date()).getFullYear();
    const from = (0, import_dates.dateOnly)(`${year}-01-01`), to = (0, import_dates.dateOnly)(`${year}-12-31`);
    const manager = (0, import_context.can)(req.ctx, "shifts.manage");
    const p = await (0, import_policy.getPolicy)();
    const users = await import_prisma.prisma.user.findMany({ where: { deletedAt: null, isActive: true, ...!manager && { id: req.ctx.userId } }, select: { id: true, fullName: true, staffType: true }, orderBy: { fullName: "asc" } });
    const leaves = await import_prisma.prisma.leave.findMany({ where: { status: "APPROVED", userId: { in: users.map((u) => u.id) }, startDate: { lte: to }, endDate: { gte: from } } });
    const days = (l) => Math.round(((l.endDate < to ? l.endDate : to).getTime() - (l.startDate > from ? l.startDate : from).getTime()) / 864e5) + 1;
    res.json({ year, annualDays: p.leaves.annualDays, sickDays: p.leaves.sickDays, rows: users.map((u) => {
      const used = (t) => leaves.filter((l) => l.userId === u.id && l.type === t).reduce((s, l) => s + days(l), 0);
      return { user: u, annualUsed: used("ANNUAL"), annualLeft: p.leaves.annualDays - used("ANNUAL"), sickUsed: used("SICK"), sickLeft: p.leaves.sickDays - used("SICK"), unpaidUsed: used("UNPAID"), otherUsed: used("EMERGENCY") + used("OTHER") };
    }) });
  })
);
async function syncLeave(tx, l, approved) {
  await (0, import_policy.assertOpen)(tx, [l.startDate, l.endDate]);
  const range = { gte: l.startDate, lte: l.endDate };
  if (approved) await tx.attendance.updateMany({ where: { userId: l.userId, date: range, checkIn: null, status: { in: ["ABSENT", "NO_RECORD"] } }, data: { status: "LEAVE", excused: false } });
  else await tx.attendance.updateMany({ where: { userId: l.userId, date: range, checkIn: null, status: "LEAVE" }, data: { status: "NO_RECORD" } });
}
const reasonStr = import_zod.z.string().trim().min(3, "\u0627\u0643\u062A\u0628 \u0627\u0644\u0633\u0628\u0628 (3 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644)").max(300);
const recordInclude = { user: userMini, shiftAssignment: { select: { id: true, date: true, startTime: true, endTime: true, shift: { select: { name: true } } } } };
const DAY = "day";
async function resolveSlot(tx, userId, date, assignmentId, at) {
  if (assignmentId === null) return { slot: DAY, assignment: null };
  if (assignmentId) {
    const a = await tx.shiftAssignment.findUnique({ where: { id: assignmentId } });
    const known = a && (a.userId === userId || await tx.attendance.findUnique({ where: { userId_date_slot: { userId, date, slot: a.id } } }));
    if (!a || !known || a.date.getTime() !== date.getTime()) throw (0, import_errors.badRequest)("\u0627\u0644\u0634\u0641\u062A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0644\u0647\u0630\u0627 \u0627\u0644\u0645\u0648\u0638\u0641 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u064A\u0648\u0645");
    return { slot: a.id, assignment: a };
  }
  const list = await tx.shiftAssignment.findMany({ where: { userId, date }, orderBy: { startTime: "asc" } });
  if (list.length > 1) {
    const fits = at ? list.filter((a) => {
      const w = (0, import_attendance.shiftWindow)(a);
      return at >= new Date(w.start.getTime() - 3 * 36e5) && at <= w.end;
    }) : [];
    const pick = fits.sort((x, y) => Math.abs((0, import_attendance.shiftWindow)(x).start.getTime() - at.getTime()) - Math.abs((0, import_attendance.shiftWindow)(y).start.getTime() - at.getTime()))[0];
    if (!pick) throw (0, import_errors.badRequest)("\u0644\u0644\u0645\u0648\u0638\u0641 \u0623\u0643\u062B\u0631 \u0645\u0646 \u0634\u0641\u062A \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u064A\u0648\u0645\u061B \u0627\u062E\u062A\u0631 \u0627\u0644\u0634\u0641\u062A");
    return { slot: pick.id, assignment: pick };
  }
  return list[0] ? { slot: list[0].id, assignment: list[0] } : { slot: DAY, assignment: null };
}
async function upsertAttendance(tx, ctx, userId, day, patch, edit) {
  const date = (0, import_dates.dateOnly)(day);
  const policy = await (0, import_policy.getPolicy)(tx);
  await (0, import_policy.assertOpen)(tx, [date], policy);
  const { slot, assignment } = await resolveSlot(tx, userId, date, patch.assignmentId);
  const existing = await tx.attendance.findUnique({ where: { userId_date_slot: { userId, date, slot } } });
  const checkIn = patch.checkIn !== void 0 ? patch.checkIn : existing?.checkIn ?? null;
  let checkOut = patch.checkOut !== void 0 ? patch.checkOut : existing?.checkOut ?? null;
  if (checkOut && !checkIn) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u0645\u063A\u0627\u062F\u0631\u0629 \u0628\u062F\u0648\u0646 \u062D\u0636\u0648\u0631");
  if (checkIn && checkOut && checkOut < checkIn) throw (0, import_errors.badRequest)("\u0648\u0642\u062A \u0627\u0644\u0645\u063A\u0627\u062F\u0631\u0629 \u0642\u0628\u0644 \u0648\u0642\u062A \u0627\u0644\u062D\u0636\u0648\u0631");
  let tail = null;
  if (assignment && checkIn && checkOut) {
    const w = (0, import_attendance.shiftWindow)(assignment);
    if (checkOut > w.end) {
      const others = await tx.shiftAssignment.findMany({ where: { userId, id: { not: assignment.id }, date: { gte: (0, import_dates.addDays)(date, -1), lte: (0, import_dates.addDays)(date, 1) } } });
      const next = others.map((o) => ({ o, ...(0, import_attendance.shiftWindow)(o) })).filter((x) => x.start > w.start && x.start <= w.end && checkOut.getTime() >= x.start.getTime() + TAIL_MIN_MS && checkOut.getTime() <= x.end.getTime() + TAIL_MAX_AFTER_MS).sort((x, y) => x.start.getTime() - y.start.getTime())[0]?.o;
      if (next) {
        const own = await tx.attendance.findUnique({ where: { userId_date_slot: { userId, date: next.date, slot: next.id } } });
        if (!own?.checkIn || own.checkIn.getTime() === w.end.getTime()) {
          tail = { next, at: w.end, out: checkOut };
          checkOut = w.end;
        }
      }
    }
  }
  const ev = await (0, import_policy.evaluateFor)(tx, userId, assignment, checkIn, checkOut, policy);
  const status = patch.status && ["ABSENT", "LEAVE", "NO_RECORD"].includes(patch.status) ? patch.status : ev.status;
  const data = {
    checkIn,
    checkOut,
    status,
    lateMinutes: ev.lateMinutes,
    earlyLeaveMinutes: ev.earlyLeaveMinutes,
    workedMinutes: ev.workedMinutes,
    overtimeMinutes: ev.overtimeMinutes,
    shiftAssignmentId: assignment?.id ?? null,
    notes: patch.notes !== void 0 ? patch.notes : existing?.notes ?? null,
    recordedById: ctx.userId,
    excused: status === "ABSENT" ? patch.excused ?? existing?.excused ?? false : false,
    // Decisions that no longer have anything to decide on are cleared.
    ...!ev.lateMinutes && { lateDecision: null, lateExcuseStatus: null },
    ...!ev.overtimeMinutes && { overtimeDecision: null },
    ...edit && { editedById: ctx.userId, editedAt: /* @__PURE__ */ new Date(), editReason: edit.reason }
  };
  const row = existing ? await tx.attendance.update({ where: { id: existing.id }, data }) : await tx.attendance.create({ data: { ...data, userId, date, slot } });
  await (0, import_audit.audit)(tx, ctx, { action: existing ? "attendance.update" : "attendance.create", entityType: "attendance", entityId: row.id, summary: edit ? `\u062A\u0639\u062F\u064A\u0644 \u0633\u062C\u0644 \u062D\u0636\u0648\u0631 ${day} \u2014 \u0627\u0644\u0633\u0628\u0628: ${edit.reason}` : void 0, before: existing, after: row });
  if (ev.lateMinutes > 0 && (!existing || !existing.lateMinutes)) {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    await (0, import_notify.notifyPermission)("attendance.manage", {
      type: "STAFF_LATE",
      title: `\u062A\u0623\u062E\u0631 \u0645\u0648\u0638\u0641: ${u?.fullName}`,
      body: `\u062A\u0623\u062E\u064A\u0631 ${ev.lateMinutes} \u062F\u0642\u064A\u0642\u0629`,
      link: "/staff/attendance",
      dedupeKey: `late:${userId}:${slot}:${day}`
    }, tx, userId);
  }
  if (tail) await upsertAttendance(tx, ctx, userId, (0, import_dates.dateOnlyStr)(tail.next.date), { assignmentId: tail.next.id, checkIn: tail.at, checkOut: tail.out, notes: "\u062F\u0648\u0627\u0645 \u0645\u062A\u0635\u0644 \u0628\u0627\u0644\u0634\u0641\u062A \u0627\u0644\u0633\u0627\u0628\u0642" }, edit);
  return row;
}
async function myOpenRecord(db, userId, now) {
  const today = (0, import_dates.dateOnly)(now);
  const list = await db.attendance.findMany({
    where: { userId, checkIn: { not: null }, checkOut: null, date: { gte: (0, import_dates.addDays)(today, -1), lte: (0, import_dates.addDays)(today, 1) } },
    include: { shiftAssignment: { select: { date: true, startTime: true, endTime: true } } },
    orderBy: [{ date: "desc" }, { checkIn: "desc" }]
  });
  return list.find((r) => r.shiftAssignment ? now.getTime() <= (0, import_attendance.shiftWindow)(r.shiftAssignment).end.getTime() + OPEN_AFTER_END_MS : now.getTime() - r.checkIn.getTime() <= OPEN_NO_SHIFT_MS) ?? null;
}
const OPEN_AFTER_END_MS = 4 * 36e5;
const OPEN_NO_SHIFT_MS = 16 * 36e5;
const TAIL_MIN_MS = 60 * 6e4;
const TAIL_MAX_AFTER_MS = 4 * 36e5;
staffRouter.get(
  "/attendance/me",
  (0, import_http.ah)(async (req, res) => {
    const now = /* @__PURE__ */ new Date();
    const userId = req.ctx.userId;
    const open = await myOpenRecord(import_prisma.prisma, userId, now);
    const assignment = open?.shiftAssignmentId ? await import_prisma.prisma.shiftAssignment.findUnique({ where: { id: open.shiftAssignmentId }, include: { shift: { select: { name: true } } } }) : await (0, import_policy.shiftAt)(import_prisma.prisma, userId, now);
    const record = open ?? (assignment ? await import_prisma.prisma.attendance.findUnique({ where: { userId_date_slot: { userId, date: assignment.date, slot: assignment.id } } }) : await import_prisma.prisma.attendance.findFirst({ where: { userId, date: (0, import_dates.dateOnly)(now) }, orderBy: { updatedAt: "desc" } }));
    const roster = (await (0, import_policy.getPolicy)()).method === "ROSTER";
    res.json({ record, assignment, roster, canCheckIn: !roster && (0, import_context.can)(req.ctx, "attendance.check_in"), canCheckOut: !roster && (0, import_context.can)(req.ctx, "attendance.check_out") });
  })
);
staffRouter.post(
  "/attendance/check-in",
  (0, import_auth.requirePerm)("attendance.check_in"),
  (0, import_http.ah)(async (req, res) => {
    const now = /* @__PURE__ */ new Date();
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      if (await myOpenRecord(tx, req.ctx.userId, now)) throw (0, import_errors.badRequest)("\u0623\u0646\u062A \u0645\u0633\u062C\u0651\u0644 \u062D\u0636\u0648\u0631 \u062D\u0627\u0644\u064A\u0627\u064B\u061B \u0633\u062C\u0651\u0644 \u0627\u0644\u0645\u063A\u0627\u062F\u0631\u0629 \u0623\u0648\u0644\u0627\u064B");
      const a = await (0, import_policy.shiftAt)(tx, req.ctx.userId, now);
      const day = a ? (0, import_dates.dateOnlyStr)(a.date) : (0, import_dates.ymd)(now);
      const existing = await tx.attendance.findUnique({ where: { userId_date_slot: { userId: req.ctx.userId, date: (0, import_dates.dateOnly)(day), slot: a?.id ?? DAY } } });
      if (existing?.checkIn) throw (0, import_errors.badRequest)(a ? "\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062D\u0636\u0648\u0631 \u0644\u0647\u0630\u0627 \u0627\u0644\u0634\u0641\u062A \u0645\u0633\u0628\u0642\u0627\u064B" : "\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062D\u0636\u0648\u0631 \u0645\u0633\u0628\u0642\u0627\u064B \u0627\u0644\u064A\u0648\u0645");
      return upsertAttendance(tx, req.ctx, req.ctx.userId, day, { checkIn: now, assignmentId: a?.id ?? null });
    });
    res.json(row);
  })
);
staffRouter.post(
  "/attendance/check-out",
  (0, import_auth.requirePerm)("attendance.check_out"),
  (0, import_http.ah)(async (req, res) => {
    const now = /* @__PURE__ */ new Date();
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const rec = await myOpenRecord(tx, req.ctx.userId, now);
      if (!rec) {
        const done = await tx.attendance.findFirst({ where: { userId: req.ctx.userId, date: (0, import_dates.dateOnly)(now), checkOut: { not: null } } });
        throw (0, import_errors.badRequest)(done ? "\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0645\u063A\u0627\u062F\u0631\u0629 \u0645\u0633\u0628\u0642\u0627\u064B" : "\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0633\u062C\u064A\u0644 \u062D\u0636\u0648\u0631\u061B \u0633\u062C\u0651\u0644 \u0627\u0644\u062D\u0636\u0648\u0631 \u0623\u0648\u0644\u0627\u064B \u0642\u0628\u0644 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0645\u063A\u0627\u062F\u0631\u0629");
      }
      return upsertAttendance(tx, req.ctx, req.ctx.userId, (0, import_dates.dateOnlyStr)(rec.date), { checkOut: now, assignmentId: rec.slot === DAY ? null : rec.slot });
    });
    res.json(row);
  })
);
staffRouter.post(
  "/attendance",
  (0, import_auth.requirePerm)("attendance.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({ userId: import_zod.z.string().uuid(), date: ymdStr, assignmentId: import_zod.z.string().uuid().nullable().optional(), checkIn: import_http.optionalDate, checkOut: import_http.optionalDate, status: import_zod.z.nativeEnum(import_client.AttendanceStatus).optional(), excused: import_zod.z.boolean().optional(), notes: (0, import_http.nullableStr)(300), reason: import_zod.z.string().trim().max(300).optional() }),
      req.body
    );
    const off = ["ABSENT", "LEAVE", "NO_RECORD"].includes(body.status ?? "");
    if (!body.checkIn && !off) throw (0, import_errors.badRequest)("\u0623\u062F\u062E\u0644 \u0648\u0642\u062A \u0627\u0644\u062D\u0636\u0648\u0631 \u0623\u0648 \u0627\u062E\u062A\u0631 \u063A\u064A\u0627\u0628/\u0625\u062C\u0627\u0632\u0629");
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const { slot } = await resolveSlot(tx, body.userId, (0, import_dates.dateOnly)(body.date), body.assignmentId, off ? null : body.checkIn);
      const existing = await tx.attendance.findUnique({ where: { userId_date_slot: { userId: body.userId, date: (0, import_dates.dateOnly)(body.date), slot } } });
      if (existing && (body.reason ?? "").length < 3) throw (0, import_errors.badRequest)("\u0627\u0643\u062A\u0628 \u0633\u0628\u0628 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0633\u062C\u0644");
      return upsertAttendance(tx, req.ctx, body.userId, body.date, {
        assignmentId: slot === DAY ? null : slot,
        checkIn: off ? null : body.checkIn ?? null,
        checkOut: off ? null : body.checkOut ?? null,
        status: body.status,
        excused: body.excused,
        notes: body.notes
      }, existing ? { reason: body.reason } : body.reason ? { reason: body.reason } : void 0);
    });
    res.json(row);
  })
);
async function decide(req, action, summary, change) {
  return import_prisma.prisma.$transaction(async (tx) => {
    const r = await tx.attendance.findUnique({ where: { id: req.params.id } });
    if (!r) throw (0, import_errors.notFound)("\u0633\u062C\u0644 \u0627\u0644\u062D\u0636\u0648\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    const p = await (0, import_policy.getPolicy)(tx);
    await (0, import_policy.assertOpen)(tx, [r.date], p);
    const row = await tx.attendance.update({ where: { id: r.id }, data: await change(r, p) });
    await (0, import_audit.audit)(tx, req.ctx, { action, entityType: "attendance", entityId: r.id, summary: `${summary} (${(0, import_dates.dateOnlyStr)(r.date)})`, before: r, after: row });
    return row;
  });
}
staffRouter.post("/attendance/:id/late", (0, import_auth.requirePerm)("attendance.late.approve"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ decision: import_zod.z.enum(["DEDUCT", "EXEMPT"]).nullable(), reason: reasonStr }), req.body);
  res.json(await decide(req, "attendance.late_decision", `\u0642\u0631\u0627\u0631 \u0627\u0644\u062A\u0623\u062E\u064A\u0631: ${b.decision === "EXEMPT" ? "\u0625\u0639\u0641\u0627\u0621" : b.decision === "DEDUCT" ? "\u062E\u0635\u0645" : "\u062D\u0633\u0628 \u0627\u0644\u0633\u064A\u0627\u0633\u0629"} \u2014 ${b.reason}`, (r, p) => {
    if (!r.lateMinutes) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0623\u062E\u064A\u0631 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u0633\u062C\u0644");
    if (b.decision === "EXEMPT" && !p.late.allowExemption) throw (0, import_errors.badRequest)("\u0627\u0644\u0625\u0639\u0641\u0627\u0621 \u0645\u0646 \u062E\u0635\u0645 \u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u063A\u064A\u0631 \u0645\u0641\u0639\u0651\u0644 \u0641\u064A \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A");
    return { lateDecision: b.decision };
  }));
}));
staffRouter.post("/attendance/:id/excuse", (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ text: import_zod.z.string().trim().min(3, "\u0627\u0643\u062A\u0628 \u0645\u0628\u0631\u0631 \u0627\u0644\u062A\u0623\u062E\u064A\u0631").max(500) }), req.body);
  const row = await decide(req, "attendance.late_excuse", `\u0645\u0628\u0631\u0631 \u062A\u0623\u062E\u064A\u0631: ${b.text}`, async (r, p) => {
    if (r.userId !== req.ctx.userId && !(0, import_context.can)(req.ctx, "attendance.manage")) throw (0, import_errors.forbidden)();
    if (!p.late.allowExcuse) throw (0, import_errors.badRequest)("\u062A\u0633\u062C\u064A\u0644 \u0645\u0628\u0631\u0631 \u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u063A\u064A\u0631 \u0645\u0641\u0639\u0651\u0644 \u0641\u064A \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A");
    if (!r.lateMinutes) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0623\u062E\u064A\u0631 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u0633\u062C\u0644");
    if (r.lateExcuseStatus && r.lateExcuseStatus !== "PENDING") throw (0, import_errors.badRequest)("\u062A\u0645 \u0627\u0644\u0628\u062A \u0641\u064A \u0645\u0628\u0631\u0631 \u0647\u0630\u0627 \u0627\u0644\u062A\u0623\u062E\u064A\u0631");
    return { lateExcuse: b.text, lateExcuseStatus: "PENDING" };
  });
  await (0, import_notify.notifyPermission)("attendance.late.approve", { type: "STAFF_LATE", title: "\u0645\u0628\u0631\u0631 \u062A\u0623\u062E\u064A\u0631 \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0642\u0631\u0627\u0631", body: b.text.slice(0, 120), link: "/staff/attendance", dedupeKey: `excuse:${row.id}` }, import_prisma.prisma, req.ctx.userId);
  res.json(row);
}));
staffRouter.post("/attendance/:id/excuse-decision", (0, import_auth.requirePerm)("attendance.late.approve"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ accept: import_zod.z.boolean(), reason: import_zod.z.string().trim().max(300).optional() }), req.body);
  res.json(await decide(req, "attendance.excuse_decision", `${b.accept ? "\u0642\u0628\u0648\u0644" : "\u0631\u0641\u0636"} \u0645\u0628\u0631\u0631 \u0627\u0644\u062A\u0623\u062E\u064A\u0631${b.reason ? ` \u2014 ${b.reason}` : ""}`, (r) => {
    if (r.lateExcuseStatus !== "PENDING") throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u0628\u0631\u0631 \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0642\u0631\u0627\u0631");
    return { lateExcuseStatus: b.accept ? "ACCEPTED" : "REJECTED" };
  }));
}));
staffRouter.post("/attendance/:id/overtime", (0, import_auth.requirePerm)("attendance.overtime.approve"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ decision: import_zod.z.enum(["APPROVED", "REJECTED"]).nullable(), reason: reasonStr }), req.body);
  res.json(await decide(req, "attendance.overtime_decision", `\u0627\u0644\u0639\u0645\u0644 \u0627\u0644\u0625\u0636\u0627\u0641\u064A: ${b.decision === "APPROVED" ? "\u0627\u0639\u062A\u0645\u0627\u062F" : b.decision === "REJECTED" ? "\u0631\u0641\u0636" : "\u062D\u0633\u0628 \u0627\u0644\u0633\u064A\u0627\u0633\u0629"} \u2014 ${b.reason}`, (r) => {
    if (!r.overtimeMinutes) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u0639\u0645\u0644 \u0625\u0636\u0627\u0641\u064A \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u0633\u062C\u0644");
    return { overtimeDecision: b.decision };
  }));
}));
staffRouter.post("/attendance/:id/absence", (0, import_auth.requirePerm)("attendance.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ excused: import_zod.z.boolean(), reason: reasonStr }), req.body);
  res.json(await decide(req, "attendance.absence", `${b.excused ? "\u063A\u064A\u0627\u0628 \u0645\u0628\u0631\u0631" : "\u063A\u064A\u0627\u0628 \u063A\u064A\u0631 \u0645\u0628\u0631\u0631"} \u2014 ${b.reason}`, (r) => {
    if (r.status !== "ABSENT") throw (0, import_errors.badRequest)("\u0627\u0644\u0633\u062C\u0644 \u0644\u064A\u0633 \u063A\u064A\u0627\u0628\u0627\u064B");
    return { excused: b.excused };
  }));
}));
staffRouter.post("/attendance/:id/review", (0, import_auth.requirePerm)("attendance.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().max(300).optional() }), req.body);
  res.json(await decide(req, "attendance.review", `\u0627\u0639\u062A\u0645\u0627\u062F \u0633\u062C\u0644 \u0627\u0644\u062D\u0636\u0648\u0631${b.reason ? ` \u2014 ${b.reason}` : ""}`, () => ({ reviewedById: req.ctx.userId, reviewedAt: /* @__PURE__ */ new Date() })));
}));
staffRouter.get(
  "/attendance",
  (0, import_auth.requirePerm)("attendance.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ from: ymdStr, to: ymdStr, userId: import_zod.z.string().uuid().optional(), status: import_zod.z.nativeEnum(import_client.AttendanceStatus).optional(), pending: import_zod.z.enum(["1"]).optional() }), req.query);
    const policy = await (0, import_policy.getPolicy)();
    const where = {
      date: { gte: (0, import_dates.dateOnly)(q.from), lte: (0, import_dates.dateOnly)(q.to) },
      ...!(0, import_context.can)(req.ctx, "attendance.manage") ? { userId: req.ctx.userId } : q.userId ? { userId: q.userId } : {},
      ...q.status && { status: q.status },
      ...q.pending && { OR: [
        { status: "NO_RECORD", reviewedAt: null },
        { checkIn: { not: null }, checkOut: null, reviewedAt: null, date: { lt: (0, import_dates.dateOnly)() } },
        { lateExcuseStatus: "PENDING" },
        ...policy.late.deduct && policy.late.mode === "APPROVAL" ? [{ lateMinutes: { gt: 0 }, lateDecision: null }] : [],
        ...policy.overtime.enabled ? [{ overtimeMinutes: { gte: Math.max(1, policy.overtime.minMinutes) }, overtimeDecision: null }] : []
      ] }
    };
    const scope = !(0, import_context.can)(req.ctx, "attendance.manage") ? req.ctx.userId : q.userId;
    const virtual = policy.method !== "ROSTER" && (!q.status || q.status === "NO_RECORD") ? await missingShifts(scope, (0, import_dates.dateOnly)(q.from), (0, import_dates.dateOnly)(q.to)) : [];
    const [page, total, totals] = await Promise.all([
      virtual.length ? import_prisma.prisma.attendance.findMany({ where, orderBy: [{ date: "desc" }], include: recordInclude, take: 5e3 }) : import_prisma.prisma.attendance.findMany({ where, ...(0, import_http.paginate)(q), orderBy: [{ date: "desc" }], include: recordInclude }),
      import_prisma.prisma.attendance.count({ where }),
      import_prisma.prisma.attendance.aggregate({ where, _sum: { lateMinutes: true, earlyLeaveMinutes: true, workedMinutes: true, overtimeMinutes: true } })
    ]);
    const items = page;
    if (virtual.length) {
      items.push(...virtual);
      items.sort((a, b) => b.date.getTime() - a.date.getTime() || a.user.fullName.localeCompare(b.user.fullName, "ar"));
      items.splice(0, (q.page - 1) * q.pageSize);
      items.splice(q.pageSize);
    }
    const ids = [...new Set(items.map((r) => r.userId))];
    const [emp, jobs, editors] = await Promise.all([
      (0, import_policy.empPolicies)(import_prisma.prisma, ids),
      import_prisma.prisma.salaryProfile.findMany({ where: { userId: { in: ids } }, select: { userId: true, jobTitle: true } }),
      import_prisma.prisma.user.findMany({ where: { id: { in: items.map((r) => r.editedById).filter((x) => !!x) } }, select: { id: true, fullName: true } })
    ]);
    const now = /* @__PURE__ */ new Date();
    res.json({
      ...(0, import_http.paged)(items.map((r) => ({
        ...r,
        jobTitle: jobs.find((j) => j.userId === r.userId)?.jobTitle ?? null,
        editedBy: editors.find((u) => u.id === r.editedById)?.fullName ?? null,
        ..."virtual" in r ? { state: "NO_RECORD", review: "NEEDS_REVIEW", pending: ["NO_RECORD"] } : (0, import_policy.display)(r, policy, emp.get(r.userId) ?? {}, now)
      })), total + virtual.length, q),
      totals: totals._sum
    });
  })
);
const virtualRow = (a) => ({
  id: `shift:${a.id}`,
  virtual: true,
  userId: a.userId,
  date: a.date,
  checkIn: null,
  checkOut: null,
  status: "NO_RECORD",
  lateMinutes: 0,
  earlyLeaveMinutes: 0,
  workedMinutes: 0,
  overtimeMinutes: 0,
  excused: false,
  lateDecision: null,
  lateExcuse: null,
  lateExcuseStatus: null,
  overtimeDecision: null,
  editReason: null,
  editedById: null,
  notes: null,
  user: a.user,
  shiftAssignment: { id: a.id, date: a.date, startTime: a.startTime, endTime: a.endTime, shift: a.shift }
});
async function missingShifts(userId, from, to) {
  const now = /* @__PURE__ */ new Date();
  const list = await import_prisma.prisma.shiftAssignment.findMany({
    where: { date: { gte: from, lte: to }, userId: userId ?? { not: null } },
    include: { user: userMini, shift: { select: { name: true } } },
    orderBy: [{ date: "asc" }, { startTime: "asc" }]
  });
  const ended = list.filter((a) => a.user && (0, import_attendance.shiftWindow)(a).end < now);
  if (!ended.length) return [];
  const users = [...new Set(ended.map((a) => a.userId))];
  const [recs, leaves] = await Promise.all([
    import_prisma.prisma.attendance.findMany({ where: { userId: { in: users }, date: { gte: from, lte: to } }, select: { userId: true, date: true, slot: true, checkIn: true } }),
    import_prisma.prisma.leave.findMany({ where: { userId: { in: users }, status: "APPROVED", startDate: { lte: to }, endDate: { gte: from } }, select: { userId: true, startDate: true, endDate: true } })
  ]);
  const seen = new Set(recs.map((r) => r.slot));
  const loose = new Set(recs.filter((r) => r.slot === "day").map((r) => `${r.userId}|${(0, import_dates.dateOnlyStr)(r.date)}`));
  const out = [];
  for (const a of ended) {
    if (seen.has(a.id) || loose.has(`${a.userId}|${(0, import_dates.dateOnlyStr)(a.date)}`) || leaves.some((l) => l.userId === a.userId && l.startDate <= a.date && l.endDate >= a.date)) continue;
    out.push(virtualRow(a));
  }
  return out;
}
staffRouter.get("/overtime", (0, import_auth.requireAnyPerm)("attendance.overtime.approve", "attendance.manage"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ from: ymdStr, to: ymdStr, userId: import_zod.z.string().uuid().optional() }), req.query);
  const rows = await import_prisma.prisma.overtimeEntry.findMany({ where: { date: { gte: (0, import_dates.dateOnly)(q.from), lte: (0, import_dates.dateOnly)(q.to) }, ...q.userId && { userId: q.userId } }, orderBy: [{ date: "desc" }, { startAt: "desc" }] });
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: [...rows.map((r) => r.userId), ...rows.map((r) => r.createdById).filter((x) => !!x)] } }, select: { id: true, fullName: true } });
  res.json(rows.map((r) => ({ ...r, date: (0, import_dates.dateOnlyStr)(r.date), user: users.find((u) => u.id === r.userId)?.fullName, createdBy: users.find((u) => u.id === r.createdById)?.fullName })));
}));
const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;
staffRouter.post("/overtime", (0, import_auth.requirePerm)("attendance.overtime.approve"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ userId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0645\u0648\u0638\u0641"), date: ymdStr, start: hhmm, end: hhmm, reason: reasonStr }), req.body);
  const startAt = /* @__PURE__ */ new Date(`${b.date}T${b.start}:00`);
  let endAt = /* @__PURE__ */ new Date(`${b.date}T${b.end}:00`);
  if (endAt <= startAt) endAt = (0, import_dates.addDays)(endAt, 1);
  const minutes = Math.round((endAt.getTime() - startAt.getTime()) / 6e4);
  if (minutes > 16 * 60) throw (0, import_errors.badRequest)("\u0645\u062F\u0629 \u0627\u0644\u0639\u0645\u0644 \u0627\u0644\u0625\u0636\u0627\u0641\u064A \u0637\u0648\u064A\u0644\u0629 \u062C\u062F\u0627\u064B");
  const row = await import_prisma.prisma.$transaction(async (tx) => {
    const day = (0, import_dates.dateOnly)(b.date);
    await (0, import_policy.assertOpen)(tx, [day]);
    const shifts = await tx.shiftAssignment.findMany({ where: { userId: b.userId, date: { gte: (0, import_dates.addDays)(day, -1), lte: (0, import_dates.addDays)(day, 1) } } });
    const s = shifts.find((x) => {
      const w = (0, import_attendance.shiftWindow)(x);
      return overlaps(startAt, endAt, w.start, w.end);
    });
    if (s) throw (0, import_errors.badRequest)(`\u0627\u0644\u0641\u062A\u0631\u0629 \u062A\u062A\u062F\u0627\u062E\u0644 \u0645\u0639 \u0634\u0641\u062A \u0645\u062C\u062F\u0648\u0644 \u0644\u0644\u0645\u0648\u0638\u0641 (${(0, import_dates.dateOnlyStr)(s.date)} ${s.startTime}\u2013${s.endTime})`);
    const att = await tx.attendance.findMany({ where: { userId: b.userId, date: { gte: (0, import_dates.addDays)(day, -1), lte: (0, import_dates.addDays)(day, 1) }, overtimeMinutes: { gt: 0 }, checkOut: { not: null } }, include: { shiftAssignment: true } });
    const a = att.find((x) => x.shiftAssignment && overlaps(startAt, endAt, (0, import_attendance.shiftWindow)(x.shiftAssignment).end, x.checkOut));
    if (a) throw (0, import_errors.badRequest)(`\u0627\u0644\u0641\u062A\u0631\u0629 \u0645\u062D\u0633\u0648\u0628\u0629 \u0639\u0645\u0644\u0627\u064B \u0625\u0636\u0627\u0641\u064A\u0627\u064B \u0645\u0646 \u0633\u062C\u0644 \u062D\u0636\u0648\u0631 ${(0, import_dates.dateOnlyStr)(a.date)}`);
    const other = await tx.overtimeEntry.findFirst({ where: { userId: b.userId, startAt: { lt: endAt }, endAt: { gt: startAt } } });
    if (other) throw (0, import_errors.badRequest)("\u064A\u0648\u062C\u062F \u0639\u0645\u0644 \u0625\u0636\u0627\u0641\u064A \u0645\u0633\u062C\u0644 \u064A\u062F\u0648\u064A\u0627\u064B \u0641\u064A \u0646\u0641\u0633 \u0627\u0644\u0641\u062A\u0631\u0629");
    const e = await tx.overtimeEntry.create({ data: { userId: b.userId, date: day, startAt, endAt, minutes, reason: b.reason, createdById: req.ctx.userId } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "overtime.create", entityType: "overtime_entry", entityId: e.id, summary: `\u0639\u0645\u0644 \u0625\u0636\u0627\u0641\u064A \u064A\u062F\u0648\u064A ${b.date} ${b.start}\u2013${b.end} \u2014 ${b.reason}`, after: e });
    return e;
  });
  res.status(201).json(row);
}));
staffRouter.post("/overtime/:id/delete", (0, import_auth.requirePerm)("attendance.overtime.approve"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ reason: reasonStr }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const e = await tx.overtimeEntry.findUnique({ where: { id: req.params.id } });
    if (!e) throw (0, import_errors.notFound)();
    await (0, import_policy.assertOpen)(tx, [e.date]);
    await tx.overtimeEntry.delete({ where: { id: e.id } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "overtime.delete", entityType: "overtime_entry", entityId: e.id, summary: `\u062D\u0630\u0641 \u0639\u0645\u0644 \u0625\u0636\u0627\u0641\u064A \u064A\u062F\u0648\u064A \u2014 ${b.reason}`, before: e });
  });
  res.json({ ok: true });
}));
staffRouter.get("/policy", (0, import_auth.requireAnyPerm)("attendance.view", "attendance.settings.view", "attendance.settings.manage", "accounting.payroll.view", "accounting.payroll.manage"), (0, import_http.ah)(async (_req, res) => res.json(await (0, import_policy.getPolicy)())));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  staffRouter
});
