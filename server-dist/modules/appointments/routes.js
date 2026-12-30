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
  appointmentsRouter: () => appointmentsRouter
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
var import_settings = require("../../lib/settings");
var import_service = require("../visits/service");
var import_client2 = require("@prisma/client");
const appointmentsRouter = (0, import_express.Router)();
const include = {
  patient: { select: { id: true, fullName: true, phone: true, fileNumber: true } },
  doctor: { select: { id: true, fullName: true } },
  visitType: { select: { id: true, name: true, color: true } },
  visit: { select: { id: true, status: true, queueNumber: true } }
};
const baseBody = import_zod.z.object({
  patientId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0645\u0631\u064A\u0636"),
  doctorId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0637\u0628\u064A\u0628"),
  visitTypeId: import_zod.z.string().uuid().nullable().optional(),
  startAt: import_http.requiredDate,
  durationMin: import_zod.z.coerce.number().int().min(5).max(480).optional(),
  reason: (0, import_http.nullableStr)(500),
  notes: (0, import_http.nullableStr)(1e3),
  force: import_zod.z.boolean().optional()
});
async function assertNoConflict(doctorId, startAt, endAt, excludeId) {
  const clash = await import_prisma.prisma.appointment.findFirst({
    where: {
      doctorId,
      status: { in: ["SCHEDULED", "CONFIRMED", "ARRIVED"] },
      startAt: { lt: endAt },
      endAt: { gt: startAt },
      ...excludeId && { id: { not: excludeId } }
    },
    include: { patient: { select: { fullName: true } } }
  });
  if (clash) {
    const t = clash.startAt.toLocaleTimeString("ar-JO", { hour: "2-digit", minute: "2-digit" });
    throw new import_errors.AppError(409, "APPOINTMENT_CONFLICT", `\u064A\u0648\u062C\u062F \u0645\u0648\u0639\u062F \u0645\u062A\u0639\u0627\u0631\u0636 \u0644\u0644\u0637\u0628\u064A\u0628 \u0627\u0644\u0633\u0627\u0639\u0629 ${t} (${clash.patient.fullName})`);
  }
}
appointmentsRouter.get(
  "/",
  (0, import_auth.requirePerm)("appointments.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(
      import_zod.z.object({
        from: import_http.requiredDate,
        to: import_http.requiredDate,
        doctorId: import_zod.z.string().uuid().optional(),
        status: import_zod.z.nativeEnum(import_client.AppointmentStatus).optional(),
        patientId: import_zod.z.string().uuid().optional(),
        q: import_zod.z.string().trim().optional()
      }),
      req.query
    );
    if (q.to.getTime() - q.from.getTime() > 1e3 * 864e5) throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u062A\u0631\u0629 \u0637\u0648\u064A\u0644\u0629 \u062C\u062F\u0627\u064B");
    const items = await import_prisma.prisma.appointment.findMany({
      where: {
        startAt: { gte: q.from, lt: q.to },
        ...q.doctorId && { doctorId: q.doctorId },
        ...q.status && { status: q.status },
        ...q.patientId && { patientId: q.patientId },
        ...q.q && { OR: [{ patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { patient: { phone: { contains: q.q } } }, { reason: { contains: q.q, mode: "insensitive" } }] }
      },
      include,
      orderBy: { startAt: "asc" },
      take: 2e3
    });
    res.json(items);
  })
);
appointmentsRouter.get(
  "/:id",
  (0, import_auth.requirePerm)("appointments.view"),
  (0, import_http.ah)(async (req, res) => {
    const a = await import_prisma.prisma.appointment.findUnique({ where: { id: req.params.id }, include });
    if (!a) throw (0, import_errors.notFound)();
    res.json(a);
  })
);
appointmentsRouter.post(
  "/",
  (0, import_auth.requirePerm)("appointments.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(baseBody, req.body);
    const { defaultAppointmentMinutes } = await (0, import_settings.getSetting)("medical");
    let duration = body.durationMin;
    if (!duration && body.visitTypeId) duration = (await import_prisma.prisma.visitType.findUnique({ where: { id: body.visitTypeId } }))?.durationMin;
    const endAt = new Date(body.startAt.getTime() + (duration ?? defaultAppointmentMinutes) * 6e4);
    const doctor = await import_prisma.prisma.user.findFirst({ where: { id: body.doctorId, staffType: "DOCTOR", isActive: true, deletedAt: null } });
    if (!doctor) throw (0, import_errors.badRequest)("\u0627\u0644\u0637\u0628\u064A\u0628 \u0627\u0644\u0645\u062D\u062F\u062F \u063A\u064A\u0631 \u0645\u062A\u0627\u062D");
    if (!body.force) await assertNoConflict(body.doctorId, body.startAt, endAt);
    const appt = await import_prisma.prisma.$transaction(async (tx) => {
      const a = await tx.appointment.create({
        data: { patientId: body.patientId, doctorId: body.doctorId, visitTypeId: body.visitTypeId, startAt: body.startAt, endAt, reason: body.reason, notes: body.notes, branchId: req.ctx.branchId, createdById: req.ctx.userId },
        include
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "appointment.create", entityType: "appointment", entityId: a.id, summary: `\u0645\u0648\u0639\u062F ${a.patient.fullName} \u0645\u0639 ${a.doctor.fullName}`, after: a });
      return a;
    });
    res.status(201).json(appt);
  })
);
appointmentsRouter.put(
  "/:id",
  (0, import_auth.requirePerm)("appointments.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(baseBody.partial(), req.body);
    const before = await import_prisma.prisma.appointment.findUnique({ where: { id: req.params.id } });
    if (!before) throw (0, import_errors.notFound)();
    if (!["SCHEDULED", "CONFIRMED"].includes(before.status)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0645\u0648\u0639\u062F \u0645\u0646\u062A\u0647\u064D \u0623\u0648 \u0645\u0644\u063A\u0649");
    const startAt = body.startAt ?? before.startAt;
    const duration = body.durationMin ?? (before.endAt.getTime() - before.startAt.getTime()) / 6e4;
    const endAt = new Date(startAt.getTime() + duration * 6e4);
    const doctorId = body.doctorId ?? before.doctorId;
    if (!body.force) await assertNoConflict(doctorId, startAt, endAt, before.id);
    const rescheduled = startAt.getTime() !== before.startAt.getTime();
    const appt = await import_prisma.prisma.$transaction(async (tx) => {
      const a = await tx.appointment.update({
        where: { id: before.id },
        data: {
          patientId: body.patientId,
          doctorId,
          visitTypeId: body.visitTypeId,
          startAt,
          endAt,
          reason: body.reason,
          notes: body.notes,
          ...rescheduled && { status: "SCHEDULED" }
        },
        include
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: rescheduled ? "appointment.reschedule" : "appointment.update", entityType: "appointment", entityId: a.id, before, after: a });
      return a;
    });
    res.json(appt);
  })
);
appointmentsRouter.post(
  "/:id/status",
  (0, import_auth.requirePerm)("appointments.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ status: import_zod.z.enum(["SCHEDULED", "CONFIRMED", "CANCELLED", "NO_SHOW"]), reason: (0, import_http.nullableStr)(300) }), req.body);
    const appt = await import_prisma.prisma.$transaction(async (tx) => {
      const a = await tx.appointment.findUnique({ where: { id: req.params.id } });
      if (!a) throw (0, import_errors.notFound)();
      if (["COMPLETED", "ARRIVED"].includes(a.status)) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0631\u064A\u0636 \u062D\u0636\u0631 \u0628\u0627\u0644\u0641\u0639\u0644 \u0644\u0647\u0630\u0627 \u0627\u0644\u0645\u0648\u0639\u062F");
      if (body.status === "CANCELLED" && !body.reason) throw (0, import_errors.badRequest)("\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0633\u0628\u0628 \u0627\u0644\u0625\u0644\u063A\u0627\u0621");
      const u = await tx.appointment.update({ where: { id: a.id }, data: { status: body.status, ...body.status === "CANCELLED" && { cancelReason: body.reason } }, include });
      await (0, import_audit.audit)(tx, req.ctx, { action: "appointment.status", entityType: "appointment", entityId: a.id, before: { status: a.status }, after: { status: body.status, reason: body.reason } });
      return u;
    });
    res.json(appt);
  })
);
appointmentsRouter.post(
  "/:id/check-in",
  (0, import_auth.requirePerm)("queue.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ priority: import_zod.z.nativeEnum(import_client2.Priority).default("NORMAL"), chiefComplaint: (0, import_http.nullableStr)(500) }), req.body ?? {});
    const visit = await import_prisma.prisma.$transaction(async (tx) => {
      const a = await tx.appointment.findUnique({ where: { id: req.params.id }, include: { visit: true } });
      if (!a) throw (0, import_errors.notFound)();
      if (a.visit) throw (0, import_errors.badRequest)("\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u062D\u0636\u0648\u0631 \u0647\u0630\u0627 \u0627\u0644\u0645\u0648\u0639\u062F \u0645\u0633\u0628\u0642\u0627\u064B");
      if (!["SCHEDULED", "CONFIRMED"].includes(a.status)) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0648\u0639\u062F \u0645\u0644\u063A\u0649 \u0623\u0648 \u0645\u0646\u062A\u0647\u064D");
      return (0, import_service.createVisit)(tx, req.ctx, {
        patientId: a.patientId,
        doctorId: a.doctorId,
        visitTypeId: a.visitTypeId,
        appointmentId: a.id,
        priority: body.priority,
        chiefComplaint: body.chiefComplaint ?? a.reason
      });
    });
    res.status(201).json(visit);
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  appointmentsRouter
});
