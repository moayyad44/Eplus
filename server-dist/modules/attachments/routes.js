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
  attachmentsRouter: () => attachmentsRouter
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
var import_auth = require("../../middleware/auth");
var import_storage = require("../../lib/storage");
var import_env = require("../../config/env");
var import_context = require("../../auth/context");
const attachmentsRouter = (0, import_express.Router)();
const upload = (0, import_multer.default)({ storage: import_multer.default.memoryStorage(), limits: { fileSize: import_env.env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 } });
const insuranceLinked = (a) => !!(a.patientInsuranceId || a.authorizationId || a.claimId);
const canView = (ctx, a) => a.expenseId ? (0, import_context.can)(ctx, "expenses.view") : (0, import_context.can)(ctx, "attachments.view") || insuranceLinked(a) && (0, import_context.can)(ctx, "insurance.view");
attachmentsRouter.post(
  "/",
  (0, import_auth.requireAnyPerm)("attachments.upload", "expenses.manage", "settings.manage", "insurance.create", "insurance.update", "insurance.claim.create", "insurance.authorization.manage"),
  upload.single("file"),
  (0, import_http.ah)(async (req, res) => {
    const file = req.file;
    if (!file) throw (0, import_errors.badRequest)("\u064A\u0631\u062C\u0649 \u0627\u062E\u062A\u064A\u0627\u0631 \u0645\u0644\u0641");
    if (!import_storage.ALLOWED_MIME.has(file.mimetype) || !(0, import_storage.sniffMatches)(file.buffer, file.mimetype)) throw (0, import_errors.badRequest)("\u0646\u0648\u0639 \u0627\u0644\u0645\u0644\u0641 \u063A\u064A\u0631 \u0645\u0633\u0645\u0648\u062D");
    const body = (0, import_validate.parse)(
      import_zod.z.object({
        patientId: import_zod.z.string().uuid().optional(),
        visitId: import_zod.z.string().uuid().optional(),
        labOrderId: import_zod.z.string().uuid().optional(),
        expenseId: import_zod.z.string().uuid().optional(),
        patientInsuranceId: import_zod.z.string().uuid().optional(),
        authorizationId: import_zod.z.string().uuid().optional(),
        claimId: import_zod.z.string().uuid().optional(),
        category: import_zod.z.nativeEnum(import_client.AttachmentCategory).default("OTHER"),
        description: (0, import_http.nullableStr)(300)
      }),
      req.body
    );
    const insuranceOk = insuranceLinked(body) && ["insurance.create", "insurance.update", "insurance.claim.create", "insurance.authorization.manage"].some((p) => req.ctx.perms.has(p));
    if (body.expenseId ? !(0, import_context.can)(req.ctx, "expenses.manage") : !(0, import_context.can)(req.ctx, "attachments.upload") && !insuranceOk) throw (0, import_errors.forbidden)();
    let patientId = body.patientId;
    if (body.patientInsuranceId) patientId = (await import_prisma.prisma.patientInsurance.findUnique({ where: { id: body.patientInsuranceId }, select: { patientId: true } }))?.patientId ?? patientId;
    if (body.authorizationId) patientId = (await import_prisma.prisma.insuranceAuthorization.findUnique({ where: { id: body.authorizationId }, select: { patientId: true } }))?.patientId ?? patientId;
    if (body.claimId) patientId = (await import_prisma.prisma.insuranceClaim.findUnique({ where: { id: body.claimId }, select: { patientId: true } }))?.patientId ?? patientId;
    if (insuranceLinked(body)) body.category = "INSURANCE";
    if (body.visitId) {
      const v = await import_prisma.prisma.visit.findUnique({ where: { id: body.visitId }, select: { patientId: true } });
      if (!v) throw (0, import_errors.notFound)("\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
      patientId = v.patientId;
    }
    if (body.labOrderId) {
      const o = await import_prisma.prisma.labOrder.findUnique({ where: { id: body.labOrderId }, select: { patientId: true } });
      if (!o) throw (0, import_errors.notFound)("\u0637\u0644\u0628 \u0627\u0644\u062A\u062D\u0644\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      patientId = o.patientId;
    }
    if (!patientId && !body.expenseId) throw (0, import_errors.badRequest)("\u064A\u062C\u0628 \u0631\u0628\u0637 \u0627\u0644\u0645\u0631\u0641\u0642 \u0628\u0645\u0631\u064A\u0636 \u0623\u0648 \u0632\u064A\u0627\u0631\u0629 \u0623\u0648 \u0645\u0635\u0631\u0648\u0641");
    const originalName = Buffer.from(file.originalname, "latin1").toString("utf8").slice(0, 200);
    const key = await import_storage.storage.put(file.buffer, originalName);
    const a = await import_prisma.prisma.$transaction(async (tx) => {
      const row = await tx.attachment.create({
        data: { ...body, patientId, fileName: originalName, mimeType: file.mimetype, size: file.size, storageKey: key, uploadedById: req.ctx.userId }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "attachment.upload", entityType: "attachment", entityId: row.id, summary: originalName, after: { patientId, visitId: body.visitId, expenseId: body.expenseId, category: body.category } });
      return row;
    });
    res.status(201).json(a);
  })
);
attachmentsRouter.get(
  "/",
  (0, import_auth.requireAnyPerm)("attachments.view", "expenses.view", "insurance.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({
      patientId: import_zod.z.string().uuid().optional(),
      visitId: import_zod.z.string().uuid().optional(),
      labOrderId: import_zod.z.string().uuid().optional(),
      expenseId: import_zod.z.string().uuid().optional(),
      patientInsuranceId: import_zod.z.string().uuid().optional(),
      authorizationId: import_zod.z.string().uuid().optional(),
      claimId: import_zod.z.string().uuid().optional()
    }), req.query);
    if (!Object.values(q).some(Boolean)) throw (0, import_errors.badRequest)("\u062D\u062F\u062F \u0627\u0644\u0645\u0631\u064A\u0636 \u0623\u0648 \u0627\u0644\u0632\u064A\u0627\u0631\u0629");
    if (q.expenseId ? !(0, import_context.can)(req.ctx, "expenses.view") : !(0, import_context.can)(req.ctx, "attachments.view") && !(insuranceLinked(q) && (0, import_context.can)(req.ctx, "insurance.view"))) throw (0, import_errors.forbidden)();
    const where = { deletedAt: null, ...q };
    res.json(await import_prisma.prisma.attachment.findMany({ where, orderBy: { createdAt: "desc" } }));
  })
);
attachmentsRouter.get(
  "/:id/file",
  (0, import_auth.requireAnyPerm)("attachments.view", "expenses.view", "insurance.view"),
  (0, import_http.ah)(async (req, res) => {
    const a = await import_prisma.prisma.attachment.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!a) throw (0, import_errors.notFound)();
    if (!canView(req.ctx, a)) throw (0, import_errors.forbidden)();
    if (!await import_storage.storage.exists(a.storageKey)) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0644\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0639\u0644\u0649 \u0627\u0644\u062E\u0627\u062F\u0645");
    res.setHeader("Content-Type", a.mimeType);
    res.setHeader("Content-Disposition", `${req.query.download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(a.fileName)}`);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    import_storage.storage.stream(a.storageKey).pipe(res);
  })
);
attachmentsRouter.delete(
  "/:id",
  (0, import_auth.requireAnyPerm)("attachments.upload", "expenses.manage", "insurance.update"),
  (0, import_http.ah)(async (req, res) => {
    const a = await import_prisma.prisma.attachment.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!a) throw (0, import_errors.notFound)();
    if (a.expenseId ? !(0, import_context.can)(req.ctx, "expenses.manage") : !(0, import_context.can)(req.ctx, "attachments.upload") && !(insuranceLinked(a) && (0, import_context.can)(req.ctx, "insurance.update"))) throw (0, import_errors.forbidden)();
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.attachment.update({ where: { id: a.id }, data: { deletedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "attachment.remove", entityType: "attachment", entityId: a.id, summary: a.fileName });
    });
    res.json({ ok: true });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  attachmentsRouter
});
