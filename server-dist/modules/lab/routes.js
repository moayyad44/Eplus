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
  labRouter: () => labRouter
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
var import_counters = require("../../lib/counters");
var import_notify = require("../../lib/notify");
var import_dates = require("../../lib/dates");
var import_context = require("../../auth/context");
var import_readFile = require("./readFile");
var import_link = require("../accounting/link");
const labRouter = (0, import_express.Router)();
labRouter.use(import_readFile.labFileRouter);
const orderInclude = {
  patient: { select: { id: true, fullName: true, fileNumber: true, phone: true, gender: true, dateOfBirth: true } },
  doctor: { select: { id: true, fullName: true } },
  visit: { select: { id: true, visitNumber: true } },
  items: { include: { results: { orderBy: { enteredAt: "asc" } }, labTest: { select: { code: true, unit: true, referenceRange: true, parameters: true, sampleType: true, category: true } } } }
};
labRouter.post(
  "/orders",
  (0, import_auth.requirePerm)("lab.order"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({
        visitId: import_zod.z.string().uuid().nullable().optional(),
        patientId: import_zod.z.string().uuid(),
        testIds: import_zod.z.array(import_zod.z.string().uuid()).min(1, "\u0627\u062E\u062A\u0631 \u062A\u062D\u0644\u064A\u0644\u0627\u064B \u0648\u0627\u062D\u062F\u0627\u064B \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644").max(50),
        priority: import_zod.z.nativeEnum(import_client.Priority).default("NORMAL"),
        clinicalNotes: (0, import_http.nullableStr)(1e3)
      }),
      req.body
    );
    const order = await import_prisma.prisma.$transaction(async (tx) => {
      const patient = await tx.patient.findFirst({ where: { id: body.patientId, deletedAt: null } });
      if (!patient) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      if (body.visitId) {
        const v = await tx.visit.findUnique({ where: { id: body.visitId } });
        if (!v || v.patientId !== patient.id) throw (0, import_errors.badRequest)("\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0644\u0627 \u062A\u062E\u0635 \u0647\u0630\u0627 \u0627\u0644\u0645\u0631\u064A\u0636");
      }
      const tests = await tx.labTest.findMany({ where: { id: { in: body.testIds }, isActive: true } });
      if (tests.length !== new Set(body.testIds).size) throw (0, import_errors.badRequest)("\u0628\u0639\u0636 \u0627\u0644\u062A\u062D\u0627\u0644\u064A\u0644 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u0629");
      const n = await (0, import_counters.nextCounter)(tx, "lab_order");
      const created = await tx.labOrder.create({
        data: {
          orderNumber: `LAB-${(0, import_counters.pad)(n, 6)}`,
          visitId: body.visitId ?? null,
          patientId: patient.id,
          doctorId: req.ctx.userId,
          priority: body.priority,
          clinicalNotes: body.clinicalNotes,
          items: { create: tests.map((t) => ({ labTestId: t.id, testName: t.name, labCost: t.labCost })) }
        },
        include: orderInclude
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "lab_order.create", entityType: "lab_order", entityId: created.id, summary: `${created.orderNumber}: ${tests.map((t) => t.name).join("\u060C ")}` });
      await (0, import_notify.notifyPermission)("lab.process", {
        type: "LAB_REQUESTED",
        title: `\u0637\u0644\u0628 \u062A\u062D\u0644\u064A\u0644 \u062C\u062F\u064A\u062F ${created.orderNumber}`,
        body: `${patient.fullName} \u2014 ${tests.map((t) => t.name).join("\u060C ")}`,
        link: `/lab/${created.id}`
      }, tx, req.ctx.userId);
      return created;
    });
    res.status(201).json(order);
  })
);
labRouter.get(
  "/orders",
  (0, import_auth.requirePerm)("lab.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(
      import_http.pageQuery.extend({ status: import_zod.z.union([import_zod.z.nativeEnum(import_client.LabOrderStatus), import_zod.z.literal("PENDING")]).optional(), patientId: import_zod.z.string().uuid().optional(), from: import_zod.z.string().optional(), to: import_zod.z.string().optional(), mine: import_zod.z.enum(["true", "false"]).optional() }),
      req.query
    );
    const where = {
      ...q.status === "PENDING" ? { status: { in: ["REQUESTED", "SAMPLE_COLLECTED", "PROCESSING"] } } : q.status ? { status: q.status } : {},
      ...q.patientId && { patientId: q.patientId },
      ...q.mine === "true" && { doctorId: req.ctx.userId },
      ...q.from && { requestedAt: (({ from, to }) => ({ gte: from, lte: to }))((0, import_dates.rangeFromQuery)(q.from, q.to)) },
      ...q.q && { OR: [{ orderNumber: { contains: q.q, mode: "insensitive" } }, { patient: { fullName: { contains: q.q, mode: "insensitive" } } }, { patient: { phone: { contains: q.q } } }] }
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.labOrder.findMany({
        where,
        ...(0, import_http.paginate)(q),
        orderBy: [{ requestedAt: "desc" }],
        include: { patient: { select: { id: true, fullName: true, fileNumber: true, phone: true } }, doctor: { select: { fullName: true } }, items: { select: { id: true, testName: true, _count: { select: { results: true } } } } }
      }),
      import_prisma.prisma.labOrder.count({ where })
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
labRouter.get(
  "/orders/:id",
  (0, import_auth.requirePerm)("lab.view"),
  (0, import_http.ah)(async (req, res) => {
    const o = await import_prisma.prisma.labOrder.findUnique({ where: { id: req.params.id }, include: { ...orderInclude, attachments: { where: { deletedAt: null } } } });
    if (!o) throw (0, import_errors.notFound)();
    res.json({ ...o, patient: { ...o.patient, age: (0, import_dates.ageFrom)(o.patient.dateOfBirth) } });
  })
);
const NEXT = {
  REQUESTED: ["SAMPLE_COLLECTED", "PROCESSING", "CANCELLED"],
  SAMPLE_COLLECTED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["CANCELLED"],
  COMPLETED: [],
  CANCELLED: []
};
labRouter.post(
  "/orders/:id/status",
  (0, import_auth.requirePerm)("lab.view"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ status: import_zod.z.enum(["SAMPLE_COLLECTED", "PROCESSING", "CANCELLED"]), reason: (0, import_http.nullableStr)(300) }), req.body);
    const updated = await import_prisma.prisma.$transaction(async (tx) => {
      const o = await tx.labOrder.findUnique({ where: { id: req.params.id } });
      if (!o) throw (0, import_errors.notFound)();
      const canCancelOwn = body.status === "CANCELLED" && o.doctorId === req.ctx.userId && (0, import_context.can)(req.ctx, "lab.order");
      if (!(0, import_context.can)(req.ctx, "lab.process") && !canCancelOwn) throw (0, import_errors.forbidden)();
      if (!NEXT[o.status].includes(body.status)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u063A\u064A\u064A\u0631 \u062D\u0627\u0644\u0629 \u0627\u0644\u0637\u0644\u0628 \u0625\u0644\u0649 \u0647\u0630\u0647 \u0627\u0644\u062D\u0627\u0644\u0629");
      if (body.status === "CANCELLED" && !body.reason) throw (0, import_errors.badRequest)("\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0633\u0628\u0628 \u0627\u0644\u0625\u0644\u063A\u0627\u0621");
      const u = await tx.labOrder.update({
        where: { id: o.id },
        data: {
          status: body.status,
          ...body.status === "SAMPLE_COLLECTED" && { collectedAt: /* @__PURE__ */ new Date() },
          ...body.status === "PROCESSING" && !o.collectedAt && { collectedAt: /* @__PURE__ */ new Date() },
          ...body.status === "CANCELLED" && { cancelledAt: /* @__PURE__ */ new Date(), cancelReason: body.reason }
        }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "lab_order.status", entityType: "lab_order", entityId: o.id, summary: `${o.orderNumber}: ${o.status} \u2192 ${body.status}`, before: { status: o.status }, after: { status: body.status, reason: body.reason } });
      if (u.collectedAt) await (0, import_link.enqueue)(tx, "lab-order", o.id);
      return u;
    });
    res.json(updated);
  })
);
labRouter.put(
  "/orders/:id/results",
  (0, import_auth.requirePerm)("lab.process"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({
        complete: import_zod.z.boolean().default(false),
        items: import_zod.z.array(
          import_zod.z.object({
            itemId: import_zod.z.string().uuid(),
            notes: (0, import_http.nullableStr)(500),
            results: import_zod.z.array(
              import_zod.z.object({
                parameterName: import_zod.z.string().trim().min(1).max(80),
                value: import_zod.z.string().trim().min(1, "\u0623\u062F\u062E\u0644 \u0627\u0644\u0646\u062A\u064A\u062C\u0629").max(200),
                unit: (0, import_http.nullableStr)(30),
                referenceRange: (0, import_http.nullableStr)(120),
                flag: import_zod.z.nativeEnum(import_client.ResultFlag).nullable().optional(),
                notes: (0, import_http.nullableStr)(500)
              })
            ).max(60)
          })
        ).min(1)
      }),
      req.body
    );
    const order = await import_prisma.prisma.$transaction(async (tx) => {
      const o = await tx.labOrder.findUnique({ where: { id: req.params.id }, include: { items: { include: { results: true } }, patient: { select: { fullName: true } } } });
      if (!o) throw (0, import_errors.notFound)();
      if (o.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0627\u0644\u0637\u0644\u0628 \u0645\u0644\u063A\u0649");
      const itemIds = new Set(o.items.map((i) => i.id));
      for (const it of body.items) if (!itemIds.has(it.itemId)) throw (0, import_errors.badRequest)("\u0628\u0646\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0637\u0644\u0628");
      for (const it of body.items) {
        await tx.labResult.deleteMany({ where: { labOrderItemId: it.itemId } });
        if (it.results.length) await tx.labResult.createMany({ data: it.results.map((r) => ({ ...r, labOrderItemId: it.itemId, enteredById: req.ctx.userId })) });
        await tx.labOrderItem.update({ where: { id: it.itemId }, data: { notes: it.notes } });
      }
      if (body.complete) {
        const counts = await tx.labResult.groupBy({ by: ["labOrderItemId"], where: { labOrderItemId: { in: [...itemIds] } }, _count: true });
        if (counts.length < itemIds.size) throw (0, import_errors.badRequest)("\u0623\u062F\u062E\u0644 \u0646\u062A\u0627\u0626\u062C \u062C\u0645\u064A\u0639 \u0627\u0644\u062A\u062D\u0627\u0644\u064A\u0644 \u0642\u0628\u0644 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F");
      }
      const wasCompleted = o.status === "COMPLETED";
      const status = body.complete || wasCompleted ? "COMPLETED" : "PROCESSING";
      await tx.labOrder.update({
        where: { id: o.id },
        data: { status, ...status === "COMPLETED" && !o.completedAt && { completedAt: /* @__PURE__ */ new Date() }, ...!o.collectedAt && { collectedAt: /* @__PURE__ */ new Date() } }
      });
      if (!o.collectedAt) await (0, import_link.enqueue)(tx, "lab-order", o.id);
      await (0, import_audit.audit)(tx, req.ctx, {
        action: wasCompleted ? "lab_result.amend" : "lab_result.enter",
        entityType: "lab_order",
        entityId: o.id,
        summary: `\u0646\u062A\u0627\u0626\u062C ${o.orderNumber}`,
        before: { results: o.items.flatMap((i) => i.results.map((r) => ({ item: i.testName, p: r.parameterName, v: r.value }))) },
        after: { results: body.items.flatMap((i) => i.results.map((r) => ({ item: o.items.find((x) => x.id === i.itemId)?.testName, p: r.parameterName, v: r.value }))) }
      });
      if (status === "COMPLETED") {
        await (0, import_notify.notifyUsers)([o.doctorId], {
          type: "LAB_RESULT_READY",
          title: `${wasCompleted ? "\u062A\u0639\u062F\u064A\u0644" : "\u0646\u062A\u064A\u062C\u0629"} \u062A\u062D\u0644\u064A\u0644 \u062C\u0627\u0647\u0632\u0629 ${o.orderNumber}`,
          body: o.patient.fullName,
          link: `/lab/${o.id}`,
          dedupeKey: wasCompleted ? void 0 : `lab-ready:${o.id}`
        }, tx);
      }
      return tx.labOrder.findUniqueOrThrow({ where: { id: o.id }, include: orderInclude });
    });
    res.json(order);
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  labRouter
});
