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
  visitsRouter: () => visitsRouter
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
var import_dates2 = require("../../lib/dates");
var import_context = require("../../auth/context");
var import_stateMachine = require("./stateMachine");
var import_service = require("./service");
var import_coverage = require("../insurance/coverage");
const visitsRouter = (0, import_express.Router)();
const createBody = import_zod.z.object({
  patientId: import_zod.z.string().uuid(),
  doctorId: import_zod.z.string().uuid().nullable().optional(),
  visitTypeId: import_zod.z.string().uuid().nullable().optional(),
  priority: import_zod.z.nativeEnum(import_client.Priority).default("NORMAL"),
  chiefComplaint: (0, import_http.nullableStr)(500),
  notes: (0, import_http.nullableStr)(1e3),
  appointmentId: import_zod.z.string().uuid().nullable().optional(),
  allowDuplicate: import_zod.z.boolean().optional(),
  payerType: import_zod.z.enum(["SELF_PAY", "INSURANCE"]).optional(),
  patientInsuranceId: import_zod.z.string().uuid().nullable().optional()
});
visitsRouter.post(
  "/",
  (0, import_auth.requirePerm)("queue.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(createBody, req.body);
    const visit = await import_prisma.prisma.$transaction((tx) => (0, import_service.createVisit)(tx, req.ctx, body));
    res.status(201).json(visit);
  })
);
visitsRouter.post(
  "/direct",
  (0, import_auth.requireAnyPerm)("queue.manage", "consultation.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({
        patientId: import_zod.z.string().uuid(),
        doctorId: import_zod.z.string().uuid().nullable().optional(),
        visitTypeId: import_zod.z.string().uuid().nullable().optional(),
        chiefComplaint: (0, import_http.nullableStr)(500),
        notes: (0, import_http.nullableStr)(1e3),
        visitedAt: import_http.optionalDate,
        payerType: import_zod.z.enum(["SELF_PAY", "INSURANCE"]).optional(),
        patientInsuranceId: import_zod.z.string().uuid().nullable().optional()
      }),
      req.body
    );
    const visit = await import_prisma.prisma.$transaction((tx) => (0, import_service.createDirectVisit)(tx, req.ctx, body));
    res.status(201).json(visit);
  })
);
visitsRouter.get(
  "/queue",
  (0, import_auth.requirePerm)("queue.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(
      import_zod.z.object({
        date: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        doctorId: import_zod.z.string().uuid().optional(),
        status: import_zod.z.union([import_zod.z.nativeEnum(import_client.VisitStatus), import_zod.z.literal("ACTIVE"), import_zod.z.literal("ALL")]).default("ALL")
      }),
      req.query
    );
    let doctorId = q.doctorId;
    if (!(0, import_context.can)(req.ctx, "queue.view_all")) doctorId = req.ctx.userId;
    const where = {
      queueDate: (0, import_dates.dateOnly)(q.date ?? /* @__PURE__ */ new Date()),
      isDirect: false,
      ...req.ctx.branchId && { branchId: req.ctx.branchId },
      ...doctorId && ((0, import_context.can)(req.ctx, "queue.view_all") ? { doctorId } : { OR: [{ doctorId }, { doctorId: null }] }),
      ...q.status === "ACTIVE" ? { status: { in: import_stateMachine.ACTIVE_STATUSES } } : q.status !== "ALL" ? { status: q.status } : {}
    };
    const visits = await import_prisma.prisma.visit.findMany({
      where,
      orderBy: [{ queuePosition: "asc" }],
      select: {
        id: true,
        visitNumber: true,
        queueNumber: true,
        queuePosition: true,
        status: true,
        priority: true,
        arrivedAt: true,
        calledAt: true,
        nurseStartedAt: true,
        doctorStartedAt: true,
        completedAt: true,
        cancelReason: true,
        chiefComplaint: true,
        notes: true,
        appointmentId: true,
        payerType: true,
        patientInsurance: { select: { id: true, memberId: true, company: { select: { nameAr: true } } } },
        patient: { select: { id: true, fullName: true, phone: true, fileNumber: true, gender: true, dateOfBirth: true } },
        doctor: { select: { id: true, fullName: true } },
        visitType: { select: { id: true, name: true, color: true } },
        _count: { select: { vitalSigns: true, labOrders: true, invoices: true } },
        invoices: { where: { status: { not: "CANCELLED" } }, select: { id: true, status: true, balance: true, total: true } }
      }
    });
    const items = visits.map((v) => ({ ...v, patient: { ...v.patient, age: (0, import_dates2.ageFrom)(v.patient.dateOfBirth) } }));
    const counts = await import_prisma.prisma.visit.groupBy({ by: ["status"], where: { ...where, status: void 0 }, _count: true });
    const direct = await import_prisma.prisma.visit.findMany({
      where: { ...where, isDirect: true, status: { in: import_stateMachine.ACTIVE_STATUSES } },
      orderBy: { arrivedAt: "desc" },
      select: {
        id: true,
        visitNumber: true,
        status: true,
        arrivedAt: true,
        patient: { select: { id: true, fullName: true, phone: true } },
        doctor: { select: { id: true, fullName: true } },
        invoices: { where: { status: { not: "CANCELLED" } }, select: { id: true, status: true, balance: true } }
      }
    });
    res.json({ items, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])), direct });
  })
);
visitsRouter.get(
  "/",
  (0, import_auth.requireAnyPerm)("queue.view", "patients.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional(), doctorId: import_zod.z.string().uuid().optional(), status: import_zod.z.nativeEnum(import_client.VisitStatus).optional(), patientId: import_zod.z.string().uuid().optional() }), req.query);
    const { from, to } = (0, import_dates.rangeFromQuery)(q.from, q.to ?? q.from);
    const where = {
      ...q.patientId ? { patientId: q.patientId } : { arrivedAt: { gte: from, lte: to } },
      ...q.doctorId && { doctorId: q.doctorId },
      ...q.status && { status: q.status },
      ...q.q && { OR: [{ visitNumber: { contains: q.q } }, { patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { patient: { phone: { contains: q.q } } }] }
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.visit.findMany({
        where,
        orderBy: { arrivedAt: "desc" },
        ...(0, import_http.paginate)(q),
        select: {
          id: true,
          visitNumber: true,
          status: true,
          priority: true,
          arrivedAt: true,
          completedAt: true,
          queueNumber: true,
          patient: { select: { id: true, fullName: true, phone: true, fileNumber: true } },
          doctor: { select: { id: true, fullName: true } },
          visitType: { select: { name: true } }
        }
      }),
      import_prisma.prisma.visit.count({ where })
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
visitsRouter.get(
  "/:id",
  (0, import_auth.requireAnyPerm)("queue.view", "patients.view", "medical.view"),
  (0, import_http.ah)(async (req, res) => {
    const medical = (0, import_context.can)(req.ctx, "medical.view");
    const visit = await import_prisma.prisma.visit.findUnique({
      where: { id: req.params.id },
      include: {
        patient: {
          include: medical ? { allergies: true, histories: { where: { isActive: true } }, medications: { where: { isActive: true } } } : void 0
        },
        doctor: { select: { id: true, fullName: true, specialty: true } },
        visitType: true,
        appointment: { select: { id: true, startAt: true } },
        statusLogs: { orderBy: { createdAt: "asc" } },
        invoices: { select: { id: true, invoiceNumber: true, status: true, total: true, balance: true, payerType: true, insuranceShare: true, patientShare: true } },
        patientInsurance: { include: { company: { select: { id: true, nameAr: true } }, contract: { select: { id: true, name: true, coveragePercent: true } } } },
        authorizations: { orderBy: { requestedAt: "desc" }, include: { service: { select: { name: true } } } },
        ...medical && {
          vitalSigns: { orderBy: { recordedAt: "desc" } },
          nursingNotes: { orderBy: { performedAt: "desc" }, include: { services: { include: { service: { select: { id: true, name: true } } } } } },
          consultation: true,
          diagnoses: { where: { deletedAt: null }, orderBy: { createdAt: "asc" } },
          prescriptions: { include: { items: { orderBy: { sortOrder: "asc" } } }, orderBy: { createdAt: "desc" } },
          labOrders: { include: { items: { include: { results: true } } }, orderBy: { requestedAt: "desc" } },
          medicalReports: { orderBy: { createdAt: "desc" } },
          attachments: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } }
        }
      }
    });
    if (!visit) throw (0, import_errors.notFound)("\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    if (!medical) visit.chiefComplaint = void 0;
    const userIds = [...new Set(visit.statusLogs.map((l) => l.userId).filter(Boolean))];
    const users = await import_prisma.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
    res.json({ ...visit, patient: { ...visit.patient, age: (0, import_dates2.ageFrom)(visit.patient.dateOfBirth) }, userNames: Object.fromEntries(users.map((u) => [u.id, u.fullName])), canViewMedical: medical });
  })
);
visitsRouter.put(
  "/:id/payer",
  (0, import_auth.requirePerm)("insurance.update"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ payerType: import_zod.z.enum(["SELF_PAY", "INSURANCE"]), patientInsuranceId: import_zod.z.string().uuid().nullable().optional() }), req.body);
    const updated = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.visit.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      const issued = await tx.invoice.count({ where: { visitId: before.id, status: { notIn: ["DRAFT", "CANCELLED"] } } });
      if (issued) throw (0, import_errors.badRequest)("\u0635\u062F\u0631\u062A \u0641\u0627\u062A\u0648\u0631\u0629 \u0644\u0647\u0630\u0647 \u0627\u0644\u0632\u064A\u0627\u0631\u0629. \u0623\u0644\u063A\u0650 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0623\u0648\u0644\u0627\u064B \u0644\u062A\u063A\u064A\u064A\u0631 \u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639");
      const payer = await (0, import_coverage.resolveVisitPayer)(tx, before.patientId, body);
      const v = await tx.visit.update({ where: { id: before.id }, data: payer });
      await (0, import_audit.audit)(tx, req.ctx, {
        action: "visit.payer",
        entityType: "visit",
        entityId: v.id,
        summary: `\u062A\u063A\u064A\u064A\u0631 \u0627\u0644\u062F\u0627\u0641\u0639 \u0644\u0644\u0632\u064A\u0627\u0631\u0629 ${v.visitNumber} \u0625\u0644\u0649 ${payer.payerType === "INSURANCE" ? "\u0627\u0644\u062A\u0623\u0645\u064A\u0646" : "\u0646\u0642\u062F\u064A"}`,
        before: { payerType: before.payerType, patientInsuranceId: before.patientInsuranceId },
        after: payer
      });
      return v;
    });
    res.json(updated);
  })
);
visitsRouter.put(
  "/:id",
  (0, import_auth.requirePerm)("queue.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(createBody.pick({ doctorId: true, visitTypeId: true, priority: true, chiefComplaint: true, notes: true }).partial(), req.body);
    const updated = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.visit.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      if (body.doctorId) {
        const doc = await tx.user.findFirst({ where: { id: body.doctorId, staffType: "DOCTOR", isActive: true, deletedAt: null } });
        if (!doc) throw (0, import_errors.badRequest)("\u0627\u0644\u0637\u0628\u064A\u0628 \u0627\u0644\u0645\u062D\u062F\u062F \u063A\u064A\u0631 \u0645\u062A\u0627\u062D");
      }
      const data = { ...body };
      if (body.priority && body.priority !== before.priority && before.status === "WAITING") {
        data.queuePosition = await (0, import_service.positionFor)(tx, before.queueDate, before.branchId, body.priority, before.id);
      }
      const v = await tx.visit.update({ where: { id: before.id }, data });
      await (0, import_audit.audit)(tx, req.ctx, { action: "visit.update", entityType: "visit", entityId: v.id, before, after: v });
      return v;
    });
    res.json(updated);
  })
);
visitsRouter.post(
  "/:id/status",
  (0, import_auth.requirePerm)("queue.view"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ status: import_zod.z.nativeEnum(import_client.VisitStatus), note: (0, import_http.nullableStr)(500) }), req.body);
    const v = await import_prisma.prisma.$transaction((tx) => (0, import_service.changeVisitStatus)(tx, req.ctx, req.params.id, body.status, body.note));
    res.json(v);
  })
);
visitsRouter.post(
  "/:id/move",
  (0, import_auth.requirePerm)("queue.reorder"),
  (0, import_http.ah)(async (req, res) => {
    const { direction } = (0, import_validate.parse)(import_zod.z.object({ direction: import_zod.z.enum(["up", "down", "top"]) }), req.body);
    await import_prisma.prisma.$transaction(async (tx) => {
      const v = await tx.visit.findUnique({ where: { id: req.params.id } });
      if (!v) throw (0, import_errors.notFound)();
      if (!import_stateMachine.ACTIVE_STATUSES.includes(v.status)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u062D\u0631\u064A\u0643 \u0632\u064A\u0627\u0631\u0629 \u0645\u0646\u062A\u0647\u064A\u0629");
      if (v.isDirect) throw (0, import_errors.badRequest)("\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0627\u0644\u0645\u0628\u0627\u0634\u0631\u0629 \u0644\u064A\u0633\u062A \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0627\u0646\u062A\u0638\u0627\u0631");
      const list = await tx.visit.findMany({
        where: { queueDate: v.queueDate, branchId: v.branchId, isDirect: false, status: { in: import_stateMachine.ACTIVE_STATUSES } },
        orderBy: { queuePosition: "asc" },
        select: { id: true, queuePosition: true }
      });
      const i = list.findIndex((x) => x.id === v.id);
      if (direction === "top") {
        if (i > 0) await tx.visit.update({ where: { id: v.id }, data: { queuePosition: (list[0].queuePosition ?? 0) - 1e3 } });
      } else {
        const j = direction === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= list.length) return;
        await tx.visit.update({ where: { id: v.id }, data: { queuePosition: list[j].queuePosition } });
        await tx.visit.update({ where: { id: list[j].id }, data: { queuePosition: list[i].queuePosition } });
      }
      await (0, import_audit.audit)(tx, req.ctx, { action: "visit.reorder", entityType: "visit", entityId: v.id, summary: `\u062A\u062D\u0631\u064A\u0643 ${v.visitNumber} (${direction})` });
    });
    res.json({ ok: true });
  })
);
visitsRouter.post(
  "/:id/finish",
  (0, import_auth.requirePerm)("consultation.manage"),
  (0, import_http.ah)(async (req, res) => {
    const v = await import_prisma.prisma.$transaction(async (tx) => {
      const visit = await tx.visit.findUnique({ where: { id: req.params.id }, include: { diagnoses: { where: { deletedAt: null } } } });
      if (!visit) throw (0, import_errors.notFound)();
      if (visit.doctorId && visit.doctorId !== req.ctx.userId && !(0, import_context.can)(req.ctx, "queue.view_all")) throw (0, import_errors.forbidden)("\u0647\u0630\u0647 \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0644\u064A\u0633\u062A \u0636\u0645\u0646 \u0642\u0627\u0626\u0645\u062A\u0643");
      if (!visit.diagnoses.length) throw (0, import_errors.badRequest)("\u064A\u0631\u062C\u0649 \u0625\u0636\u0627\u0641\u0629 \u062A\u0634\u062E\u064A\u0635 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0642\u0628\u0644 \u0625\u0646\u0647\u0627\u0621 \u0627\u0644\u0632\u064A\u0627\u0631\u0629");
      if (["WAITING_PAYMENT", "COMPLETED"].includes(visit.status)) return visit;
      return (0, import_service.changeVisitStatus)(tx, req.ctx, visit.id, "WAITING_PAYMENT", "\u0625\u0646\u0647\u0627\u0621 \u0627\u0644\u0643\u0634\u0641", { system: true });
    });
    res.json(v);
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  visitsRouter
});
