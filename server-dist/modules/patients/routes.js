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
  patientListSelect: () => patientListSelect,
  patientSearchWhere: () => patientSearchWhere,
  patientsRouter: () => patientsRouter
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
var import_phone = require("../../lib/phone");
var import_dates = require("../../lib/dates");
var import_context = require("../../auth/context");
const patientsRouter = (0, import_express.Router)();
const phoneField = import_zod.z.string().trim().transform(import_phone.normalizePhone).refine((v) => /^\d{7,15}$/.test(v), "\u0631\u0642\u0645 \u0647\u0627\u062A\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
const optPhone = import_zod.z.preprocess((v) => v === "" ? null : v, phoneField.nullable().optional());
const patientBody = import_zod.z.object({
  fullName: import_zod.z.string().trim().min(3, "\u0627\u0644\u0627\u0633\u0645 \u0627\u0644\u0643\u0627\u0645\u0644 \u0645\u0637\u0644\u0648\u0628").max(150).transform((s) => s.replace(/\s+/g, " ")),
  phone: phoneField,
  altPhone: optPhone,
  gender: import_zod.z.nativeEnum(import_client.Gender, { errorMap: () => ({ message: "\u0627\u062E\u062A\u0631 \u0627\u0644\u062C\u0646\u0633" }) }),
  dateOfBirth: import_http.optionalDate.refine((d) => !d || d <= /* @__PURE__ */ new Date(), "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0645\u064A\u0644\u0627\u062F \u0641\u064A \u0627\u0644\u0645\u0633\u062A\u0642\u0628\u0644"),
  nationality: (0, import_http.nullableStr)(60),
  nationalId: import_zod.z.preprocess((v) => typeof v === "string" ? (0, import_phone.latinDigits)(v).trim() || null : v, import_zod.z.string().max(30).nullable().optional()),
  address: (0, import_http.nullableStr)(300),
  bloodType: import_zod.z.preprocess((v) => v === "" ? null : v, import_zod.z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).nullable().optional()),
  emergencyContactName: (0, import_http.nullableStr)(120),
  emergencyContactPhone: optPhone,
  emergencyContactRelation: (0, import_http.nullableStr)(60),
  notes: (0, import_http.nullableStr)(2e3),
  familyHistory: (0, import_http.nullableStr)(2e3),
  /** WhatsApp consent: service messages (invoices) and marketing (campaigns, greetings), each on its own. */
  waServiceConsent: import_zod.z.boolean().optional(),
  waMarketingConsent: import_zod.z.boolean().optional()
});
function consentChanges(ctx, body, before) {
  const now = /* @__PURE__ */ new Date();
  const out = {};
  const source = `\u0627\u0644\u0645\u0648\u0638\u0641: ${ctx.userName}`;
  if (body.waServiceConsent !== void 0 && body.waServiceConsent !== (before?.waServiceConsent ?? true)) {
    Object.assign(out, body.waServiceConsent ? { waServiceConsentAt: now, waServiceRevokedAt: null } : { waServiceRevokedAt: now }, { waConsentSource: source });
  }
  if (body.waMarketingConsent !== void 0 && body.waMarketingConsent !== (before?.waMarketingConsent ?? true)) {
    Object.assign(out, body.waMarketingConsent ? { waMarketingConsentAt: now, waMarketingRevokedAt: null } : { waMarketingRevokedAt: now }, { waConsentSource: source });
  }
  return out;
}
const patientListSelect = {
  id: true,
  fileNumber: true,
  fullName: true,
  phone: true,
  altPhone: true,
  gender: true,
  dateOfBirth: true,
  nationalId: true,
  lastVisitAt: true,
  visitCount: true,
  createdAt: true
};
const withAge = (p) => ({ ...p, age: (0, import_dates.ageFrom)(p.dateOfBirth) });
function patientSearchWhere(raw) {
  const q = (0, import_phone.latinDigits)(raw.trim());
  const digits = q.replace(/[\s-]/g, "");
  const or = [{ fullName: { contains: q, mode: "insensitive" } }];
  if (/^\+?\d+$/.test(digits)) {
    const phone = (0, import_phone.normalizePhone)(digits);
    or.push({ phone: { contains: phone } }, { altPhone: { contains: phone } }, { fileNumber: { contains: digits } }, { nationalId: { startsWith: digits } });
  } else {
    or.push({ fileNumber: { equals: q, mode: "insensitive" } });
  }
  return { deletedAt: null, OR: or };
}
patientsRouter.get(
  "/",
  (0, import_auth.requirePerm)("patients.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ gender: import_zod.z.nativeEnum(import_client.Gender).optional() }), req.query);
    const where = { ...q.q ? patientSearchWhere(q.q) : { deletedAt: null }, ...q.gender && { gender: q.gender } };
    const [items, total] = await Promise.all([
      import_prisma.prisma.patient.findMany({ where, select: patientListSelect, orderBy: (0, import_http.sortBy)(q.sort, ["fullName", "createdAt", "lastVisitAt", "fileNumber", "visitCount"], "createdAt", q.order), ...(0, import_http.paginate)(q) }),
      import_prisma.prisma.patient.count({ where })
    ]);
    res.json((0, import_http.paged)(items.map(withAge), total, q));
  })
);
patientsRouter.get(
  "/lookup",
  (0, import_auth.requirePerm)("patients.view"),
  (0, import_http.ah)(async (req, res) => {
    const { phone } = (0, import_validate.parse)(import_zod.z.object({ phone: import_zod.z.string().min(3).max(30) }), req.query);
    const p = (0, import_phone.normalizePhone)(phone);
    const items = await import_prisma.prisma.patient.findMany({
      where: { deletedAt: null, OR: [{ phone: p }, { altPhone: p }] },
      select: patientListSelect,
      orderBy: { lastVisitAt: { sort: "desc", nulls: "last" } },
      take: 20
    });
    res.json({ phone: p, items: items.map(withAge) });
  })
);
async function findDuplicates(data, excludeId) {
  const or = [{ phone: data.phone, fullName: { equals: data.fullName, mode: "insensitive" } }];
  if (data.nationalId) or.push({ nationalId: data.nationalId });
  return import_prisma.prisma.patient.findMany({
    where: { deletedAt: null, OR: or, ...excludeId && { id: { not: excludeId } } },
    select: patientListSelect,
    take: 5
  });
}
patientsRouter.post(
  "/",
  (0, import_auth.requirePerm)("patients.create"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(patientBody.extend({ force: import_zod.z.boolean().optional() }), req.body);
    const { force, ...data } = body;
    const dups = await findDuplicates(data);
    if (dups.some((d) => data.nationalId && d.nationalId === data.nationalId)) {
      throw new import_errors.AppError(409, "DUPLICATE_PATIENT", "\u064A\u0648\u062C\u062F \u0645\u0631\u064A\u0636 \u0645\u0633\u062C\u0644 \u0628\u0646\u0641\u0633 \u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0648\u0637\u0646\u064A", { duplicates: dups.map(withAge), hard: true });
    }
    if (dups.length && !force) {
      throw new import_errors.AppError(409, "DUPLICATE_PATIENT", "\u064A\u0648\u062C\u062F \u0645\u0631\u064A\u0636 \u0645\u0633\u062C\u0644 \u0628\u0646\u0641\u0633 \u0627\u0644\u0627\u0633\u0645 \u0648\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641", { duplicates: dups.map(withAge) });
    }
    const patient = await import_prisma.prisma.$transaction(async (tx) => {
      const n = await (0, import_counters.nextCounter)(tx, "patient_file");
      const p = await tx.patient.create({ data: { ...data, ...consentChanges(req.ctx, data), fileNumber: (0, import_counters.pad)(n, 6), createdById: req.ctx.userId } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "patient.create", entityType: "patient", entityId: p.id, summary: `\u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0645\u0631\u064A\u0636 ${p.fullName} (${p.fileNumber})`, after: p });
      return p;
    });
    res.status(201).json(withAge(patient));
  })
);
patientsRouter.get(
  "/:id",
  (0, import_auth.requirePerm)("patients.view"),
  (0, import_http.ah)(async (req, res) => {
    const medical = (0, import_context.can)(req.ctx, "medical.view");
    const patient = await import_prisma.prisma.patient.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: medical ? {
        allergies: { orderBy: { createdAt: "desc" } },
        histories: { orderBy: [{ isActive: "desc" }, { createdAt: "desc" }] },
        medications: { orderBy: [{ isActive: "desc" }, { createdAt: "desc" }] }
      } : void 0
    });
    if (!patient) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    const [balance, upcoming] = await Promise.all([
      (0, import_context.can)(req.ctx, "invoices.view") ? import_prisma.prisma.invoice.aggregate({ where: { patientId: patient.id, status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] } }, _sum: { balance: true } }) : null,
      import_prisma.prisma.appointment.findFirst({
        where: { patientId: patient.id, startAt: { gte: /* @__PURE__ */ new Date() }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
        orderBy: { startAt: "asc" },
        include: { doctor: { select: { fullName: true } } }
      })
    ]);
    if (!medical) {
      patient.familyHistory = void 0;
    }
    res.json({ ...withAge(patient), outstandingBalance: balance?._sum.balance ?? null, nextAppointment: upcoming, canViewMedical: medical });
  })
);
patientsRouter.put(
  "/:id",
  (0, import_auth.requirePerm)("patients.update"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(patientBody.partial(), req.body);
    const before = await import_prisma.prisma.patient.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!before) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    if (body.familyHistory !== void 0 && !(0, import_context.can)(req.ctx, "medical.history.manage")) delete body.familyHistory;
    if (body.nationalId) {
      const dup = await import_prisma.prisma.patient.findFirst({ where: { nationalId: body.nationalId, id: { not: before.id }, deletedAt: null }, select: { fileNumber: true, fullName: true } });
      if (dup) throw new import_errors.AppError(409, "DUPLICATE_PATIENT", `\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0648\u0637\u0646\u064A \u0645\u0633\u062C\u0644 \u0644\u0644\u0645\u0631\u064A\u0636 ${dup.fullName} (${dup.fileNumber})`);
    }
    const patient = await import_prisma.prisma.$transaction(async (tx) => {
      const p = await tx.patient.update({ where: { id: before.id }, data: { ...body, ...consentChanges(req.ctx, body, before) } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "patient.update", entityType: "patient", entityId: p.id, summary: `\u062A\u0639\u062F\u064A\u0644 \u0628\u064A\u0627\u0646\u0627\u062A ${p.fullName}`, before, after: p });
      return p;
    });
    res.json(withAge(patient));
  })
);
patientsRouter.delete(
  "/:id",
  (0, import_auth.requirePerm)("patients.delete"),
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.$transaction(async (tx) => {
      const p = await tx.patient.update({ where: { id: req.params.id }, data: { deletedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "patient.archive", entityType: "patient", entityId: p.id, summary: `\u0623\u0631\u0634\u0641\u0629 \u0645\u0644\u0641 ${p.fullName} (${p.fileNumber})` });
    });
    res.json({ ok: true });
  })
);
const allergyBody = import_zod.z.object({ allergen: import_zod.z.string().trim().min(1).max(120), reaction: (0, import_http.nullableStr)(200), severity: import_zod.z.nativeEnum(import_client.AllergySeverity).default("MODERATE"), notes: (0, import_http.nullableStr)(500) });
const historyBody = import_zod.z.object({ type: import_zod.z.nativeEnum(import_client.HistoryType), name: import_zod.z.string().trim().min(1).max(200), icd10Code: (0, import_http.nullableStr)(12), since: (0, import_http.nullableStr)(40), notes: (0, import_http.nullableStr)(1e3), isActive: import_zod.z.boolean().default(true) });
const medicationBody = import_zod.z.object({ name: import_zod.z.string().trim().min(1).max(120), dose: (0, import_http.nullableStr)(60), frequency: (0, import_http.nullableStr)(60), notes: (0, import_http.nullableStr)(500), isActive: import_zod.z.boolean().default(true) });
const subResources = [
  { path: "allergies", model: "allergy", entity: "allergy", schema: allergyBody, label: (b) => b.allergen },
  { path: "histories", model: "medicalHistory", entity: "medical_history", schema: historyBody, label: (b) => b.name },
  { path: "medications", model: "patientMedication", entity: "patient_medication", schema: medicationBody, label: (b) => b.name }
];
for (const sr of subResources) {
  patientsRouter.post(
    `/:id/${sr.path}`,
    (0, import_auth.requirePerm)("medical.history.manage"),
    (0, import_http.ah)(async (req, res) => {
      const body = (0, import_validate.parse)(sr.schema, req.body);
      const patient = await import_prisma.prisma.patient.findFirst({ where: { id: req.params.id, deletedAt: null }, select: { id: true } });
      if (!patient) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0631\u064A\u0636 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      const row = await import_prisma.prisma.$transaction(async (tx) => {
        const created = await tx[sr.model].create({ data: { ...body, patientId: patient.id } });
        await (0, import_audit.audit)(tx, req.ctx, { action: `${sr.entity}.create`, entityType: "patient", entityId: patient.id, summary: `\u0625\u0636\u0627\u0641\u0629 ${sr.label(body)}`, after: created });
        return created;
      });
      res.status(201).json(row);
    })
  );
  patientsRouter.put(
    `/:id/${sr.path}/:itemId`,
    (0, import_auth.requirePerm)("medical.history.manage"),
    (0, import_http.ah)(async (req, res) => {
      const body = (0, import_validate.parse)(sr.schema.partial(), req.body);
      const before = await import_prisma.prisma[sr.model].findFirst({ where: { id: req.params.itemId, patientId: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      const row = await import_prisma.prisma.$transaction(async (tx) => {
        const updated = await tx[sr.model].update({ where: { id: before.id }, data: body });
        await (0, import_audit.audit)(tx, req.ctx, { action: `${sr.entity}.update`, entityType: "patient", entityId: req.params.id, before, after: updated });
        return updated;
      });
      res.json(row);
    })
  );
  patientsRouter.delete(
    `/:id/${sr.path}/:itemId`,
    (0, import_auth.requirePerm)("medical.history.manage"),
    (0, import_http.ah)(async (req, res) => {
      const before = await import_prisma.prisma[sr.model].findFirst({ where: { id: req.params.itemId, patientId: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      await import_prisma.prisma.$transaction(async (tx) => {
        await tx[sr.model].delete({ where: { id: before.id } });
        await (0, import_audit.audit)(tx, req.ctx, { action: `${sr.entity}.delete`, entityType: "patient", entityId: req.params.id, summary: `\u062D\u0630\u0641 ${sr.label(before)}`, before });
      });
      res.json({ ok: true });
    })
  );
}
patientsRouter.get(
  "/:id/visits",
  (0, import_auth.requirePerm)("patients.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery, req.query);
    const where = { patientId: req.params.id };
    const [items, total] = await Promise.all([
      import_prisma.prisma.visit.findMany({
        where,
        select: {
          id: true,
          visitNumber: true,
          status: true,
          priority: true,
          arrivedAt: true,
          completedAt: true,
          doctor: { select: { id: true, fullName: true } },
          visitType: { select: { name: true } },
          ...(0, import_context.can)(req.ctx, "medical.view") && { chiefComplaint: true }
        },
        orderBy: { arrivedAt: "desc" },
        ...(0, import_http.paginate)(q)
      }),
      import_prisma.prisma.visit.count({ where })
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
patientsRouter.get(
  "/:id/timeline",
  (0, import_auth.requirePerm)("medical.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ pageSize: import_zod.z.coerce.number().int().min(1).max(50).default(10) }), req.query);
    const where = { patientId: req.params.id, status: { notIn: ["CANCELLED", "NO_SHOW"] } };
    const [items, total] = await Promise.all([
      import_prisma.prisma.visit.findMany({
        where,
        orderBy: { arrivedAt: "desc" },
        ...(0, import_http.paginate)(q),
        include: {
          doctor: { select: { id: true, fullName: true, specialty: true } },
          visitType: { select: { name: true, color: true } },
          vitalSigns: { orderBy: { recordedAt: "desc" } },
          consultation: true,
          diagnoses: { where: { deletedAt: null } },
          prescriptions: { include: { items: { orderBy: { sortOrder: "asc" } } } },
          labOrders: { include: { items: { include: { results: true } } } },
          medicalReports: { select: { id: true, title: true, createdAt: true } },
          nursingNotes: { orderBy: { performedAt: "desc" } },
          attachments: { where: { deletedAt: null }, select: { id: true, fileName: true, mimeType: true, category: true, createdAt: true } }
        }
      }),
      import_prisma.prisma.visit.count({ where })
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  patientListSelect,
  patientSearchWhere,
  patientsRouter
});
