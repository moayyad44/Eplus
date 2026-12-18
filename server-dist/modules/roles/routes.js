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
  rolesRouter: () => rolesRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_permissions = require("../../auth/permissions");
const rolesRouter = (0, import_express.Router)();
const permKey = import_zod.z.enum(import_permissions.ALL_PERMISSIONS);
rolesRouter.get(
  "/permissions",
  (0, import_auth.requireAnyPerm)("roles.manage", "users.view"),
  (0, import_http.ah)(async (_req, res) => {
    res.json(Object.entries(import_permissions.PERMISSIONS).map(([key, v]) => ({ key, ...v })));
  })
);
rolesRouter.get(
  "/",
  (0, import_auth.requireAnyPerm)("roles.manage", "users.view", "users.manage"),
  (0, import_http.ah)(async (_req, res) => {
    const roles = await import_prisma.prisma.role.findMany({
      include: { permissions: { select: { permissionKey: true } }, _count: { select: { users: { where: { deletedAt: null } } } } },
      orderBy: { createdAt: "asc" }
    });
    res.json(roles.map((r) => ({ ...r, permissions: r.permissions.map((p) => p.permissionKey), userCount: r._count.users, _count: void 0 })));
  })
);
const roleBody = import_zod.z.object({
  name: import_zod.z.string().trim().min(2).max(60),
  description: import_zod.z.string().trim().max(300).nullable().optional(),
  permissions: import_zod.z.array(permKey).max(200)
});
rolesRouter.post(
  "/",
  (0, import_auth.requirePerm)("roles.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(roleBody.extend({ key: import_zod.z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,40}$/, "\u0627\u0644\u0645\u0639\u0631\u0641: \u0623\u062D\u0631\u0641 \u0625\u0646\u062C\u0644\u064A\u0632\u064A\u0629 \u0635\u063A\u064A\u0631\u0629 \u0648\u0623\u0631\u0642\u0627\u0645") }), req.body);
    const role = await import_prisma.prisma.$transaction(async (tx) => {
      const r = await tx.role.create({
        data: { key: body.key, name: body.name, description: body.description, permissions: { create: body.permissions.map((permissionKey) => ({ permissionKey })) } }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "role.create", entityType: "role", entityId: r.id, summary: `\u0625\u0646\u0634\u0627\u0621 \u062F\u0648\u0631 ${r.name}`, after: body });
      return r;
    });
    res.status(201).json(role);
  })
);
rolesRouter.put(
  "/:id",
  (0, import_auth.requirePerm)("roles.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(roleBody, req.body);
    const before = await import_prisma.prisma.role.findUnique({ where: { id: req.params.id }, include: { permissions: true } });
    if (!before) throw (0, import_errors.notFound)();
    if (before.key === "admin" && !["roles.manage", "users.manage"].every((p) => body.permissions.includes(p))) {
      throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0632\u0627\u0644\u0629 \u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0625\u062F\u0627\u0631\u0629 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645\u064A\u0646 \u0648\u0627\u0644\u0623\u062F\u0648\u0627\u0631 \u0645\u0646 \u062F\u0648\u0631 \u0627\u0644\u0645\u062F\u064A\u0631");
    }
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.role.update({ where: { id: before.id }, data: { name: body.name, description: body.description } });
      await tx.rolePermission.deleteMany({ where: { roleId: before.id } });
      await tx.rolePermission.createMany({ data: body.permissions.map((permissionKey) => ({ roleId: before.id, permissionKey })) });
      const old = before.permissions.map((p) => p.permissionKey);
      await (0, import_audit.audit)(tx, req.ctx, {
        action: "role.permissions_change",
        entityType: "role",
        entityId: before.id,
        summary: `\u062A\u0639\u062F\u064A\u0644 \u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0627\u0644\u062F\u0648\u0631 ${body.name}`,
        before: { name: before.name, added: [], removed: old.filter((p) => !body.permissions.includes(p)) },
        after: { name: body.name, added: body.permissions.filter((p) => !old.includes(p)), removed: [] }
      });
    });
    res.json({ ok: true });
  })
);
rolesRouter.delete(
  "/:id",
  (0, import_auth.requirePerm)("roles.manage"),
  (0, import_http.ah)(async (req, res) => {
    const role = await import_prisma.prisma.role.findUnique({ where: { id: req.params.id }, include: { _count: { select: { users: true } } } });
    if (!role) throw (0, import_errors.notFound)();
    if (role.isSystem) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u062F\u0648\u0631 \u0623\u0633\u0627\u0633\u064A \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645");
    if (role._count.users) throw (0, import_errors.conflict)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u062F\u0648\u0631 \u0645\u0631\u062A\u0628\u0637 \u0628\u0645\u0633\u062A\u062E\u062F\u0645\u064A\u0646");
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.role.delete({ where: { id: role.id } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "role.delete", entityType: "role", entityId: role.id, summary: `\u062D\u0630\u0641 \u0627\u0644\u062F\u0648\u0631 ${role.name}` });
    });
    res.json({ ok: true });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  rolesRouter
});
