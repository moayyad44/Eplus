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
  changeVisitStatus: () => changeVisitStatus,
  createDirectVisit: () => createDirectVisit,
  createVisit: () => createVisit,
  positionFor: () => positionFor
});
module.exports = __toCommonJS(service_exports);
var import_audit = require("../../lib/audit");
var import_counters = require("../../lib/counters");
var import_dates = require("../../lib/dates");
var import_errors = require("../../lib/errors");
var import_stateMachine = require("./stateMachine");
var import_coverage = require("../insurance/coverage");
const PRIORITY_RANK = { EMERGENCY: 3, URGENT: 2, NORMAL: 1 };
async function positionFor(tx, queueDate, branchId, priority, excludeId) {
  const waiting = await tx.visit.findMany({
    where: { queueDate, branchId, isDirect: false, status: { in: import_stateMachine.ACTIVE_STATUSES }, ...excludeId && { id: { not: excludeId } } },
    select: { priority: true, queuePosition: true, status: true },
    orderBy: { queuePosition: "asc" }
  });
  if (!waiting.length) return 1e3;
  const rank = PRIORITY_RANK[priority];
  const idx = waiting.findIndex((w) => w.status === "WAITING" && PRIORITY_RANK[w.priority] < rank);
  const pos = (i) => waiting[i].queuePosition ?? 0;
  if (idx === -1) return pos(waiting.length - 1) + 1e3;
  const prev = idx > 0 ? pos(idx - 1) : pos(idx) - 2e3;
  return (prev + pos(idx)) / 2;
}
async function createVisit(tx, ctx, input) {
  const patient = await tx.patient.findFirst({ where: { id: input.patientId, deletedAt: null } });
  if (!patient) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (input.doctorId) {
    const doc = await tx.user.findFirst({ where: { id: input.doctorId, isActive: true, deletedAt: null, staffType: "DOCTOR" } });
    if (!doc) throw (0, import_errors.badRequest)("\u0627\u0644\u0637\u0628\u064A\u0628 \u0627\u0644\u0645\u062D\u062F\u062F \u063A\u064A\u0631 \u0645\u062A\u0627\u062D");
  }
  const now = /* @__PURE__ */ new Date();
  const queueDate = (0, import_dates.dateOnly)(now);
  if (!input.allowDuplicate) {
    const active = await tx.visit.findFirst({ where: { patientId: patient.id, queueDate, status: { in: import_stateMachine.ACTIVE_STATUSES } }, select: { id: true, queueNumber: true } });
    if (active) throw new import_errors.AppError(409, "ACTIVE_VISIT", `\u0627\u0644\u0645\u0631\u064A\u0636 \u0645\u0648\u062C\u0648\u062F \u062D\u0627\u0644\u064A\u0627\u064B \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0627\u0646\u062A\u0638\u0627\u0631 (\u0631\u0642\u0645 ${active.queueNumber})`, { visitId: active.id });
  }
  const payer = await (0, import_coverage.resolveVisitPayer)(tx, patient.id, input);
  const priority = input.priority ?? "NORMAL";
  const queueNumber = await (0, import_counters.nextCounter)(tx, `queue:${(0, import_dates.ymd)(now)}:${ctx.branchId ?? "main"}`);
  const visitSeq = await (0, import_counters.nextCounter)(tx, "visit");
  const visit = await tx.visit.create({
    data: {
      visitNumber: `V-${(0, import_counters.pad)(visitSeq, 7)}`,
      patientId: patient.id,
      doctorId: input.doctorId ?? null,
      visitTypeId: input.visitTypeId ?? null,
      appointmentId: input.appointmentId ?? null,
      branchId: ctx.branchId,
      priority,
      chiefComplaint: input.chiefComplaint ?? null,
      notes: input.notes ?? null,
      queueDate,
      queueNumber,
      queuePosition: await positionFor(tx, queueDate, ctx.branchId, priority),
      ...payer,
      createdById: ctx.userId,
      statusLogs: { create: { toStatus: "WAITING", userId: ctx.userId } }
    }
  });
  await tx.patient.update({
    where: { id: patient.id },
    data: { visitCount: { increment: 1 }, lastVisitAt: now, ...patient.firstVisitAt ? {} : { firstVisitAt: now } }
  });
  if (input.appointmentId) await tx.appointment.update({ where: { id: input.appointmentId }, data: { status: "ARRIVED" } });
  await (0, import_audit.audit)(tx, ctx, { action: "visit.create", entityType: "visit", entityId: visit.id, summary: `\u0632\u064A\u0627\u0631\u0629 ${visit.visitNumber} \u0644\u0644\u0645\u0631\u064A\u0636 ${patient.fullName} \u2014 \u062F\u0648\u0631 ${queueNumber}`, after: visit });
  return visit;
}
async function createDirectVisit(tx, ctx, input) {
  const patient = await tx.patient.findFirst({ where: { id: input.patientId, deletedAt: null } });
  if (!patient) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const doctorId = input.doctorId ?? (ctx.staffType === "DOCTOR" ? ctx.userId : null);
  if (!doctorId) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0627\u0644\u0637\u0628\u064A\u0628");
  const doc = await tx.user.findFirst({ where: { id: doctorId, isActive: true, deletedAt: null, staffType: "DOCTOR" } });
  if (!doc) throw (0, import_errors.badRequest)("\u0627\u0644\u0637\u0628\u064A\u0628 \u0627\u0644\u0645\u062D\u062F\u062F \u063A\u064A\u0631 \u0645\u062A\u0627\u062D");
  const now = /* @__PURE__ */ new Date();
  const at = input.visitedAt ?? now;
  if (at.getTime() > now.getTime() + 5 * 6e4) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0641\u062A\u062D \u0632\u064A\u0627\u0631\u0629 \u0628\u062A\u0627\u0631\u064A\u062E \u0645\u0633\u062A\u0642\u0628\u0644\u064A");
  const payer = await (0, import_coverage.resolveVisitPayer)(tx, patient.id, input);
  const visitSeq = await (0, import_counters.nextCounter)(tx, "visit");
  const visit = await tx.visit.create({
    data: {
      visitNumber: `V-${(0, import_counters.pad)(visitSeq, 7)}`,
      patientId: patient.id,
      doctorId,
      ...payer,
      visitTypeId: input.visitTypeId ?? null,
      branchId: ctx.branchId,
      status: "WITH_DOCTOR",
      isDirect: true,
      chiefComplaint: input.chiefComplaint ?? null,
      notes: input.notes ?? null,
      queueDate: (0, import_dates.dateOnly)(at),
      queueNumber: null,
      queuePosition: null,
      arrivedAt: at,
      doctorStartedAt: at,
      createdById: ctx.userId,
      statusLogs: { create: { toStatus: "WITH_DOCTOR", userId: ctx.userId, note: "\u0632\u064A\u0627\u0631\u0629 \u0645\u0628\u0627\u0634\u0631\u0629" } }
    }
  });
  await tx.patient.update({
    where: { id: patient.id },
    data: {
      visitCount: { increment: 1 },
      ...!patient.lastVisitAt || patient.lastVisitAt < at ? { lastVisitAt: at } : {},
      ...!patient.firstVisitAt || patient.firstVisitAt > at ? { firstVisitAt: at } : {}
    }
  });
  await (0, import_audit.audit)(tx, ctx, { action: "visit.create_direct", entityType: "visit", entityId: visit.id, summary: `\u0632\u064A\u0627\u0631\u0629 \u0645\u0628\u0627\u0634\u0631\u0629 ${visit.visitNumber} \u0644\u0644\u0645\u0631\u064A\u0636 ${patient.fullName} \u0645\u0639 ${doc.fullName}`, after: visit });
  return visit;
}
const STATUS_TIMESTAMP = {
  CALLED: "calledAt",
  WITH_NURSE: "nurseStartedAt",
  WITH_DOCTOR: "doctorStartedAt",
  COMPLETED: "completedAt"
};
async function changeVisitStatus(tx, ctx, visitId, to, note, opts = {}) {
  const visit = await tx.visit.findUnique({ where: { id: visitId } });
  if (!visit) throw (0, import_errors.notFound)("\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  if (!opts.system) {
    if (!ctx.perms.has("queue.view_all") && visit.doctorId && visit.doctorId !== ctx.userId) throw (0, import_errors.forbidden)("\u0647\u0630\u0647 \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0644\u064A\u0633\u062A \u0636\u0645\u0646 \u0642\u0627\u0626\u0645\u062A\u0643");
    const check = (0, import_stateMachine.checkTransition)(visit.status, to, ctx.perms);
    if (!check.ok) throw (0, import_errors.badRequest)(check.reason);
  }
  if (visit.isDirect && (to === "WAITING" || to === "CALLED" || to === "NO_SHOW")) throw (0, import_errors.badRequest)("\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0627\u0644\u0645\u0628\u0627\u0634\u0631\u0629 \u0644\u064A\u0633\u062A \u0636\u0645\u0646 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0627\u0646\u062A\u0638\u0627\u0631");
  if ((to === "CANCELLED" || to === "NO_SHOW") && !note && !opts.system) throw (0, import_errors.badRequest)("\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0633\u0628\u0628 \u0627\u0644\u0625\u0644\u063A\u0627\u0621");
  const stamp = STATUS_TIMESTAMP[to];
  const data = { status: to };
  if (stamp && !visit[stamp]) data[stamp] = /* @__PURE__ */ new Date();
  if (to === "CANCELLED" || to === "NO_SHOW") data.cancelReason = note;
  if (to === "WITH_DOCTOR" && !visit.doctorId && ctx.staffType === "DOCTOR") data.doctorId = ctx.userId;
  const updated = await tx.visit.update({ where: { id: visit.id }, data });
  await tx.visitStatusLog.create({ data: { visitId: visit.id, fromStatus: visit.status, toStatus: to, userId: ctx.userId, note: note ?? null } });
  if (visit.appointmentId && (to === "COMPLETED" || to === "NO_SHOW" || to === "CANCELLED")) {
    await tx.appointment.update({ where: { id: visit.appointmentId }, data: { status: to === "COMPLETED" ? "COMPLETED" : to === "NO_SHOW" ? "NO_SHOW" : "CANCELLED" } });
  }
  await (0, import_audit.audit)(tx, ctx, { action: "visit.status", entityType: "visit", entityId: visit.id, summary: `${visit.visitNumber}: ${visit.status} \u2192 ${to}`, before: { status: visit.status }, after: { status: to, note } });
  return updated;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  changeVisitStatus,
  createDirectVisit,
  createVisit,
  positionFor
});
