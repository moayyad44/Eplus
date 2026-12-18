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
var warehouses_exports = {};
__export(warehouses_exports, {
  warehousesRouter: () => warehousesRouter
});
module.exports = __toCommonJS(warehouses_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_counters = require("../../lib/counters");
var import_money = require("../../lib/money");
var import_settings = require("../../lib/settings");
var import_service = require("./service");
var import_routes = require("./routes");
const warehousesRouter = (0, import_express.Router)();
const whBody = import_zod.z.object({
  name: import_zod.z.string().trim().min(2, "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0645\u0637\u0644\u0648\u0628").max(100),
  code: import_zod.z.string().trim().toUpperCase().min(1, "\u0627\u0644\u0631\u0645\u0632 \u0645\u0637\u0644\u0648\u0628").max(20).regex(/^[A-Z0-9_-]+$/, "\u0627\u0644\u0631\u0645\u0632: \u0623\u062D\u0631\u0641 \u0625\u0646\u062C\u0644\u064A\u0632\u064A\u0629 \u0648\u0623\u0631\u0642\u0627\u0645 \u0641\u0642\u0637"),
  location: (0, import_http.nullableStr)(200),
  notes: (0, import_http.nullableStr)(500)
});
warehousesRouter.get(
  "/warehouses",
  (0, import_auth.requireAnyPerm)("inventory.view", "inventory.transfer", "suppliers.manage", "stockcount.manage"),
  (0, import_http.ah)(async (_req, res) => {
    const [rows, sums, cfg] = await Promise.all([
      import_prisma.prisma.warehouse.findMany({ orderBy: [{ isDefault: "desc" }, { name: "asc" }] }),
      import_prisma.prisma.$queryRaw`
        SELECT s."warehouseId", COUNT(*) FILTER (WHERE s.quantity > 0) AS items, SUM(s.quantity * i."purchasePrice") AS value
        FROM warehouse_stock s JOIN inventory_items i ON i.id = s."itemId" WHERE i."deletedAt" IS NULL GROUP BY s."warehouseId"`,
      (0, import_settings.getSetting)("inventory")
    ]);
    res.json(rows.map((w) => {
      const s = sums.find((x) => x.warehouseId === w.id);
      return { ...w, items: Number(s?.items ?? 0), value: (0, import_money.D)(s?.value).toNumber(), isSaleWarehouse: cfg.saleWarehouseId ? cfg.saleWarehouseId === w.id : w.isDefault };
    }));
  })
);
warehousesRouter.post(
  "/warehouses",
  (0, import_auth.requirePerm)("inventory.manage"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(whBody, req.body);
    const w = await import_prisma.prisma.$transaction(async (tx) => {
      if (await tx.warehouse.findUnique({ where: { code: data.code } })) throw (0, import_errors.badRequest)("\u0627\u0644\u0631\u0645\u0632 \u0645\u0633\u062A\u062E\u062F\u0645 \u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0622\u062E\u0631");
      const created = await tx.warehouse.create({ data });
      await (0, import_audit.audit)(tx, req.ctx, { action: "warehouse.create", entityType: "warehouse", entityId: created.id, summary: created.name, after: created });
      return created;
    });
    res.status(201).json(w);
  })
);
warehousesRouter.put(
  "/warehouses/:id",
  (0, import_auth.requirePerm)("inventory.manage"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(whBody.partial().extend({ isActive: import_zod.z.boolean().optional(), isDefault: import_zod.z.literal(true).optional() }), req.body);
    const w = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.warehouse.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      if (data.code && data.code !== before.code && await tx.warehouse.findUnique({ where: { code: data.code } })) throw (0, import_errors.badRequest)("\u0627\u0644\u0631\u0645\u0632 \u0645\u0633\u062A\u062E\u062F\u0645 \u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0622\u062E\u0631");
      if (data.isActive === false) {
        if (before.isDefault) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u064A\u0642\u0627\u0641 \u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0627\u0644\u0627\u0641\u062A\u0631\u0627\u0636\u064A. \u0627\u062C\u0639\u0644 \u0645\u0633\u062A\u0648\u062F\u0639\u0627\u064B \u0622\u062E\u0631 \u0627\u0641\u062A\u0631\u0627\u0636\u064A\u0627\u064B \u0623\u0648\u0644\u0627\u064B");
        const left = await tx.warehouseStock.count({ where: { warehouseId: before.id, quantity: { gt: 0 } } });
        if (left) throw (0, import_errors.badRequest)(`\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u064A\u0642\u0627\u0641 \u0645\u0633\u062A\u0648\u062F\u0639 \u0641\u064A\u0647 \u0628\u0636\u0627\u0639\u0629 (${left} \u0635\u0646\u0641). \u0627\u0646\u0642\u0644\u0647\u0627 \u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0622\u062E\u0631 \u0623\u0648\u0644\u0627\u064B`);
        const { saleWarehouseId } = await (0, import_settings.getSetting)("inventory", tx);
        if (saleWarehouseId === before.id) throw (0, import_errors.badRequest)("\u0647\u0630\u0627 \u0645\u0633\u062A\u0648\u062F\u0639 \u0635\u0631\u0641 \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631. \u063A\u064A\u0651\u0631\u0647 \u0645\u0646 \u0627\u0644\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0623\u0648\u0644\u0627\u064B");
      }
      if (data.isDefault) {
        if (!(data.isActive ?? before.isActive)) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0627\u0644\u0627\u0641\u062A\u0631\u0627\u0636\u064A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0641\u0639\u0651\u0627\u0644\u0627\u064B");
        await tx.warehouse.updateMany({ where: { isDefault: true, id: { not: before.id } }, data: { isDefault: false } });
      }
      const updated = await tx.warehouse.update({ where: { id: before.id }, data });
      await (0, import_audit.audit)(tx, req.ctx, { action: "warehouse.update", entityType: "warehouse", entityId: before.id, summary: updated.name, before, after: updated });
      return updated;
    });
    res.json(w);
  })
);
const transferInclude = {
  fromWarehouse: { select: { id: true, name: true, code: true } },
  toWarehouse: { select: { id: true, name: true, code: true } }
};
warehousesRouter.get(
  "/transfers",
  (0, import_auth.requireAnyPerm)("inventory.view", "inventory.transfer"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ warehouseId: import_zod.z.string().uuid().optional(), from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }), req.query);
    const where = {
      ...q.warehouseId && { OR: [{ fromWarehouseId: q.warehouseId }, { toWarehouseId: q.warehouseId }] },
      ...q.from && { createdAt: (({ from, to }) => ({ gte: from, lte: to }))((0, import_dates.rangeFromQuery)(q.from, q.to)) },
      ...q.q && { OR: [{ transferNumber: { contains: q.q, mode: "insensitive" } }, { items: { some: { item: { name: { contains: q.q, mode: "insensitive" } } } } }] }
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.stockTransfer.findMany({ where, include: { ...transferInclude, _count: { select: { items: true } } }, orderBy: { createdAt: "desc" }, ...(0, import_http.paginate)(q) }),
      import_prisma.prisma.stockTransfer.count({ where })
    ]);
    const users = await import_prisma.prisma.user.findMany({ where: { id: { in: [...new Set(items.map((i) => i.createdById).filter(Boolean))] } }, select: { id: true, fullName: true } });
    res.json((0, import_http.paged)(items.map((t) => ({ ...t, createdBy: users.find((u) => u.id === t.createdById)?.fullName ?? null })), total, q));
  })
);
warehousesRouter.get(
  "/transfers/:id",
  (0, import_auth.requireAnyPerm)("inventory.view", "inventory.transfer"),
  (0, import_http.ah)(async (req, res) => {
    const t = await import_prisma.prisma.stockTransfer.findUnique({
      where: { id: req.params.id },
      include: { ...transferInclude, items: { include: { item: { select: { id: true, name: true, sku: true, unit: { select: { name: true, symbol: true } } } } }, orderBy: { item: { name: "asc" } } } }
    });
    if (!t) throw (0, import_errors.notFound)("\u0633\u0646\u062F \u0627\u0644\u0646\u0642\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    const by = t.createdById ? await import_prisma.prisma.user.findUnique({ where: { id: t.createdById }, select: { fullName: true } }) : null;
    res.json({ ...t, createdBy: by?.fullName ?? null });
  })
);
warehousesRouter.post(
  "/transfers",
  (0, import_auth.requirePerm)("inventory.transfer"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({
        fromWarehouseId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0627\u0644\u0645\u0635\u062F\u0631"),
        toWarehouseId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0627\u0644\u0645\u0633\u062A\u0644\u0645"),
        notes: (0, import_http.nullableStr)(500),
        items: import_zod.z.array(import_zod.z.object({ itemId: import_zod.z.string().uuid(), quantity: import_zod.z.coerce.number().positive("\u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631").max(1e6) })).min(1, "\u0623\u0636\u0641 \u0635\u0646\u0641\u0627\u064B \u0648\u0627\u062D\u062F\u0627\u064B \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644").max(500)
      }),
      req.body
    );
    if (body.fromWarehouseId === body.toWarehouseId) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0627\u0644\u0645\u0635\u062F\u0631 \u0648\u0627\u0644\u0645\u0633\u062A\u0644\u0645 \u0645\u062A\u0637\u0627\u0628\u0642\u0627\u0646");
    if (new Set(body.items.map((i) => i.itemId)).size !== body.items.length) throw (0, import_errors.badRequest)("\u0627\u0644\u0635\u0646\u0641 \u0645\u0643\u0631\u0631 \u0641\u064A \u0633\u0646\u062F \u0627\u0644\u0646\u0642\u0644");
    await (0, import_routes.ensureActiveItems)(body.items.map((i) => i.itemId));
    const t = await import_prisma.prisma.$transaction(async (tx) => {
      const from = await (0, import_service.resolveWarehouse)(tx, body.fromWarehouseId);
      const to = await (0, import_service.resolveWarehouse)(tx, body.toWarehouseId);
      const n = await (0, import_counters.nextCounter)(tx, "stock_transfer");
      const created = await tx.stockTransfer.create({
        data: { transferNumber: `TR-${(0, import_counters.pad)(n, 5)}`, fromWarehouseId: from.id, toWarehouseId: to.id, notes: body.notes, createdById: req.ctx.userId, items: { create: body.items } }
      });
      for (const it of [...body.items].sort((a, b) => a.itemId.localeCompare(b.itemId))) {
        const common = { itemId: it.itemId, quantity: it.quantity, reference: created.transferNumber, referenceType: "stock_transfer", referenceId: created.id };
        await (0, import_service.recordMovement)(tx, req.ctx, { ...common, type: "TRANSFER_OUT", warehouseId: from.id, reason: `\u0646\u0642\u0644 \u0625\u0644\u0649 ${to.name}` });
        await (0, import_service.recordMovement)(tx, req.ctx, { ...common, type: "TRANSFER_IN", warehouseId: to.id, reason: `\u0646\u0642\u0644 \u0645\u0646 ${from.name}` });
      }
      await (0, import_audit.audit)(tx, req.ctx, { action: "stock_transfer.create", entityType: "stock_transfer", entityId: created.id, summary: `${created.transferNumber}: ${from.name} \u2192 ${to.name} (${body.items.length} \u0635\u0646\u0641)`, after: body });
      return created;
    });
    res.status(201).json(t);
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  warehousesRouter
});
