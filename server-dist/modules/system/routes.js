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
  auditRouter: () => auditRouter,
  notificationsRouter: () => notificationsRouter,
  searchRouter: () => searchRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_context = require("../../auth/context");
var import_routes = require("../patients/routes");
const notificationsRouter = (0, import_express.Router)();
notificationsRouter.get(
  "/",
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ unread: import_zod.z.enum(["true", "false"]).optional() }), req.query);
    const where = { userId: req.ctx.userId, ...q.unread === "true" && { readAt: null } };
    const [items, total, unread] = await Promise.all([
      import_prisma.prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, ...(0, import_http.paginate)(q) }),
      import_prisma.prisma.notification.count({ where }),
      import_prisma.prisma.notification.count({ where: { userId: req.ctx.userId, readAt: null } })
    ]);
    res.json({ ...(0, import_http.paged)(items, total, q), unread });
  })
);
notificationsRouter.get(
  "/unread-count",
  (0, import_http.ah)(async (req, res) => {
    res.json({ count: await import_prisma.prisma.notification.count({ where: { userId: req.ctx.userId, readAt: null } }) });
  })
);
notificationsRouter.post(
  "/read-all",
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.notification.updateMany({ where: { userId: req.ctx.userId, readAt: null }, data: { readAt: /* @__PURE__ */ new Date() } });
    res.json({ ok: true });
  })
);
notificationsRouter.post(
  "/:id/read",
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.notification.updateMany({ where: { id: req.params.id, userId: req.ctx.userId }, data: { readAt: /* @__PURE__ */ new Date() } });
    res.json({ ok: true });
  })
);
const auditRouter = (0, import_express.Router)();
auditRouter.get(
  "/",
  (0, import_auth.requirePerm)("audit.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(
      import_http.pageQuery.extend({ userId: import_zod.z.string().uuid().optional(), entityType: import_zod.z.string().max(40).optional(), entityId: import_zod.z.string().max(60).optional(), action: import_zod.z.string().max(60).optional(), from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }),
      req.query
    );
    const where = {
      ...q.userId && { userId: q.userId },
      ...q.entityType && { entityType: q.entityType },
      ...q.entityId && { entityId: q.entityId },
      ...q.action && { action: { startsWith: q.action } },
      ...q.from && { createdAt: (({ from, to }) => ({ gte: from, lte: to }))((0, import_dates.rangeFromQuery)(q.from, q.to)) },
      ...q.q && { OR: [{ summary: { contains: q.q, mode: "insensitive" } }, { userName: { contains: q.q, mode: "insensitive" } }, { action: { contains: q.q } }] }
    };
    const [items, total] = await Promise.all([import_prisma.prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, ...(0, import_http.paginate)(q) }), import_prisma.prisma.auditLog.count({ where })]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
auditRouter.get(
  "/facets",
  (0, import_auth.requirePerm)("audit.view"),
  (0, import_http.ah)(async (_req, res) => {
    const [entities, actions] = await Promise.all([
      import_prisma.prisma.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true } }),
      import_prisma.prisma.auditLog.findMany({ distinct: ["action"], select: { action: true } })
    ]);
    res.json({ entityTypes: entities.map((e) => e.entityType).sort(), actions: actions.map((a) => a.action).sort() });
  })
);
const searchRouter = (0, import_express.Router)();
searchRouter.get(
  "/",
  import_auth.requireStaff,
  (0, import_http.ah)(async (req, res) => {
    const { q } = (0, import_validate.parse)(import_zod.z.object({ q: import_zod.z.string().trim().min(2).max(100) }), req.query);
    const ctx = req.ctx;
    const take = 6;
    const ci = { contains: q, mode: "insensitive" };
    const [patients, invoices, appointments, staff, inventory, suppliers] = await Promise.all([
      (0, import_context.can)(ctx, "patients.view") ? import_prisma.prisma.patient.findMany({ where: (0, import_routes.patientSearchWhere)(q), select: import_routes.patientListSelect, take }) : [],
      (0, import_context.can)(ctx, "invoices.view") ? import_prisma.prisma.invoice.findMany({ where: { OR: [{ invoiceNumber: ci }, { patient: { fullName: ci } }] }, select: { id: true, invoiceNumber: true, status: true, total: true, balance: true, patient: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take }) : [],
      (0, import_context.can)(ctx, "appointments.view") ? import_prisma.prisma.appointment.findMany({ where: { startAt: { gte: new Date(Date.now() - 7 * 864e5) }, OR: [{ patient: { fullName: ci } }, { patient: { phone: { contains: q } } }] }, select: { id: true, startAt: true, status: true, patient: { select: { fullName: true } }, doctor: { select: { fullName: true } } }, orderBy: { startAt: "asc" }, take }) : [],
      (0, import_context.can)(ctx, "users.view") ? import_prisma.prisma.user.findMany({ where: { deletedAt: null, OR: [{ fullName: ci }, { username: ci }, { phone: { contains: q } }] }, select: { id: true, fullName: true, staffType: true, role: { select: { name: true } } }, take }) : [],
      (0, import_context.can)(ctx, "inventory.view") ? import_prisma.prisma.inventoryItem.findMany({ where: { deletedAt: null, OR: [{ name: ci }, { sku: ci }, { barcode: q }] }, select: { id: true, name: true, sku: true, quantity: true }, take }) : [],
      (0, import_context.can)(ctx, "suppliers.view") ? import_prisma.prisma.supplier.findMany({ where: { deletedAt: null, OR: [{ name: ci }, { phone: { contains: q } }] }, select: { id: true, name: true, phone: true }, take }) : []
    ]);
    res.json({ patients, invoices, appointments, staff, inventory, suppliers });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  auditRouter,
  notificationsRouter,
  searchRouter
});
