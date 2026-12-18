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
var catalog_exports = {};
__export(catalog_exports, {
  catalogRouter: () => catalogRouter
});
module.exports = __toCommonJS(catalog_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
function catalogRouter(cfg) {
  const r = (0, import_express.Router)();
  const idField = cfg.idField ?? "id";
  const delegate = () => import_prisma.prisma[cfg.model];
  r.get(
    "/",
    import_auth.requireStaff,
    (0, import_http.ah)(async (req, res) => {
      const q = (0, import_validate.parse)(import_zod.z.object({ all: import_zod.z.enum(["true", "false"]).optional(), q: import_zod.z.string().trim().max(100).optional(), limit: import_zod.z.coerce.number().int().min(1).max(1e3).optional() }), req.query);
      const where = { ...cfg.baseWhere ?? {} };
      if (q.all !== "true") where.isActive = true;
      if (q.q && cfg.searchFields) where.OR = cfg.searchFields.map((f) => ({ [f]: { contains: q.q, mode: "insensitive" } }));
      res.json(await delegate().findMany({ where, orderBy: cfg.orderBy ?? { createdAt: "asc" }, include: cfg.include, take: q.limit }));
    })
  );
  r.post(
    "/",
    (0, import_auth.requirePerm)("settings.manage"),
    (0, import_http.ah)(async (req, res) => {
      const data = (0, import_validate.parse)(cfg.schema, req.body);
      const row = await import_prisma.prisma.$transaction(async (tx) => {
        const created = await tx[cfg.model].create({ data });
        await (0, import_audit.audit)(tx, req.ctx, { action: `${cfg.entity}.create`, entityType: cfg.entity, entityId: String(created[idField]), after: created });
        return created;
      });
      res.status(201).json(row);
    })
  );
  r.put(
    "/:id",
    (0, import_auth.requirePerm)("settings.manage"),
    (0, import_http.ah)(async (req, res) => {
      const data = (0, import_validate.parse)(cfg.schema.partial(), req.body);
      const where = { [idField]: req.params.id };
      const before = await delegate().findUnique({ where });
      if (!before) throw (0, import_errors.notFound)();
      const row = await import_prisma.prisma.$transaction(async (tx) => {
        const updated = await tx[cfg.model].update({ where, data });
        await (0, import_audit.audit)(tx, req.ctx, { action: `${cfg.entity}.update`, entityType: cfg.entity, entityId: req.params.id, before, after: updated });
        return updated;
      });
      res.json(row);
    })
  );
  r.delete(
    "/:id",
    (0, import_auth.requirePerm)("settings.manage"),
    (0, import_http.ah)(async (req, res) => {
      const where = { [idField]: req.params.id };
      const before = await delegate().findUnique({ where });
      if (!before) throw (0, import_errors.notFound)();
      try {
        await import_prisma.prisma.$transaction(async (tx) => {
          await tx[cfg.model].delete({ where });
          await (0, import_audit.audit)(tx, req.ctx, { action: `${cfg.entity}.delete`, entityType: cfg.entity, entityId: req.params.id, before });
        });
        return res.json({ deleted: true });
      } catch (e) {
        if (!(e instanceof import_client.Prisma.PrismaClientKnownRequestError) || !["P2003", "P2014"].includes(e.code)) throw e;
      }
      await import_prisma.prisma.$transaction(async (tx) => {
        const updated = await tx[cfg.model].update({ where, data: { isActive: false } });
        await (0, import_audit.audit)(tx, req.ctx, { action: `${cfg.entity}.deactivate`, entityType: cfg.entity, entityId: req.params.id, summary: "\u0645\u0633\u062A\u062E\u062F\u0645 \u0641\u064A \u0633\u062C\u0644\u0627\u062A \u0633\u0627\u0628\u0642\u0629 \u2014 \u062A\u0645 \u0627\u0644\u062A\u0639\u0637\u064A\u0644 \u0628\u062F\u0644 \u0627\u0644\u062D\u0630\u0641", after: updated });
      });
      res.json({ deleted: false, deactivated: true });
    })
  );
  return r;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  catalogRouter
});
