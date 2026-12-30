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
  usersRouter: () => usersRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_bcryptjs = __toESM(require("bcryptjs"));
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_routes = require("../auth/routes");
var import_permissions = require("../../auth/permissions");
const usersRouter = (0, import_express.Router)();
const publicSelect = {
  id: true,
  username: true,
  fullName: true,
  phone: true,
  email: true,
  staffType: true,
  specialty: true,
  licenseNumber: true,
  isActive: true,
  loginEnabled: true,
  lastLoginAt: true,
  createdAt: true,
  branchId: true,
  mustChangePassword: true,
  lockedUntil: true,
  role: { select: { id: true, key: true, name: true } }
};
const baseFields = {
  fullName: import_zod.z.string().trim().min(2, "\u0627\u0644\u0627\u0633\u0645 \u0645\u0637\u0644\u0648\u0628").max(120),
  phone: (0, import_http.nullableStr)(30),
  email: import_zod.z.preprocess((v) => v === "" ? null : v, import_zod.z.string().email("\u0628\u0631\u064A\u062F \u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D").max(120).nullable().optional()),
  roleId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062F\u0648\u0631"),
  staffType: import_zod.z.nativeEnum(import_client.StaffType),
  specialty: (0, import_http.nullableStr)(120),
  licenseNumber: (0, import_http.nullableStr)(60),
  isActive: import_zod.z.boolean().optional(),
  loginEnabled: import_zod.z.boolean().optional()
};
usersRouter.get(
  "/lookup",
  import_auth.requireStaff,
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_zod.z.object({ staffType: import_zod.z.nativeEnum(import_client.StaffType).optional() }), req.query);
    const users = await import_prisma.prisma.user.findMany({
      where: { isActive: true, deletedAt: null, ...q.staffType ? { staffType: q.staffType } : {} },
      select: { id: true, fullName: true, staffType: true, specialty: true },
      orderBy: { fullName: "asc" }
    });
    res.json(users);
  })
);
usersRouter.get(
  "/",
  (0, import_auth.requirePerm)("users.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(
      import_http.pageQuery.extend({ staffType: import_zod.z.nativeEnum(import_client.StaffType).optional(), roleId: import_zod.z.string().uuid().optional(), active: import_zod.z.enum(["true", "false"]).optional() }),
      req.query
    );
    const where = {
      deletedAt: null,
      ...q.staffType && { staffType: q.staffType },
      ...q.roleId && { roleId: q.roleId },
      ...q.active && { isActive: q.active === "true" },
      ...q.q && {
        OR: [
          { fullName: { contains: q.q, mode: "insensitive" } },
          { username: { contains: q.q, mode: "insensitive" } },
          { phone: { contains: q.q } }
        ]
      }
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.user.findMany({ where, select: publicSelect, orderBy: (0, import_http.sortBy)(q.sort, ["fullName", "createdAt", "lastLoginAt"], "fullName", q.sort ? q.order : "asc"), ...(0, import_http.paginate)(q) }),
      import_prisma.prisma.user.count({ where })
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
usersRouter.get(
  "/:id",
  (0, import_auth.requirePerm)("users.view"),
  (0, import_http.ah)(async (req, res) => {
    const user = await import_prisma.prisma.user.findFirst({
      where: { id: req.params.id, deletedAt: null },
      select: { ...publicSelect, permissionOverrides: true }
    });
    if (!user) throw (0, import_errors.notFound)();
    res.json(user);
  })
);
usersRouter.post(
  "/",
  (0, import_auth.requirePerm)("users.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({ ...baseFields, username: import_zod.z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645: 3-40 \u062D\u0631\u0641\u0627\u064B \u0625\u0646\u062C\u0644\u064A\u0632\u064A\u0627\u064B \u0623\u0648 \u0623\u0631\u0642\u0627\u0645"), password: import_routes.passwordSchema, mustChangePassword: import_zod.z.boolean().default(true) }),
      req.body
    );
    const { password, ...data } = body;
    const user = await import_prisma.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: { ...data, passwordHash: await import_bcryptjs.default.hash(password, 12), branchId: req.ctx.branchId },
        select: publicSelect
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "user.create", entityType: "user", entityId: u.id, summary: `\u0625\u0646\u0634\u0627\u0621 \u0645\u0633\u062A\u062E\u062F\u0645 ${u.username}`, after: u });
      return u;
    });
    res.status(201).json(user);
  })
);
usersRouter.put(
  "/:id",
  (0, import_auth.requirePerm)("users.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object(baseFields).partial(), req.body);
    const before = await import_prisma.prisma.user.findFirst({ where: { id: req.params.id, deletedAt: null }, select: publicSelect });
    if (!before) throw (0, import_errors.notFound)();
    if (req.params.id === req.ctx.userId && (body.isActive === false || body.loginEnabled === false)) {
      throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646\u0643 \u062A\u0639\u0637\u064A\u0644 \u062D\u0633\u0627\u0628\u0643 \u0627\u0644\u062D\u0627\u0644\u064A");
    }
    const user = await import_prisma.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({ where: { id: req.params.id }, data: body, select: publicSelect });
      if (body.isActive === false || body.loginEnabled === false) {
        await tx.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: /* @__PURE__ */ new Date() } });
      }
      await (0, import_audit.audit)(tx, req.ctx, {
        action: before.role.id !== u.role.id ? "user.role_change" : "user.update",
        entityType: "user",
        entityId: u.id,
        summary: `\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 ${u.username}`,
        before,
        after: u
      });
      return u;
    });
    res.json(user);
  })
);
usersRouter.post(
  "/:id/reset-password",
  (0, import_auth.requirePerm)("users.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ password: import_routes.passwordSchema }), req.body);
    await import_prisma.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: req.params.id },
        data: { passwordHash: await import_bcryptjs.default.hash(body.password, 12), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null }
      });
      await tx.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "user.password_reset", entityType: "user", entityId: u.id, summary: `\u0625\u0639\u0627\u062F\u0629 \u062A\u0639\u064A\u064A\u0646 \u0643\u0644\u0645\u0629 \u0645\u0631\u0648\u0631 ${u.username}` });
    });
    res.json({ ok: true });
  })
);
usersRouter.put(
  "/:id/permissions",
  (0, import_auth.requirePerm)("roles.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({ overrides: import_zod.z.array(import_zod.z.object({ permissionKey: import_zod.z.enum(import_permissions.ALL_PERMISSIONS), allow: import_zod.z.boolean() })).max(200) }),
      req.body
    );
    const userId = req.params.id;
    await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.userPermissionOverride.findMany({ where: { userId } });
      await tx.userPermissionOverride.deleteMany({ where: { userId } });
      if (body.overrides.length) await tx.userPermissionOverride.createMany({ data: body.overrides.map((o) => ({ ...o, userId })) });
      await (0, import_audit.audit)(tx, req.ctx, {
        action: "user.permissions_change",
        entityType: "user",
        entityId: userId,
        summary: "\u062A\u0639\u062F\u064A\u0644 \u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0645\u0633\u062A\u062E\u062F\u0645",
        before: { overrides: before.map((o) => ({ permissionKey: o.permissionKey, allow: o.allow })) },
        after: { overrides: body.overrides }
      });
    });
    res.json({ ok: true });
  })
);
usersRouter.delete(
  "/:id",
  (0, import_auth.requirePerm)("users.manage"),
  (0, import_http.ah)(async (req, res) => {
    if (req.params.id === req.ctx.userId) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646\u0643 \u0623\u0631\u0634\u0641\u0629 \u062D\u0633\u0627\u0628\u0643 \u0627\u0644\u062D\u0627\u0644\u064A");
    await import_prisma.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({ where: { id: req.params.id }, data: { deletedAt: /* @__PURE__ */ new Date(), isActive: false } });
      await tx.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "user.archive", entityType: "user", entityId: u.id, summary: `\u0623\u0631\u0634\u0641\u0629 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 ${u.username}` });
    });
    res.json({ ok: true });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  usersRouter
});
