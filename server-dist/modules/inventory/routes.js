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
  ensureActiveItems: () => ensureActiveItems,
  inventoryRouter: () => inventoryRouter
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
var import_counters = require("../../lib/counters");
var import_money = require("../../lib/money");
var import_settings = require("../../lib/settings");
var import_service = require("./service");
const inventoryRouter = (0, import_express.Router)();
async function ensureActiveItems(ids) {
  const off = await import_prisma.prisma.inventoryItem.findMany({ where: { id: { in: ids }, isActive: false }, select: { name: true } });
  if (off.length) throw (0, import_errors.badRequest)(`\u0627\u0644\u0635\u0646\u0641 \u0645\u0648\u0642\u0648\u0641: ${off.map((i) => i.name).join("\u060C ")}. \u0641\u0639\u0651\u0644\u0647 \u0623\u0648\u0644\u0627\u064B`);
}
const itemBody = import_zod.z.object({
  name: import_zod.z.string().trim().min(2, "\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641 \u0645\u0637\u0644\u0648\u0628").max(150),
  sku: import_zod.z.string().trim().toUpperCase().min(1, "SKU \u0645\u0637\u0644\u0648\u0628").max(40),
  barcode: (0, import_http.nullableStr)(60),
  categoryId: import_zod.z.string().uuid().nullable().optional(),
  unitId: import_zod.z.string().uuid().nullable().optional(),
  minQuantity: import_zod.z.coerce.number().min(0).max(1e6).default(0),
  purchasePrice: import_zod.z.coerce.number().min(0).max(1e6).default(0),
  salePrice: import_zod.z.preprocess((v) => v === "" ? null : v, import_zod.z.coerce.number().min(0).max(1e6).nullable().optional()),
  supplierId: import_zod.z.string().uuid().nullable().optional(),
  expiryDate: import_http.optionalDate,
  batchNumber: (0, import_http.nullableStr)(60),
  location: (0, import_http.nullableStr)(100),
  notes: (0, import_http.nullableStr)(1e3),
  isActive: import_zod.z.boolean().optional()
});
const itemInclude = {
  category: { select: { id: true, name: true } },
  unit: { select: { id: true, name: true, symbol: true } },
  supplier: { select: { id: true, name: true } }
};
inventoryRouter.get(
  "/items",
  (0, import_auth.requirePerm)("inventory.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(
      import_http.pageQuery.extend({
        categoryId: import_zod.z.string().uuid().optional(),
        supplierId: import_zod.z.string().uuid().optional(),
        warehouseId: import_zod.z.string().uuid().optional(),
        filter: import_zod.z.enum(["all", "low", "out", "expiring", "expired", "inactive"]).default("all")
      }),
      req.query
    );
    const { expiryAlertDays } = await (0, import_settings.getSetting)("inventory");
    const today = (0, import_dates.dateOnly)();
    let idFilter;
    if (q.filter === "low") {
      const rows2 = await import_prisma.prisma.$queryRaw`SELECT id FROM inventory_items WHERE "deletedAt" IS NULL AND "isActive" AND quantity <= "minQuantity"`;
      idFilter = rows2.map((r) => r.id);
    }
    let inWarehouse;
    if (q.warehouseId) {
      const rows2 = await import_prisma.prisma.warehouseStock.findMany({ where: { warehouseId: q.warehouseId, quantity: { gt: 0 } }, select: { itemId: true, quantity: true } });
      inWarehouse = new Map(rows2.map((r) => [r.itemId, r.quantity]));
      idFilter = (idFilter ?? rows2.map((r) => r.itemId)).filter((id) => inWarehouse.has(id));
    }
    const where = {
      deletedAt: null,
      isActive: q.filter !== "inactive",
      ...idFilter && { id: { in: idFilter } },
      ...q.filter === "out" && { quantity: { lte: 0 } },
      ...q.filter === "expiring" && { expiryDate: { gte: today, lte: (0, import_dates.addDays)(today, expiryAlertDays) } },
      ...q.filter === "expired" && { expiryDate: { lt: today } },
      ...q.categoryId && { categoryId: q.categoryId },
      ...q.supplierId && { supplierId: q.supplierId },
      ...q.q && { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { sku: { contains: q.q, mode: "insensitive" } }, { barcode: q.q }, { batchNumber: { contains: q.q, mode: "insensitive" } }] }
    };
    const [items, total, value] = await Promise.all([
      import_prisma.prisma.inventoryItem.findMany({ where, include: itemInclude, orderBy: (0, import_http.sortBy)(q.sort, ["name", "quantity", "expiryDate", "sku", "createdAt"], "name", q.sort ? q.order : "asc"), ...(0, import_http.paginate)(q) }),
      import_prisma.prisma.inventoryItem.count({ where }),
      q.warehouseId ? import_prisma.prisma.$queryRaw`SELECT SUM(s.quantity * i."purchasePrice") AS v FROM warehouse_stock s JOIN inventory_items i ON i.id = s."itemId" WHERE i."deletedAt" IS NULL AND i."isActive" AND s."warehouseId" = ${q.warehouseId}` : import_prisma.prisma.$queryRaw`SELECT SUM(quantity * "purchasePrice") AS v FROM inventory_items WHERE "deletedAt" IS NULL AND "isActive"`
    ]);
    const rows = inWarehouse ? items.map((i) => ({ ...i, warehouseQuantity: inWarehouse.get(i.id) ?? 0 })) : items;
    res.json({ ...(0, import_http.paged)(rows, total, q), stockValue: (0, import_money.D)(value[0]?.v).toNumber() });
  })
);
inventoryRouter.get(
  "/items/:id",
  (0, import_auth.requirePerm)("inventory.view"),
  (0, import_http.ah)(async (req, res) => {
    const item = await import_prisma.prisma.inventoryItem.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: {
        ...itemInclude,
        transactions: { orderBy: { createdAt: "desc" }, take: 50, include: { warehouse: { select: { id: true, name: true } } } },
        stocks: { where: { quantity: { not: 0 } }, include: { warehouse: { select: { id: true, name: true, code: true, isDefault: true } } }, orderBy: { warehouse: { name: "asc" } } }
      }
    });
    if (!item) throw (0, import_errors.notFound)("\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    res.json(item);
  })
);
inventoryRouter.post(
  "/items",
  (0, import_auth.requirePerm)("inventory.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(itemBody.extend({ openingQuantity: import_zod.z.coerce.number().min(0).max(1e6).default(0), openingWarehouseId: import_zod.z.string().uuid().nullable().optional() }), req.body);
    const { openingQuantity, openingWarehouseId, ...data } = body;
    const item = await import_prisma.prisma.$transaction(async (tx) => {
      const created = await tx.inventoryItem.create({ data: { ...data, expiryDate: data.expiryDate ? (0, import_dates.dateOnly)(data.expiryDate) : data.expiryDate } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "inventory_item.create", entityType: "inventory_item", entityId: created.id, summary: created.name, after: created });
      if (openingQuantity > 0) {
        await (0, import_service.recordMovement)(tx, req.ctx, {
          itemId: created.id,
          type: "RECEIPT",
          quantity: openingQuantity,
          warehouseId: openingWarehouseId,
          unitCost: data.purchasePrice,
          reason: "\u0631\u0635\u064A\u062F \u0627\u0641\u062A\u062A\u0627\u062D\u064A",
          batchNumber: data.batchNumber,
          expiryDate: created.expiryDate
        });
      }
      return created;
    });
    res.status(201).json(item);
  })
);
inventoryRouter.put(
  "/items/:id",
  (0, import_auth.requirePerm)("inventory.manage"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(itemBody.partial(), req.body);
    const item = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.inventoryItem.findFirst({ where: { id: req.params.id, deletedAt: null } });
      if (!before) throw (0, import_errors.notFound)();
      const updated = await tx.inventoryItem.update({ where: { id: before.id }, data: { ...data, ...data.expiryDate && { expiryDate: (0, import_dates.dateOnly)(data.expiryDate) } } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "inventory_item.update", entityType: "inventory_item", entityId: before.id, before, after: updated });
      return updated;
    });
    res.json(item);
  })
);
inventoryRouter.delete(
  "/items/:id",
  (0, import_auth.requirePerm)("inventory.manage"),
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findFirst({ where: { id: req.params.id, deletedAt: null } });
      if (!item) throw (0, import_errors.notFound)();
      if ((0, import_money.D)(item.quantity).gt(0)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0631\u0634\u0641\u0629 \u0635\u0646\u0641 \u0644\u0647 \u0631\u0635\u064A\u062F. \u0642\u0645 \u0628\u0635\u0631\u0641 \u0623\u0648 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0643\u0645\u064A\u0629 \u0623\u0648\u0644\u0627\u064B");
      await tx.inventoryItem.update({ where: { id: item.id }, data: { deletedAt: /* @__PURE__ */ new Date(), isActive: false } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "inventory_item.archive", entityType: "inventory_item", entityId: item.id, summary: item.name });
    });
    res.json({ ok: true });
  })
);
const MANUAL_TYPES = ["RECEIPT", "ISSUE", "CONSUMPTION", "RETURN", "ADJUSTMENT"];
inventoryRouter.post(
  "/transactions",
  (0, import_auth.requirePerm)("inventory.transact"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({
        itemId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0635\u0646\u0641"),
        type: import_zod.z.enum(MANUAL_TYPES),
        warehouseId: import_zod.z.string().uuid().nullable().optional(),
        quantity: import_zod.z.coerce.number().refine((v) => v !== 0, "\u0627\u0644\u0643\u0645\u064A\u0629 \u0645\u0637\u0644\u0648\u0628\u0629").refine((v) => Math.abs(v) <= 1e6, "\u0627\u0644\u0643\u0645\u064A\u0629 \u0643\u0628\u064A\u0631\u0629 \u062C\u062F\u0627\u064B"),
        unitCost: import_zod.z.preprocess((v) => v === "" ? null : v, import_zod.z.coerce.number().min(0).nullable().optional()),
        reason: import_zod.z.string().trim().min(2, "\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0627\u0644\u0633\u0628\u0628").max(300),
        reference: (0, import_http.nullableStr)(100),
        batchNumber: (0, import_http.nullableStr)(60),
        expiryDate: import_http.optionalDate
      }),
      req.body
    );
    if (body.type !== "ADJUSTMENT" && body.quantity < 0) throw (0, import_errors.badRequest)("\u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0645\u0648\u062C\u0628\u0629");
    await ensureActiveItems([body.itemId]);
    const txn = await import_prisma.prisma.$transaction((tx) => (0, import_service.recordMovement)(tx, req.ctx, { ...body, expiryDate: body.expiryDate ? (0, import_dates.dateOnly)(body.expiryDate) : null, referenceType: "manual" }));
    res.status(201).json(txn);
  })
);
inventoryRouter.get(
  "/transactions",
  (0, import_auth.requireAnyPerm)("inventory.view", "reports.inventory"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ itemId: import_zod.z.string().uuid().optional(), warehouseId: import_zod.z.string().uuid().optional(), type: import_zod.z.nativeEnum(import_client.InventoryTxnType).optional(), from: import_zod.z.string().optional(), to: import_zod.z.string().optional() }), req.query);
    const where = {
      ...q.itemId && { itemId: q.itemId },
      ...q.warehouseId && { warehouseId: q.warehouseId },
      ...q.type && { type: q.type },
      ...q.from && { createdAt: (({ from, to }) => ({ gte: from, lte: to }))((0, import_dates.rangeFromQuery)(q.from, q.to)) },
      ...q.q && { OR: [{ item: { name: { contains: q.q, mode: "insensitive" } } }, { reference: { contains: q.q, mode: "insensitive" } }, { reason: { contains: q.q, mode: "insensitive" } }] }
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.inventoryTransaction.findMany({ where, ...(0, import_http.paginate)(q), orderBy: { createdAt: "desc" }, include: { item: { select: { id: true, name: true, sku: true, unit: { select: { symbol: true, name: true } } } }, warehouse: { select: { id: true, name: true } } } }),
      import_prisma.prisma.inventoryTransaction.count({ where })
    ]);
    const users = await import_prisma.prisma.user.findMany({ where: { id: { in: [...new Set(items.map((i) => i.userId).filter(Boolean))] } }, select: { id: true, fullName: true } });
    const names = Object.fromEntries(users.map((u) => [u.id, u.fullName]));
    res.json((0, import_http.paged)(items.map((i) => ({ ...i, userName: i.userId ? names[i.userId] : null })), total, q));
  })
);
inventoryRouter.get(
  "/stock-counts",
  (0, import_auth.requireAnyPerm)("stockcount.manage", "inventory.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery, req.query);
    const [items, total] = await Promise.all([
      import_prisma.prisma.stockCount.findMany({ ...(0, import_http.paginate)(q), orderBy: { createdAt: "desc" }, include: { _count: { select: { items: true } }, warehouse: { select: { id: true, name: true } } } }),
      import_prisma.prisma.stockCount.count()
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
inventoryRouter.post(
  "/stock-counts",
  (0, import_auth.requirePerm)("stockcount.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({ title: (0, import_http.nullableStr)(120), notes: (0, import_http.nullableStr)(500), warehouseId: import_zod.z.string().uuid().nullable().optional(), categoryId: import_zod.z.string().uuid().nullable().optional(), itemIds: import_zod.z.array(import_zod.z.string().uuid()).max(5e3).optional() }),
      req.body
    );
    const sc = await import_prisma.prisma.$transaction(async (tx) => {
      const wh = await (0, import_service.resolveWarehouse)(tx, body.warehouseId);
      const items = await tx.inventoryItem.findMany({
        where: { deletedAt: null, isActive: true, ...body.itemIds?.length ? { id: { in: body.itemIds } } : {}, ...body.categoryId && { categoryId: body.categoryId } },
        select: { id: true, stocks: { where: { warehouseId: wh.id }, select: { quantity: true } } }
      });
      if (!items.length) throw (0, import_errors.badRequest)("\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u0635\u0646\u0627\u0641 \u0644\u0644\u062C\u0631\u062F");
      const n = await (0, import_counters.nextCounter)(tx, "stock_count");
      const created = await tx.stockCount.create({
        data: {
          countNumber: `SC-${(0, import_counters.pad)(n, 5)}`,
          title: body.title,
          notes: body.notes,
          warehouseId: wh.id,
          createdById: req.ctx.userId,
          items: { create: items.map((i) => ({ itemId: i.id, systemQuantity: i.stocks[0]?.quantity ?? 0 })) }
        }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "stock_count.create", entityType: "stock_count", entityId: created.id, summary: `${created.countNumber} \u2014 ${wh.name} (${items.length} \u0635\u0646\u0641)` });
      return created;
    });
    res.status(201).json(sc);
  })
);
inventoryRouter.get(
  "/stock-counts/:id",
  (0, import_auth.requireAnyPerm)("stockcount.manage", "inventory.view"),
  (0, import_http.ah)(async (req, res) => {
    const sc = await import_prisma.prisma.stockCount.findUnique({
      where: { id: req.params.id },
      include: { warehouse: { select: { id: true, name: true } }, items: { include: { item: { select: { id: true, name: true, sku: true, location: true, quantity: true, purchasePrice: true, unit: { select: { symbol: true, name: true } } } } }, orderBy: { item: { name: "asc" } } } }
    });
    if (!sc) throw (0, import_errors.notFound)();
    res.json(sc);
  })
);
inventoryRouter.put(
  "/stock-counts/:id/items",
  (0, import_auth.requirePerm)("stockcount.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ items: import_zod.z.array(import_zod.z.object({ id: import_zod.z.string().uuid(), countedQuantity: import_zod.z.coerce.number().min(0).nullable(), notes: (0, import_http.nullableStr)(300) })).max(5e3) }), req.body);
    await import_prisma.prisma.$transaction(async (tx) => {
      const sc = await tx.stockCount.findUnique({ where: { id: req.params.id } });
      if (!sc) throw (0, import_errors.notFound)();
      if (sc.status !== "IN_PROGRESS") throw (0, import_errors.badRequest)("\u062C\u0644\u0633\u0629 \u0627\u0644\u062C\u0631\u062F \u0645\u063A\u0644\u0642\u0629");
      for (const it of body.items) {
        const row = await tx.stockCountItem.findFirst({ where: { id: it.id, stockCountId: sc.id } });
        if (!row) throw (0, import_errors.badRequest)("\u0628\u0646\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
        await tx.stockCountItem.update({
          where: { id: row.id },
          data: { countedQuantity: it.countedQuantity, notes: it.notes, difference: it.countedQuantity == null ? null : (0, import_money.D)(it.countedQuantity).sub(row.systemQuantity) }
        });
      }
    });
    res.json({ ok: true });
  })
);
inventoryRouter.post(
  "/stock-counts/:id/approve",
  (0, import_auth.requirePerm)("stockcount.approve"),
  (0, import_http.ah)(async (req, res) => {
    const result = await import_prisma.prisma.$transaction(async (tx) => {
      const sc = await tx.stockCount.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!sc) throw (0, import_errors.notFound)();
      if (sc.status !== "IN_PROGRESS") throw (0, import_errors.badRequest)("\u062C\u0644\u0633\u0629 \u0627\u0644\u062C\u0631\u062F \u0645\u063A\u0644\u0642\u0629");
      if (sc.items.some((i) => i.countedQuantity == null)) throw (0, import_errors.badRequest)("\u0623\u062F\u062E\u0644 \u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0641\u0639\u0644\u064A\u0629 \u0644\u062C\u0645\u064A\u0639 \u0627\u0644\u0623\u0635\u0646\u0627\u0641 \u0642\u0628\u0644 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F");
      let adjusted = 0;
      for (const i of sc.items) {
        const diff = (0, import_money.D)(i.countedQuantity).sub(i.systemQuantity);
        if (diff.eq(0)) continue;
        await (0, import_service.recordMovement)(tx, req.ctx, { itemId: i.itemId, type: "STOCK_COUNT", quantity: diff, warehouseId: sc.warehouseId, reason: `\u0627\u0639\u062A\u0645\u0627\u062F \u062C\u0631\u062F ${sc.countNumber}`, reference: sc.countNumber, referenceType: "stock_count", referenceId: sc.id });
        adjusted++;
      }
      await tx.stockCount.update({ where: { id: sc.id }, data: { status: "APPROVED", approvedById: req.ctx.userId, approvedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "stock_count.approve", entityType: "stock_count", entityId: sc.id, summary: `\u0627\u0639\u062A\u0645\u0627\u062F ${sc.countNumber}: \u062A\u0639\u062F\u064A\u0644 ${adjusted} \u0635\u0646\u0641` });
      return { adjusted };
    });
    res.json(result);
  })
);
inventoryRouter.post(
  "/stock-counts/:id/cancel",
  (0, import_auth.requirePerm)("stockcount.manage"),
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.$transaction(async (tx) => {
      const sc = await tx.stockCount.findUnique({ where: { id: req.params.id } });
      if (!sc) throw (0, import_errors.notFound)();
      if (sc.status !== "IN_PROGRESS") throw (0, import_errors.badRequest)("\u062C\u0644\u0633\u0629 \u0627\u0644\u062C\u0631\u062F \u0645\u063A\u0644\u0642\u0629");
      await tx.stockCount.update({ where: { id: sc.id }, data: { status: "CANCELLED" } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "stock_count.cancel", entityType: "stock_count", entityId: sc.id, summary: sc.countNumber });
    });
    res.json({ ok: true });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ensureActiveItems,
  inventoryRouter
});
