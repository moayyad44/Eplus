"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var routes_exports = {};
__export(routes_exports, {
  settingsRouter: () => settingsRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_multer = __toESM(require("multer"));
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_context = require("../../auth/context");
var import_auth = require("../../middleware/auth");
var import_settings = require("../../lib/settings");
var import_catalog = require("./catalog");
var import_service = require("../billing/service");
var import_storage = require("../../lib/storage");
const settingsRouter = (0, import_express.Router)();
const hhmm = import_zod.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "\u0627\u0644\u0648\u0642\u062A \u0628\u0635\u064A\u063A\u0629 HH:mm");
const money = import_zod.z.coerce.number().min(0).max(1e6);
settingsRouter.get(
  "/",
  (0, import_auth.requireAnyPerm)("settings.view", "settings.manage"),
  (0, import_http.ah)(async (_req, res) => res.json(await (0, import_settings.getAllSettings)()))
);
settingsRouter.get(
  "/public",
  (0, import_http.ah)(async (_req, res) => {
    const s = await (0, import_settings.getAllSettings)();
    res.json({ clinic: s.clinic, financial: s.financial, medical: s.medical, inventory: s.inventory });
  })
);
settingsRouter.get("/attendance", (0, import_auth.requireAnyPerm)("attendance.settings.view", "attendance.settings.manage"), (0, import_http.ah)(async (_req, res) => res.json(await (0, import_settings.getSetting)("attendance"))));
settingsRouter.put(
  "/:key",
  (0, import_auth.requireAnyPerm)("settings.manage", "attendance.settings.manage"),
  (0, import_http.ah)(async (req, res) => {
    const key = req.params.key;
    if (!(key in import_settings.settingSchemas)) throw (0, import_errors.notFound)("\u0625\u0639\u062F\u0627\u062F \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641");
    if (!(0, import_context.can)(req.ctx, key === "attendance" ? "attendance.settings.manage" : "settings.manage")) throw (0, import_errors.forbidden)();
    const { reason, ...body } = req.body ?? {};
    if (key === "attendance" && (typeof reason !== "string" || reason.trim().length < 3)) throw (0, import_errors.badRequest)("\u0627\u0643\u062A\u0628 \u0633\u0628\u0628 \u062A\u0639\u062F\u064A\u0644 \u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u062F\u0648\u0627\u0645 \u0648\u0627\u0644\u0631\u0648\u0627\u062A\u0628");
    const current = await (0, import_settings.getSetting)(key);
    const value = import_settings.settingSchemas[key].parse({ ...current, ...body });
    if (key === "medical") {
      const ids = [...new Set(value.nursingProcedures.flatMap((x) => x.services.map((y) => y.serviceId)))];
      if (ids.length && await import_prisma.prisma.service.count({ where: { id: { in: ids }, deletedAt: null } }) !== ids.length) throw (0, import_errors.badRequest)("\u062E\u062F\u0645\u0629 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0623\u062D\u062F \u0627\u0644\u0625\u062C\u0631\u0627\u0621\u0627\u062A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
      const names = value.nursingProcedures.map((x) => x.name);
      if (new Set(names).size !== names.length) throw (0, import_errors.badRequest)("\u0627\u0633\u0645 \u0625\u062C\u0631\u0627\u0621 \u0645\u0643\u0631\u0631 \u0641\u064A \u0627\u0644\u0642\u0627\u0626\u0645\u0629");
    }
    if (key === "inventory" && value.saleWarehouseId) {
      const w = await import_prisma.prisma.warehouse.findUnique({ where: { id: value.saleWarehouseId } });
      if (!w?.isActive) throw (0, import_errors.badRequest)("\u0645\u0633\u062A\u0648\u062F\u0639 \u0635\u0631\u0641 \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0623\u0648 \u063A\u064A\u0631 \u0641\u0639\u0651\u0627\u0644");
    }
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.setting.upsert({ where: { key }, create: { key, value, updatedBy: req.ctx.userId }, update: { value, updatedBy: req.ctx.userId } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "settings.update", entityType: "setting", entityId: key, summary: typeof reason === "string" && reason.trim() ? `\u062A\u0639\u062F\u064A\u0644 \u0625\u0639\u062F\u0627\u062F\u0627\u062A ${key === "attendance" ? "\u0627\u0644\u062F\u0648\u0627\u0645 \u0648\u0627\u0644\u0631\u0648\u0627\u062A\u0628" : key} \u2014 \u0627\u0644\u0633\u0628\u0628: ${reason.trim()}` : void 0, before: current, after: value });
    });
    res.json(value);
  })
);
settingsRouter.use("/visit-types", (0, import_catalog.catalogRouter)({
  model: "visitType",
  entity: "visit_type",
  orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  schema: import_zod.z.object({ name: import_zod.z.string().trim().min(1).max(80), color: (0, import_http.nullableStr)(20), durationMin: import_zod.z.coerce.number().int().min(5).max(480).default(15), sortOrder: import_zod.z.coerce.number().int().default(0), isActive: import_zod.z.boolean().optional() })
}));
settingsRouter.use("/expense-categories", (0, import_catalog.catalogRouter)({
  model: "expenseCategory",
  entity: "expense_category",
  orderBy: { name: "asc" },
  schema: import_zod.z.object({ name: import_zod.z.string().trim().min(1).max(80), isActive: import_zod.z.boolean().optional() })
}));
settingsRouter.use("/inventory-categories", (0, import_catalog.catalogRouter)({
  model: "inventoryCategory",
  entity: "inventory_category",
  orderBy: { name: "asc" },
  schema: import_zod.z.object({ name: import_zod.z.string().trim().min(1).max(80), isActive: import_zod.z.boolean().optional() })
}));
settingsRouter.use("/units", (0, import_catalog.catalogRouter)({
  model: "unit",
  entity: "unit",
  orderBy: { name: "asc" },
  schema: import_zod.z.object({ name: import_zod.z.string().trim().min(1).max(40), symbol: (0, import_http.nullableStr)(10), isActive: import_zod.z.boolean().optional() })
}));
settingsRouter.use("/drugs", (0, import_catalog.catalogRouter)({
  model: "drug",
  entity: "drug",
  orderBy: { name: "asc" },
  searchFields: ["name", "genericName"],
  schema: import_zod.z.object({
    name: import_zod.z.string().trim().min(1).max(120),
    genericName: (0, import_http.nullableStr)(120),
    form: (0, import_http.nullableStr)(60),
    strength: (0, import_http.nullableStr)(60),
    defaultDose: (0, import_http.nullableStr)(60),
    defaultFrequency: (0, import_http.nullableStr)(60),
    defaultRoute: (0, import_http.nullableStr)(60),
    isActive: import_zod.z.boolean().optional()
  })
}));
settingsRouter.use("/diagnosis-codes", (0, import_catalog.catalogRouter)({
  model: "diagnosisCode",
  entity: "diagnosis_code",
  idField: "code",
  orderBy: { code: "asc" },
  searchFields: ["code", "name", "nameAr"],
  schema: import_zod.z.object({ code: import_zod.z.string().trim().toUpperCase().min(1).max(12), name: import_zod.z.string().trim().min(1).max(200), nameAr: (0, import_http.nullableStr)(200), isActive: import_zod.z.boolean().optional() })
}));
settingsRouter.use("/payment-methods", (0, import_catalog.catalogRouter)({
  model: "paymentMethod",
  entity: "payment_method",
  orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  schema: import_zod.z.object({
    code: import_zod.z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,20}$/, "\u0627\u0644\u0631\u0645\u0632: \u0623\u062D\u0631\u0641 \u0625\u0646\u062C\u0644\u064A\u0632\u064A\u0629 \u0643\u0628\u064A\u0631\u0629 \u0648\u0623\u0631\u0642\u0627\u0645"),
    name: import_zod.z.string().trim().min(1).max(60),
    requiresReference: import_zod.z.boolean().default(false),
    sortOrder: import_zod.z.coerce.number().int().default(0),
    isActive: import_zod.z.boolean().optional()
  })
}));
settingsRouter.use("/services", (0, import_catalog.catalogRouter)({
  model: "service",
  entity: "service",
  orderBy: [{ category: "asc" }, { name: "asc" }],
  searchFields: ["name", "code"],
  baseWhere: { deletedAt: null },
  include: { inventoryItem: { select: { id: true, name: true, quantity: true } } },
  schema: import_zod.z.object({
    code: import_zod.z.string().trim().toUpperCase().min(1).max(20),
    name: import_zod.z.string().trim().min(1).max(120),
    category: import_zod.z.nativeEnum(import_client.ServiceCategory),
    price: money,
    taxRate: import_zod.z.coerce.number().min(0).max(100).default(0),
    allowPriceEdit: import_zod.z.boolean().default(false),
    inventoryItemId: import_zod.z.string().uuid().nullable().optional(),
    isActive: import_zod.z.boolean().optional(),
    // Insurance defaults for this service (contracts can override them).
    insurable: import_zod.z.boolean().default(true),
    insCoveragePercent: import_zod.z.preprocess((v) => v === "" || v === void 0 ? null : v, import_zod.z.coerce.number().min(0).max(100).nullable()),
    insMaxAmount: import_zod.z.preprocess((v) => v === "" || v === void 0 ? null : v, import_zod.z.coerce.number().min(0).max(1e6).nullable()),
    insRequiresApproval: import_zod.z.boolean().default(false),
    insRequiresReport: import_zod.z.boolean().default(false),
    insNotes: (0, import_http.nullableStr)(300)
  })
}));
settingsRouter.post(
  "/lab-tests/import",
  (0, import_auth.requirePerm)("settings.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({
      rows: import_zod.z.array(import_zod.z.object({
        name: import_zod.z.string().trim().min(1).max(120),
        labCost: import_zod.z.coerce.number().min(0).max(1e5),
        patientPrice: import_zod.z.preprocess((v) => v === "" || v == null ? null : v, import_zod.z.coerce.number().min(0).max(1e5).nullable()),
        category: (0, import_http.nullableStr)(60)
      })).min(1).max(2e3),
      updatePatientPrice: import_zod.z.boolean().default(true)
    }), req.body);
    const formula = (lab) => Math.round((lab + 1) * 2 * 1e3) / 1e3;
    const result = await import_prisma.prisma.$transaction(async (tx) => {
      let created = 0, updated = 0, repriced = 0;
      const codes = (await tx.labTest.findMany({ where: { code: { startsWith: "L" } }, select: { code: true } })).map((c) => Number(c.code.match(/^L(\d+)$/)?.[1] ?? 0));
      let next = Math.max(0, ...codes) + 1;
      for (const r of body.rows) {
        const price = r.patientPrice ?? formula(r.labCost);
        const t = await tx.labTest.findFirst({ where: { name: { equals: r.name, mode: "insensitive" } }, include: { service: true } });
        if (t) {
          await tx.labTest.update({ where: { id: t.id }, data: { labCost: r.labCost, ...r.category && { category: r.category } } });
          updated++;
          if (body.updatePatientPrice && t.service && !t.service.price.eq(price)) {
            await tx.service.update({ where: { id: t.service.id }, data: { price } });
            repriced++;
          }
          continue;
        }
        let code = `L${String(next++).padStart(3, "0")}`;
        while (await tx.labTest.findUnique({ where: { code } }) || await tx.service.findUnique({ where: { code } })) code = `L${String(next++).padStart(3, "0")}`;
        const service = await tx.service.create({ data: { code, name: r.name, category: "LAB", price } });
        await tx.labTest.create({ data: { code, name: r.name, category: r.category ?? null, labCost: r.labCost, serviceId: service.id } });
        created++;
      }
      await (0, import_audit.audit)(tx, req.ctx, { action: "lab_test.import", entityType: "lab_test", summary: `\u0627\u0633\u062A\u064A\u0631\u0627\u062F \u0642\u0627\u0626\u0645\u0629 \u0623\u0633\u0639\u0627\u0631 \u0627\u0644\u0645\u062E\u062A\u0628\u0631: ${created} \u062C\u062F\u064A\u062F\u060C ${updated} \u0645\u062D\u062F\u062B\u060C ${repriced} \u0633\u0639\u0631 \u0645\u0631\u064A\u0636 \u0645\u0639\u062F\u0644`, after: { rows: body.rows.length, updatePatientPrice: body.updatePatientPrice } });
      return { created, updated, repriced };
    });
    res.json(result);
  })
);
settingsRouter.use("/lab-tests", (0, import_catalog.catalogRouter)({
  model: "labTest",
  entity: "lab_test",
  orderBy: [{ category: "asc" }, { name: "asc" }],
  searchFields: ["name", "code"],
  include: { service: { select: { id: true, name: true, price: true } } },
  schema: import_zod.z.object({
    code: import_zod.z.string().trim().toUpperCase().min(1).max(20),
    name: import_zod.z.string().trim().min(1).max(120),
    category: (0, import_http.nullableStr)(60),
    sampleType: (0, import_http.nullableStr)(60),
    unit: (0, import_http.nullableStr)(30),
    referenceRange: (0, import_http.nullableStr)(120),
    parameters: import_zod.z.array(import_zod.z.object({ name: import_zod.z.string().min(1).max(80), unit: import_zod.z.string().max(30).optional(), referenceRange: import_zod.z.string().max(120).optional() })).max(60).nullable().optional(),
    serviceId: import_zod.z.string().uuid().nullable().optional(),
    isActive: import_zod.z.boolean().optional(),
    labCost: import_zod.z.preprocess((v) => v === "" || v === void 0 ? null : v, import_zod.z.coerce.number().min(0).max(1e5).nullable())
  })
}));
settingsRouter.use("/shifts", (0, import_catalog.catalogRouter)({
  model: "shift",
  entity: "shift",
  orderBy: { startTime: "asc" },
  schema: import_zod.z.object({ name: import_zod.z.string().trim().min(1).max(60), type: import_zod.z.nativeEnum(import_client.ShiftType), startTime: hhmm, endTime: hhmm, color: (0, import_http.nullableStr)(20), isActive: import_zod.z.boolean().optional() })
}));
const templateBody = import_zod.z.object({
  name: import_zod.z.string().trim().min(1).max(80),
  description: (0, import_http.nullableStr)(300),
  isDefault: import_zod.z.boolean().default(false),
  isActive: import_zod.z.boolean().default(true),
  allowedRoleKeys: import_zod.z.array(import_zod.z.string().min(1).max(60)).max(100).default([]),
  allowedUserIds: import_zod.z.array(import_zod.z.string().uuid()).max(500).default([]),
  items: import_zod.z.array(import_zod.z.object({ serviceId: import_zod.z.string().uuid(), quantity: import_zod.z.coerce.number().positive().max(1e3).default(1), isMandatory: import_zod.z.boolean().default(true) })).max(50)
});
settingsRouter.get(
  "/invoice-templates",
  import_auth.requireStaff,
  (0, import_http.ah)(async (req, res) => {
    const all = req.query.all === "true";
    const rows = await import_prisma.prisma.invoiceTemplate.findMany({
      where: all ? {} : { isActive: true },
      include: { items: { include: { service: true } } },
      orderBy: [{ isDefault: "desc" }, { name: "asc" }]
    });
    res.json(all ? rows : rows.filter((t) => (0, import_service.templateAllowed)(req.ctx, t)));
  })
);
async function saveTemplate(id, body, ctx) {
  if (new Set(body.items.map((i) => i.serviceId)).size !== body.items.length) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0643\u0631\u0627\u0631 \u0646\u0641\u0633 \u0627\u0644\u0645\u0627\u062F\u0629 \u0641\u064A \u0627\u0644\u0646\u0645\u0648\u0630\u062C");
  return import_prisma.prisma.$transaction(async (tx) => {
    if (body.isDefault) await tx.invoiceTemplate.updateMany({ where: { isDefault: true, ...id ? { id: { not: id } } : {} }, data: { isDefault: false } });
    const before = id ? await tx.invoiceTemplate.findUnique({ where: { id }, include: { items: true } }) : null;
    if (id && !before) throw (0, import_errors.notFound)();
    if (body.allowedRoleKeys.length && await tx.role.count({ where: { key: { in: body.allowedRoleKeys } } }) !== new Set(body.allowedRoleKeys).size) throw (0, import_errors.badRequest)("\u062F\u0648\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    const data = { name: body.name, description: body.description, isDefault: body.isDefault, isActive: body.isActive, allowedRoleKeys: [...new Set(body.allowedRoleKeys)], allowedUserIds: [...new Set(body.allowedUserIds)] };
    const t = id ? await tx.invoiceTemplate.update({ where: { id }, data }) : await tx.invoiceTemplate.create({ data });
    await tx.invoiceTemplateItem.deleteMany({ where: { templateId: t.id } });
    if (body.items.length) await tx.invoiceTemplateItem.createMany({ data: body.items.map((i) => ({ ...i, templateId: t.id })) });
    await (0, import_audit.audit)(tx, ctx, { action: id ? "invoice_template.update" : "invoice_template.create", entityType: "invoice_template", entityId: t.id, before, after: body });
    return t;
  });
}
settingsRouter.post("/invoice-templates", (0, import_auth.requirePerm)("settings.manage"), (0, import_http.ah)(async (req, res) => {
  res.status(201).json(await saveTemplate(null, (0, import_validate.parse)(templateBody, req.body), req.ctx));
}));
settingsRouter.put("/invoice-templates/:id", (0, import_auth.requirePerm)("settings.manage"), (0, import_http.ah)(async (req, res) => {
  res.json(await saveTemplate(req.params.id, (0, import_validate.parse)(templateBody, req.body), req.ctx));
}));
settingsRouter.delete("/invoice-templates/:id", (0, import_auth.requirePerm)("settings.manage"), (0, import_http.ah)(async (req, res) => {
  const tpl = await import_prisma.prisma.invoiceTemplate.findUnique({ where: { id: req.params.id }, include: { _count: { select: { invoices: true } } } });
  if (!tpl) throw (0, import_errors.notFound)();
  if (tpl.isDefault) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u0627\u0644\u0646\u0645\u0648\u0630\u062C \u0627\u0644\u0627\u0641\u062A\u0631\u0627\u0636\u064A. \u0627\u062E\u062A\u0631 \u0646\u0645\u0648\u0630\u062C\u0627\u064B \u0627\u0641\u062A\u0631\u0627\u0636\u064A\u0627\u064B \u0622\u062E\u0631 \u0623\u0648\u0644\u0627\u064B");
  const used = tpl._count.invoices > 0;
  await import_prisma.prisma.$transaction(async (tx) => {
    if (used) await tx.invoiceTemplate.update({ where: { id: tpl.id }, data: { isActive: false } });
    else await tx.invoiceTemplate.delete({ where: { id: tpl.id } });
    await (0, import_audit.audit)(tx, req.ctx, { action: used ? "invoice_template.deactivate" : "invoice_template.delete", entityType: "invoice_template", entityId: tpl.id, before: { name: tpl.name } });
  });
  res.json({ deleted: !used, deactivated: used });
}));
const logoUpload = (0, import_multer.default)({ storage: import_multer.default.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
settingsRouter.post(
  "/logo",
  (0, import_auth.requirePerm)("settings.manage"),
  logoUpload.single("file"),
  (0, import_http.ah)(async (req, res) => {
    const file = req.file;
    if (!file || !["image/png", "image/jpeg", "image/webp"].includes(file.mimetype) || !(0, import_storage.sniffMatches)(file.buffer, file.mimetype)) {
      throw (0, import_errors.badRequest)("\u0627\u0644\u0634\u0639\u0627\u0631 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0635\u0648\u0631\u0629 PNG \u0623\u0648 JPG \u0623\u0648 WEBP");
    }
    const key = await import_storage.storage.put(file.buffer, file.originalname);
    const clinic = await (0, import_settings.getSetting)("clinic");
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.attachment.create({ data: { fileName: file.originalname, mimeType: file.mimetype, size: file.size, storageKey: key, category: "IMAGE", description: "clinic-logo", uploadedById: req.ctx.userId } });
      await tx.setting.upsert({ where: { key: "clinic" }, create: { key: "clinic", value: { ...clinic, logoKey: key } }, update: { value: { ...clinic, logoKey: key } } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "settings.logo", entityType: "setting", entityId: "clinic", summary: "\u062A\u062D\u062F\u064A\u062B \u0634\u0639\u0627\u0631 \u0627\u0644\u0639\u064A\u0627\u062F\u0629" });
    });
    res.json({ ok: true });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  settingsRouter
});
