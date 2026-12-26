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
  clinicalRouter: () => clinicalRouter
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
var import_settings = require("../../lib/settings");
const clinicalRouter = (0, import_express.Router)();
async function loadVisit(tx, id, { editable = true } = {}) {
  const v = await tx.visit.findUnique({ where: { id }, select: { id: true, patientId: true, doctorId: true, status: true, visitNumber: true } });
  if (!v) throw (0, import_errors.notFound)("\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  if (editable && ["CANCELLED", "NO_SHOW"].includes(v.status)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0644\u062A\u0639\u062F\u064A\u0644 \u0639\u0644\u0649 \u0632\u064A\u0627\u0631\u0629 \u0645\u0644\u063A\u0627\u0629");
  return v;
}
const intIn = (min, max, label) => import_zod.z.preprocess((v) => v === "" || v === null ? void 0 : v, import_zod.z.coerce.number().int().min(min, `${label} \u063A\u064A\u0631 \u0645\u0646\u0637\u0642\u064A`).max(max, `${label} \u063A\u064A\u0631 \u0645\u0646\u0637\u0642\u064A`).optional());
const decIn = (min, max, label) => import_zod.z.preprocess((v) => v === "" || v === null ? void 0 : v, import_zod.z.coerce.number().min(min, `${label} \u063A\u064A\u0631 \u0645\u0646\u0637\u0642\u064A`).max(max, `${label} \u063A\u064A\u0631 \u0645\u0646\u0637\u0642\u064A`).optional());
const vitalsBody = import_zod.z.object({
  bpSystolic: intIn(40, 300, "\u0627\u0644\u0636\u063A\u0637 \u0627\u0644\u0627\u0646\u0642\u0628\u0627\u0636\u064A"),
  bpDiastolic: intIn(20, 200, "\u0627\u0644\u0636\u063A\u0637 \u0627\u0644\u0627\u0646\u0628\u0633\u0627\u0637\u064A"),
  heartRate: intIn(20, 250, "\u0627\u0644\u0646\u0628\u0636"),
  temperature: decIn(30, 45, "\u0627\u0644\u062D\u0631\u0627\u0631\u0629"),
  oxygenSaturation: intIn(40, 100, "\u0646\u0633\u0628\u0629 \u0627\u0644\u0623\u0643\u0633\u062C\u064A\u0646"),
  respiratoryRate: intIn(4, 80, "\u0645\u0639\u062F\u0644 \u0627\u0644\u062A\u0646\u0641\u0633"),
  weightKg: decIn(0.3, 400, "\u0627\u0644\u0648\u0632\u0646"),
  heightCm: decIn(20, 250, "\u0627\u0644\u0637\u0648\u0644"),
  bloodGlucose: intIn(10, 1e3, "\u0627\u0644\u0633\u0643\u0631"),
  painScore: intIn(0, 10, "\u062F\u0631\u062C\u0629 \u0627\u0644\u0623\u0644\u0645"),
  notes: (0, import_http.nullableStr)(1e3)
}).refine((v) => Object.entries(v).some(([k, x]) => k !== "notes" && x !== void 0), "\u0623\u062F\u062E\u0644 \u0642\u0631\u0627\u0621\u0629 \u0648\u0627\u062D\u062F\u0629 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644").refine((v) => !(v.bpSystolic && v.bpDiastolic) || v.bpSystolic > v.bpDiastolic, { message: "\u0627\u0644\u0636\u063A\u0637 \u0627\u0644\u0627\u0646\u0642\u0628\u0627\u0636\u064A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0623\u0639\u0644\u0649 \u0645\u0646 \u0627\u0644\u0627\u0646\u0628\u0633\u0627\u0637\u064A", path: ["bpDiastolic"] });
clinicalRouter.post(
  "/visits/:id/vitals",
  (0, import_auth.requirePerm)("vitals.record"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(vitalsBody, req.body);
    const bmi = body.weightKg && body.heightCm ? Math.round(body.weightKg / (body.heightCm / 100) ** 2 * 10) / 10 : void 0;
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const v = await loadVisit(tx, req.params.id);
      const created = await tx.vitalSigns.create({ data: { ...body, bmi, visitId: v.id, patientId: v.patientId, recordedById: req.ctx.userId } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "vitals.create", entityType: "visit", entityId: v.id, summary: `\u062A\u0633\u062C\u064A\u0644 \u0639\u0644\u0627\u0645\u0627\u062A \u062D\u064A\u0648\u064A\u0629 ${v.visitNumber}`, after: created });
      return created;
    });
    res.status(201).json(row);
  })
);
clinicalRouter.post(
  "/visits/:id/nursing-notes",
  (0, import_auth.requirePerm)("nursing.record"),
  (0, import_http.ah)(async (req, res) => {
    const svc = import_zod.z.array(import_zod.z.object({ serviceId: import_zod.z.string().uuid(), quantity: import_zod.z.coerce.number().positive().max(100).default(1) })).max(15);
    const one = import_zod.z.object({ procedure: import_zod.z.string().trim().min(2).max(200), services: svc.optional() });
    const body = (0, import_validate.parse)(import_zod.z.object({ procedure: import_zod.z.string().optional(), services: svc.optional(), procedures: import_zod.z.array(one).min(1).max(30).optional(), notes: (0, import_http.nullableStr)(2e3) }), req.body);
    const list = body.procedures ?? [(0, import_validate.parse)(one, { procedure: body.procedure, services: body.services })];
    const { nursingProcedures } = await (0, import_settings.getSetting)("medical");
    const rows = await import_prisma.prisma.$transaction(async (tx) => {
      const v = await loadVisit(tx, req.params.id);
      const out = [];
      for (const p of list) {
        const services = p.services ?? nursingProcedures.find((x) => x.name === p.procedure)?.services ?? [];
        for (const s of services) if (!await tx.service.findFirst({ where: { id: s.serviceId, isActive: true, deletedAt: null } })) throw (0, import_errors.badRequest)(`\u0625\u062D\u062F\u0649 \u0627\u0644\u062E\u062F\u0645\u0627\u062A \u0627\u0644\u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0640\xAB${p.procedure}\xBB \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u0629`);
        const created = await tx.nursingNote.create({
          data: { procedure: p.procedure, notes: body.notes ?? null, visitId: v.id, performedById: req.ctx.userId, services: { create: services.map((s) => ({ serviceId: s.serviceId, quantity: s.quantity })) } },
          include: { services: { include: { service: { select: { id: true, name: true } } } } }
        });
        await (0, import_audit.audit)(tx, req.ctx, { action: "nursing_note.create", entityType: "visit", entityId: v.id, summary: p.procedure, after: created });
        out.push(created);
      }
      return out;
    });
    res.status(201).json(body.procedures ? rows : rows[0]);
  })
);
clinicalRouter.post(
  "/nursing-notes/:id/sync-services",
  (0, import_auth.requirePerm)("nursing.record"),
  (0, import_http.ah)(async (req, res) => {
    const { nursingProcedures } = await (0, import_settings.getSetting)("medical");
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const n = await tx.nursingNote.findUnique({ where: { id: req.params.id }, include: { services: true } });
      if (!n) throw (0, import_errors.notFound)();
      const v = await loadVisit(tx, n.visitId);
      const preset = nursingProcedures.find((x) => x.name === n.procedure);
      if (!preset) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0627\u0644\u0625\u062C\u0631\u0627\u0621 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0625\u062C\u0631\u0627\u0621\u0627\u062A");
      for (const s of preset.services) if (!await tx.service.findFirst({ where: { id: s.serviceId, isActive: true, deletedAt: null } })) throw (0, import_errors.badRequest)(`\u0625\u062D\u062F\u0649 \u0627\u0644\u062E\u062F\u0645\u0627\u062A \u0627\u0644\u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0640\xAB${n.procedure}\xBB \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u0629`);
      await tx.nursingNoteService.deleteMany({ where: { noteId: n.id } });
      const updated = await tx.nursingNote.update({
        where: { id: n.id },
        data: { services: { create: preset.services.map((s) => ({ serviceId: s.serviceId, quantity: s.quantity })) } },
        include: { services: { include: { service: { select: { id: true, name: true } } } } }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "nursing_note.sync_services", entityType: "visit", entityId: v.id, summary: `\u062A\u062D\u062F\u064A\u062B \u062E\u062F\u0645\u0627\u062A \xAB${n.procedure}\xBB \u062D\u0633\u0628 \u0627\u0644\u0642\u0627\u0626\u0645\u0629`, before: n.services, after: updated.services });
      return updated;
    });
    res.json(row);
  })
);
clinicalRouter.delete(
  "/nursing-notes/:id",
  (0, import_auth.requirePerm)("nursing.record"),
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.$transaction(async (tx) => {
      const n = await tx.nursingNote.findUnique({ where: { id: req.params.id } });
      if (!n) throw (0, import_errors.notFound)();
      const v = await loadVisit(tx, n.visitId);
      await tx.nursingNote.delete({ where: { id: n.id } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "nursing_note.delete", entityType: "visit", entityId: v.id, summary: n.procedure, before: n });
    });
    res.json({ ok: true });
  })
);
clinicalRouter.put(
  "/visits/:id/consultation",
  (0, import_auth.requirePerm)("consultation.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({
        chiefComplaint: (0, import_http.nullableStr)(1e3),
        presentIllness: (0, import_http.nullableStr)(5e3),
        examination: (0, import_http.nullableStr)(5e3),
        clinicalNotes: (0, import_http.nullableStr)(1e4),
        treatmentPlan: (0, import_http.nullableStr)(5e3),
        followUpDate: import_http.optionalDate
      }),
      req.body
    );
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const v = await loadVisit(tx, req.params.id);
      const before = await tx.consultation.findUnique({ where: { visitId: v.id } });
      const saved = await tx.consultation.upsert({
        where: { visitId: v.id },
        create: { ...body, visitId: v.id, doctorId: req.ctx.userId },
        update: body
      });
      if (!v.doctorId && req.ctx.staffType === "DOCTOR") await tx.visit.update({ where: { id: v.id }, data: { doctorId: req.ctx.userId } });
      if (body.chiefComplaint) await tx.visit.update({ where: { id: v.id }, data: { chiefComplaint: body.chiefComplaint } });
      await (0, import_audit.audit)(tx, req.ctx, { action: before ? "consultation.update" : "consultation.create", entityType: "visit", entityId: v.id, summary: `\u0627\u0644\u0643\u0634\u0641 \u0627\u0644\u0637\u0628\u064A ${v.visitNumber}`, before, after: saved });
      return saved;
    });
    res.json(row);
  })
);
clinicalRouter.post(
  "/visits/:id/diagnoses",
  (0, import_auth.requirePerm)("consultation.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({ icd10Code: (0, import_http.nullableStr)(12), description: import_zod.z.string().trim().min(2, "\u0627\u0644\u062A\u0634\u062E\u064A\u0635 \u0645\u0637\u0644\u0648\u0628").max(300), type: import_zod.z.nativeEnum(import_client.DiagnosisType).default("PRIMARY"), notes: (0, import_http.nullableStr)(1e3) }),
      req.body
    );
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const v = await loadVisit(tx, req.params.id);
      const created = await tx.diagnosis.create({ data: { ...body, icd10Code: body.icd10Code?.toUpperCase() ?? null, visitId: v.id, patientId: v.patientId, createdById: req.ctx.userId } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "diagnosis.create", entityType: "visit", entityId: v.id, summary: body.description, after: created });
      return created;
    });
    res.status(201).json(row);
  })
);
clinicalRouter.delete(
  "/diagnoses/:id",
  (0, import_auth.requirePerm)("consultation.manage"),
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.$transaction(async (tx) => {
      const d = await tx.diagnosis.update({ where: { id: req.params.id }, data: { deletedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "diagnosis.remove", entityType: "visit", entityId: d.visitId, summary: `\u0625\u0632\u0627\u0644\u0629 \u062A\u0634\u062E\u064A\u0635: ${d.description}`, before: d });
    });
    res.json({ ok: true });
  })
);
const rxBody = import_zod.z.object({
  notes: (0, import_http.nullableStr)(2e3),
  items: import_zod.z.array(
    import_zod.z.object({
      drugId: import_zod.z.string().uuid().nullable().optional(),
      drugName: import_zod.z.string().trim().min(1, "\u0627\u0633\u0645 \u0627\u0644\u062F\u0648\u0627\u0621 \u0645\u0637\u0644\u0648\u0628").max(150),
      dose: (0, import_http.nullableStr)(60),
      frequency: (0, import_http.nullableStr)(60),
      duration: (0, import_http.nullableStr)(60),
      route: (0, import_http.nullableStr)(60),
      instructions: (0, import_http.nullableStr)(500)
    })
  ).min(1, "\u0623\u0636\u0641 \u062F\u0648\u0627\u0621\u064B \u0648\u0627\u062D\u062F\u0627\u064B \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644").max(30)
});
clinicalRouter.post(
  "/visits/:id/prescriptions",
  (0, import_auth.requirePerm)("consultation.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(rxBody, req.body);
    const rx = await import_prisma.prisma.$transaction(async (tx) => {
      const v = await loadVisit(tx, req.params.id);
      const created = await tx.prescription.create({
        data: {
          visitId: v.id,
          patientId: v.patientId,
          doctorId: req.ctx.userId,
          notes: body.notes,
          items: { create: body.items.map((i, idx) => ({ ...i, sortOrder: idx })) }
        },
        include: { items: true }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "prescription.create", entityType: "prescription", entityId: created.id, summary: `\u0648\u0635\u0641\u0629 ${v.visitNumber}`, after: body });
      return created;
    });
    res.status(201).json(rx);
  })
);
clinicalRouter.put(
  "/prescriptions/:id",
  (0, import_auth.requirePerm)("consultation.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(rxBody, req.body);
    const rx = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.prescription.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!before) throw (0, import_errors.notFound)();
      await tx.prescriptionItem.deleteMany({ where: { prescriptionId: before.id } });
      const updated = await tx.prescription.update({
        where: { id: before.id },
        data: { notes: body.notes, items: { create: body.items.map((i, idx) => ({ ...i, sortOrder: idx })) } },
        include: { items: true }
      });
      await (0, import_audit.audit)(tx, req.ctx, {
        action: "prescription.update",
        entityType: "prescription",
        entityId: before.id,
        summary: "\u062A\u0639\u062F\u064A\u0644 \u0648\u0635\u0641\u0629 \u0637\u0628\u064A\u0629",
        before: { notes: before.notes, items: before.items.map(({ drugName, dose, frequency, duration, route, instructions }) => ({ drugName, dose, frequency, duration, route, instructions })) },
        after: body
      });
      return updated;
    });
    res.json(rx);
  })
);
clinicalRouter.get(
  "/prescriptions/:id",
  (0, import_auth.requirePerm)("medical.view"),
  (0, import_http.ah)(async (req, res) => {
    const rx = await import_prisma.prisma.prescription.findUnique({
      where: { id: req.params.id },
      include: {
        items: { orderBy: { sortOrder: "asc" } },
        doctor: { select: { fullName: true, specialty: true, licenseNumber: true } },
        patient: { select: { fullName: true, fileNumber: true, gender: true, dateOfBirth: true, phone: true, allergies: { select: { allergen: true } } } },
        visit: { select: { visitNumber: true, diagnoses: { where: { deletedAt: null }, select: { description: true, icd10Code: true } } } }
      }
    });
    if (!rx) throw (0, import_errors.notFound)();
    res.json({ ...rx, patient: { ...rx.patient, age: (0, import_dates.ageFrom)(rx.patient.dateOfBirth) } });
  })
);
const formText = import_zod.z.string().trim().max(2e3).optional().default("");
const reportForm = import_zod.z.object({ complaint: formText, since: formText, given: formText, advised: formText, diagnosis: formText });
const reportBody = import_zod.z.object({ title: import_zod.z.string().trim().min(2).max(200), content: import_zod.z.string().trim().max(2e4).optional(), fields: reportForm.nullable().optional() }).transform((b, ctx) => {
  const f = b.fields;
  const content = f ? [
    f.complaint && `Patient came to our emergency department complaining of ${f.complaint}`,
    f.since && `Since ${f.since}`,
    f.given && `And was given ${f.given}`,
    f.advised && `And is advised to ${f.advised}`,
    f.diagnosis && `And was diagnosed with ${f.diagnosis}`
  ].filter(Boolean).join("\n") : b.content ?? "";
  if (content.length < 5) ctx.addIssue({ code: "custom", path: [f ? "fields" : "content"], message: "\u0645\u062D\u062A\u0648\u0649 \u0627\u0644\u062A\u0642\u0631\u064A\u0631 \u0645\u0637\u0644\u0648\u0628" });
  return { title: b.title, content, fields: f ?? import_client.Prisma.DbNull };
});
clinicalRouter.post(
  "/visits/:id/reports",
  (0, import_auth.requirePerm)("consultation.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(reportBody, req.body);
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const v = await loadVisit(tx, req.params.id);
      const created = await tx.medicalReport.create({ data: { ...body, visitId: v.id, patientId: v.patientId, doctorId: req.ctx.userId } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "medical_report.create", entityType: "medical_report", entityId: created.id, summary: body.title, after: created });
      return created;
    });
    res.status(201).json(row);
  })
);
clinicalRouter.put(
  "/medical-reports/:id",
  (0, import_auth.requirePerm)("consultation.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(reportBody, req.body);
    const row = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.medicalReport.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      const updated = await tx.medicalReport.update({ where: { id: before.id }, data: body });
      await (0, import_audit.audit)(tx, req.ctx, { action: "medical_report.update", entityType: "medical_report", entityId: before.id, summary: body.title, before, after: updated });
      return updated;
    });
    res.json(row);
  })
);
clinicalRouter.get(
  "/medical-reports/:id",
  (0, import_auth.requirePerm)("medical.view"),
  (0, import_http.ah)(async (req, res) => {
    const r = await import_prisma.prisma.medicalReport.findUnique({
      where: { id: req.params.id },
      include: {
        doctor: { select: { fullName: true, specialty: true, licenseNumber: true } },
        patient: { select: { fullName: true, fileNumber: true, gender: true, dateOfBirth: true, nationalId: true } },
        visit: { select: { visitNumber: true, arrivedAt: true } }
      }
    });
    if (!r) throw (0, import_errors.notFound)();
    res.json({ ...r, patient: { ...r.patient, age: (0, import_dates.ageFrom)(r.patient.dateOfBirth) } });
  })
);
clinicalRouter.get(
  "/patients/:id/reports",
  (0, import_auth.requirePerm)("medical.view"),
  (0, import_http.ah)(async (req, res) => {
    res.json(
      await import_prisma.prisma.medicalReport.findMany({
        where: { patientId: req.params.id },
        include: { doctor: { select: { fullName: true } } },
        orderBy: { createdAt: "desc" }
      })
    );
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  clinicalRouter
});
