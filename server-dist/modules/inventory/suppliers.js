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
var suppliers_exports = {};
__export(suppliers_exports, {
  purchasesRouter: () => purchasesRouter,
  suppliersRouter: () => suppliersRouter
});
module.exports = __toCommonJS(suppliers_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_counters = require("../../lib/counters");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_service = require("./service");
var import_link = require("../accounting/link");
var import_context = require("../../auth/context");
var import_settings = require("../../lib/settings");
const suppliersRouter = (0, import_express.Router)();
const supplierBody = import_zod.z.object({
  name: import_zod.z.string().trim().min(2, "\u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0631\u062F \u0645\u0637\u0644\u0648\u0628").max(150),
  phone: (0, import_http.nullableStr)(30),
  email: import_zod.z.preprocess((v) => v === "" ? null : v, import_zod.z.string().email("\u0628\u0631\u064A\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D").nullable().optional()),
  address: (0, import_http.nullableStr)(300),
  taxNumber: (0, import_http.nullableStr)(40),
  contactPerson: (0, import_http.nullableStr)(100),
  notes: (0, import_http.nullableStr)(1e3),
  isActive: import_zod.z.boolean().optional(),
  /** The supplier's own payable account (only for whoever manages the accounting settings); null = «الموردون». */
  accountId: import_zod.z.string().uuid().nullable().optional()
});
async function saveAccount(tx, ctx, s, accountId) {
  if (accountId === void 0 || !(0, import_context.can)(ctx, "accounting.settings")) return false;
  const changed = await (0, import_link.setMapping)(tx, "supplierAccounts", s.id, accountId).catch((e) => {
    throw (0, import_errors.badRequest)(e.message);
  });
  if (changed) await (0, import_audit.audit)(tx, ctx, { action: "accounting.settings", entityType: "setting", entityId: "accounting", summary: `\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0648\u0631\u062F ${s.name}` });
  return changed;
}
const accountOf = async (id) => (await (0, import_settings.getSetting)("accounting")).supplierAccounts[id] ?? null;
async function balances(ids) {
  if (!ids.length) return /* @__PURE__ */ new Map();
  const [po, pay] = await Promise.all([
    import_prisma.prisma.purchaseOrder.groupBy({ by: ["supplierId"], where: { supplierId: { in: ids }, status: "RECEIVED" }, _sum: { total: true } }),
    import_prisma.prisma.supplierPayment.groupBy({ by: ["supplierId"], where: { supplierId: { in: ids }, voidedAt: null }, _sum: { amount: true } })
  ]);
  return new Map(
    ids.map((id) => {
      const purchases = (0, import_money.num)(po.find((p) => p.supplierId === id)?._sum.total);
      const paid = (0, import_money.num)(pay.find((p) => p.supplierId === id)?._sum.amount);
      return [id, { purchases, paid, balance: (0, import_money.D)(purchases).sub(paid).toNumber() }];
    })
  );
}
suppliersRouter.get(
  "/",
  (0, import_auth.requirePerm)("suppliers.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ all: import_zod.z.enum(["true", "false"]).optional() }), req.query);
    const where = {
      deletedAt: null,
      ...q.all !== "true" && { isActive: true },
      ...q.q && { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { phone: { contains: q.q } }, { email: { contains: q.q, mode: "insensitive" } }] }
    };
    const [items, total] = await Promise.all([import_prisma.prisma.supplier.findMany({ where, orderBy: { name: "asc" }, ...(0, import_http.paginate)(q) }), import_prisma.prisma.supplier.count({ where })]);
    const b = await balances(items.map((i) => i.id));
    const accs = (await (0, import_settings.getSetting)("accounting")).supplierAccounts;
    res.json((0, import_http.paged)(items.map((i) => ({ ...i, ...b.get(i.id), accountId: accs[i.id] ?? null })), total, q));
  })
);
suppliersRouter.get(
  "/:id",
  (0, import_auth.requirePerm)("suppliers.view"),
  (0, import_http.ah)(async (req, res) => {
    const s = await import_prisma.prisma.supplier.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: {
        purchaseOrders: { orderBy: { orderDate: "desc" }, take: 100, include: { _count: { select: { items: true } } } },
        payments: { orderBy: { paidAt: "desc" }, take: 100, include: { method: { select: { name: true } }, purchaseOrder: { select: { poNumber: true } } } }
      }
    });
    if (!s) throw (0, import_errors.notFound)();
    res.json({ ...s, ...(await balances([s.id])).get(s.id), accountId: await accountOf(s.id) });
  })
);
suppliersRouter.post(
  "/",
  (0, import_auth.requirePerm)("suppliers.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { accountId, ...data } = (0, import_validate.parse)(supplierBody, req.body);
    const s = await import_prisma.prisma.$transaction(async (tx) => {
      const row = await tx.supplier.create({ data });
      await (0, import_audit.audit)(tx, req.ctx, { action: "supplier.create", entityType: "supplier", entityId: row.id, summary: row.name, after: row });
      await saveAccount(tx, req.ctx, row, accountId);
      return row;
    });
    res.status(201).json({ ...s, accountId: await accountOf(s.id) });
  })
);
suppliersRouter.put(
  "/:id",
  (0, import_auth.requirePerm)("suppliers.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { accountId, ...data } = (0, import_validate.parse)(supplierBody.partial(), req.body);
    let moved = false;
    const s = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.supplier.findFirst({ where: { id: req.params.id, deletedAt: null } });
      if (!before) throw (0, import_errors.notFound)();
      const row = await tx.supplier.update({ where: { id: before.id }, data });
      await (0, import_audit.audit)(tx, req.ctx, { action: "supplier.update", entityType: "supplier", entityId: row.id, before, after: row });
      moved = await saveAccount(tx, req.ctx, row, accountId);
      return row;
    });
    if (moved) await (0, import_link.repostSupplier)(s.id);
    res.json({ ...s, accountId: await accountOf(s.id) });
  })
);
const poBody = import_zod.z.object({
  supplierId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0645\u0648\u0631\u062F"),
  orderDate: import_http.optionalDate,
  notes: (0, import_http.nullableStr)(1e3),
  items: import_zod.z.array(import_zod.z.object({ itemId: import_zod.z.string().uuid(), quantity: import_zod.z.coerce.number().positive(), unitCost: import_zod.z.coerce.number().min(0), batchNumber: (0, import_http.nullableStr)(60), expiryDate: import_http.optionalDate })).min(1, "\u0623\u0636\u0641 \u0635\u0646\u0641\u0627\u064B \u0648\u0627\u062D\u062F\u0627\u064B \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644").max(300)
});
const poItems = (items) => items.map((i) => ({ ...i, expiryDate: i.expiryDate ? (0, import_dates.dateOnly)(i.expiryDate) : null, lineTotal: (0, import_money.r3)((0, import_money.D)(i.quantity).mul(i.unitCost)) }));
const purchasesRouter = (0, import_express.Router)();
purchasesRouter.get(
  "/",
  (0, import_auth.requirePerm)("suppliers.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ supplierId: import_zod.z.string().uuid().optional(), status: import_zod.z.enum(["DRAFT", "ORDERED", "RECEIVED", "CANCELLED"]).optional() }), req.query);
    const where = {
      ...q.supplierId && { supplierId: q.supplierId },
      ...q.status && { status: q.status },
      ...q.q && { OR: [{ poNumber: { contains: q.q, mode: "insensitive" } }, { supplier: { name: { contains: q.q, mode: "insensitive" } } }] }
    };
    const [items, total] = await Promise.all([
      import_prisma.prisma.purchaseOrder.findMany({ where, ...(0, import_http.paginate)(q), orderBy: { orderDate: "desc" }, include: { supplier: { select: { id: true, name: true } }, _count: { select: { items: true } } } }),
      import_prisma.prisma.purchaseOrder.count({ where })
    ]);
    res.json((0, import_http.paged)(items, total, q));
  })
);
purchasesRouter.get(
  "/:id",
  (0, import_auth.requirePerm)("suppliers.view"),
  (0, import_http.ah)(async (req, res) => {
    const po = await import_prisma.prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { supplier: true, items: { include: { item: { select: { id: true, name: true, sku: true, unit: { select: { symbol: true } } } } } }, payments: { where: { voidedAt: null }, include: { method: { select: { name: true } } } } }
    });
    if (!po) throw (0, import_errors.notFound)();
    const [by, moves] = await Promise.all([
      po.createdById ? import_prisma.prisma.user.findUnique({ where: { id: po.createdById }, select: { fullName: true } }) : null,
      po.status === "RECEIVED" ? import_prisma.prisma.inventoryTransaction.findMany({ where: { referenceType: "purchase_order", referenceId: po.id, type: "PURCHASE" }, orderBy: { createdAt: "desc" }, select: { createdAt: true, warehouse: { select: { name: true } } } }) : []
    ]);
    const last = moves[0]?.createdAt.getTime();
    const receivedInto = [...new Set(moves.filter((m) => Math.abs(m.createdAt.getTime() - last) < 6e4).map((m) => m.warehouse.name))];
    res.json({ ...po, createdBy: by?.fullName ?? null, receivedInto });
  })
);
purchasesRouter.post(
  "/",
  (0, import_auth.requirePerm)("suppliers.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(poBody, req.body);
    const po = await import_prisma.prisma.$transaction(async (tx) => {
      const items = poItems(body.items);
      const n = await (0, import_counters.nextCounter)(tx, "purchase_order");
      const row = await tx.purchaseOrder.create({
        data: {
          poNumber: `PO-${(0, import_counters.pad)(n, 5)}`,
          supplierId: body.supplierId,
          orderDate: body.orderDate ?? /* @__PURE__ */ new Date(),
          notes: body.notes,
          createdById: req.ctx.userId,
          total: items.reduce((a, i) => a.add(i.lineTotal), (0, import_money.D)(0)),
          items: { create: items }
        }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "purchase_order.create", entityType: "purchase_order", entityId: row.id, summary: `${row.poNumber}: ${row.total}` });
      return row;
    });
    res.status(201).json(po);
  })
);
purchasesRouter.put(
  "/:id",
  (0, import_auth.requirePerm)("suppliers.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(poBody, req.body);
    const po = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.purchaseOrder.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      if (!["DRAFT", "ORDERED"].includes(before.status)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0623\u0645\u0631 \u0634\u0631\u0627\u0621 \u0645\u0633\u062A\u0644\u0645 \u0623\u0648 \u0645\u0644\u063A\u0649");
      const items = poItems(body.items);
      await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: before.id } });
      const row = await tx.purchaseOrder.update({
        where: { id: before.id },
        data: { supplierId: body.supplierId, orderDate: body.orderDate ?? before.orderDate, notes: body.notes, total: items.reduce((a, i) => a.add(i.lineTotal), (0, import_money.D)(0)), items: { create: items } }
      });
      await (0, import_audit.audit)(tx, req.ctx, { action: "purchase_order.update", entityType: "purchase_order", entityId: row.id, before: { total: before.total }, after: { total: row.total } });
      return row;
    });
    res.json(po);
  })
);
purchasesRouter.post(
  "/:id/status",
  (0, import_auth.requirePerm)("suppliers.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { status, warehouseId } = (0, import_validate.parse)(import_zod.z.object({ status: import_zod.z.enum(["ORDERED", "RECEIVED", "CANCELLED"]), warehouseId: import_zod.z.string().uuid().nullable().optional() }), req.body);
    const po = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.purchaseOrder.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!before) throw (0, import_errors.notFound)();
      if (["RECEIVED", "CANCELLED"].includes(before.status)) throw (0, import_errors.badRequest)("\u0623\u0645\u0631 \u0627\u0644\u0634\u0631\u0627\u0621 \u0645\u063A\u0644\u0642");
      if (status === "ORDERED" && before.status !== "DRAFT") throw (0, import_errors.badRequest)("\u0623\u0645\u0631 \u0627\u0644\u0634\u0631\u0627\u0621 \u0645\u0631\u0633\u0644 \u0645\u0633\u0628\u0642\u0627\u064B");
      let into = "";
      if (status === "RECEIVED") {
        const wh = await (0, import_service.resolveWarehouse)(tx, warehouseId);
        into = ` \u2014 \u0625\u0644\u0649 ${wh.name}`;
        for (const it of before.items) {
          await (0, import_service.recordMovement)(tx, req.ctx, {
            itemId: it.itemId,
            type: "PURCHASE",
            quantity: it.quantity,
            warehouseId: wh.id,
            unitCost: it.unitCost,
            reason: "\u0627\u0633\u062A\u0644\u0627\u0645 \u0623\u0645\u0631 \u0634\u0631\u0627\u0621",
            reference: before.poNumber,
            referenceType: "purchase_order",
            referenceId: before.id,
            batchNumber: it.batchNumber,
            expiryDate: it.expiryDate
          });
        }
      }
      const row = await tx.purchaseOrder.update({ where: { id: before.id }, data: { status, ...status === "RECEIVED" && { receivedAt: /* @__PURE__ */ new Date() } } });
      if (status === "RECEIVED") await (0, import_link.enqueue)(tx, "po", row.id);
      await (0, import_audit.audit)(tx, req.ctx, { action: "purchase_order.status", entityType: "purchase_order", entityId: row.id, summary: `${row.poNumber}: ${before.status} \u2192 ${status}${into}` });
      return row;
    });
    res.json(po);
  })
);
purchasesRouter.post(
  "/:id/unreceive",
  (0, import_auth.requirePerm)("suppliers.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(3, "\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0633\u0628\u0628 \u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645").max(300) }), req.body);
    const po = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.purchaseOrder.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      if (before.status !== "RECEIVED") throw (0, import_errors.badRequest)("\u0623\u0645\u0631 \u0627\u0644\u0634\u0631\u0627\u0621 \u063A\u064A\u0631 \u0645\u0633\u062A\u0644\u0645");
      const paid = await tx.supplierPayment.count({ where: { purchaseOrderId: before.id, voidedAt: null } });
      if (paid) throw (0, import_errors.badRequest)("\u0639\u0644\u0649 \u0623\u0645\u0631 \u0627\u0644\u0634\u0631\u0627\u0621 \u062F\u0641\u0639\u0627\u062A \u0644\u0644\u0645\u0648\u0631\u062F \u0645\u0631\u0628\u0648\u0637\u0629 \u0628\u0647\u061B \u0623\u0644\u063A\u0650 \u0627\u0644\u062F\u0641\u0639\u0627\u062A \u0623\u0648\u0644\u0627\u064B \u0645\u0646 \u0635\u0641\u062D\u0629 \u0627\u0644\u0645\u0648\u0631\u062F");
      const day = before.receivedAt && (0, import_dates.dateOnly)((0, import_dates.ymd)(before.receivedAt));
      if (day && await tx.fiscalPeriod.findFirst({ where: { status: "CLOSED", startDate: { lte: day }, endDate: { gte: day } } })) {
        throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u062A\u0631\u0629 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u064A\u0629 \u0644\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645 \u0645\u0642\u0641\u0644\u0629\u061B \u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645");
      }
      const moves = await tx.inventoryTransaction.findMany({ where: { referenceType: "purchase_order", referenceId: before.id, type: { in: ["PURCHASE", "PURCHASE_REVERSAL"] } } });
      const net = /* @__PURE__ */ new Map();
      for (const m of moves) {
        const k = `${m.itemId}|${m.warehouseId}`;
        const cur = net.get(k) ?? { itemId: m.itemId, warehouseId: m.warehouseId, q: (0, import_money.D)(0), unitCost: m.unitCost };
        cur.q = cur.q.add(m.quantity);
        net.set(k, cur);
      }
      for (const n of net.values()) {
        if (n.q.lte(0)) continue;
        await (0, import_service.recordMovement)(tx, req.ctx, {
          itemId: n.itemId,
          type: "PURCHASE_REVERSAL",
          quantity: n.q,
          warehouseId: n.warehouseId,
          unitCost: n.unitCost,
          reason: `\u0625\u0644\u063A\u0627\u0621 \u0627\u0633\u062A\u0644\u0627\u0645 \u0623\u0645\u0631 \u0634\u0631\u0627\u0621: ${reason}`,
          reference: before.poNumber,
          referenceType: "purchase_order",
          referenceId: before.id
        });
      }
      const row = await tx.purchaseOrder.update({ where: { id: before.id }, data: { status: "ORDERED", receivedAt: null } });
      await (0, import_link.enqueue)(tx, "po", row.id);
      await (0, import_audit.audit)(tx, req.ctx, { action: "purchase_order.unreceive", entityType: "purchase_order", entityId: row.id, summary: `${row.poNumber}: \u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645 \u2014 ${reason}` });
      return row;
    });
    res.json(po);
  })
);
suppliersRouter.post(
  "/:id/payments",
  (0, import_auth.requirePerm)("suppliers.manage"),
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(
      import_zod.z.object({ amount: import_zod.z.coerce.number().positive(), methodId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639"), purchaseOrderId: import_zod.z.string().uuid().nullable().optional(), reference: (0, import_http.nullableStr)(100), notes: (0, import_http.nullableStr)(300), paidAt: import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D").nullable().optional() }),
      req.body
    );
    const p = await import_prisma.prisma.$transaction(async (tx) => {
      const s = await tx.supplier.findFirst({ where: { id: req.params.id, deletedAt: null } });
      if (!s) throw (0, import_errors.notFound)();
      if (body.purchaseOrderId) {
        const po = await tx.purchaseOrder.findUnique({ where: { id: body.purchaseOrderId } });
        if (!po || po.supplierId !== s.id) throw (0, import_errors.badRequest)("\u0623\u0645\u0631 \u0627\u0644\u0634\u0631\u0627\u0621 \u0644\u0627 \u064A\u062E\u0635 \u0647\u0630\u0627 \u0627\u0644\u0645\u0648\u0631\u062F");
      }
      const now = /* @__PURE__ */ new Date();
      const day = body.paidAt ? body.paidAt.slice(0, 10) : (0, import_dates.ymd)(now);
      if (day > (0, import_dates.ymd)(now)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u062F\u0641\u0639\u0629 \u0628\u062A\u0627\u0631\u064A\u062E \u0645\u0633\u062A\u0642\u0628\u0644\u064A");
      if (await tx.fiscalPeriod.findFirst({ where: { status: "CLOSED", startDate: { lte: (0, import_dates.dateOnly)(day) }, endDate: { gte: (0, import_dates.dateOnly)(day) } } })) {
        throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u062A\u0631\u0629 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u064A\u0629 \u0644\u0647\u0630\u0627 \u0627\u0644\u062A\u0627\u0631\u064A\u062E \u0645\u0642\u0641\u0644\u0629");
      }
      const paidAt = day === (0, import_dates.ymd)(now) ? now : (0, import_dates.atTime)(day, "12:00");
      const row = await tx.supplierPayment.create({ data: { ...body, paidAt, supplierId: s.id, createdById: req.ctx.userId } });
      await (0, import_link.enqueue)(tx, "supplier-payment", row.id);
      await (0, import_audit.audit)(tx, req.ctx, { action: "supplier_payment.create", entityType: "supplier", entityId: s.id, summary: `\u062F\u0641\u0639\u0629 ${body.amount} \u0644\u0644\u0645\u0648\u0631\u062F ${s.name}`, after: row });
      return row;
    });
    res.status(201).json(p);
  })
);
suppliersRouter.post(
  "/payments/:paymentId/void",
  (0, import_auth.requirePerm)("suppliers.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(3, "\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0633\u0628\u0628 \u0627\u0644\u0625\u0644\u063A\u0627\u0621").max(300) }), req.body);
    await import_prisma.prisma.$transaction(async (tx) => {
      const p = await tx.supplierPayment.findUnique({ where: { id: req.params.paymentId } });
      if (!p || p.voidedAt) throw (0, import_errors.notFound)();
      await tx.supplierPayment.update({ where: { id: p.id }, data: { voidedAt: /* @__PURE__ */ new Date(), voidedById: req.ctx.userId, voidReason: reason } });
      await (0, import_link.enqueue)(tx, "supplier-payment", p.id);
      await (0, import_audit.audit)(tx, req.ctx, { action: "supplier_payment.void", entityType: "supplier", entityId: p.supplierId, summary: `\u0625\u0644\u063A\u0627\u0621 \u062F\u0641\u0639\u0629 ${p.amount}: ${reason}`, before: { amount: p.amount }, after: { voided: true, reason } });
    });
    res.json({ ok: true });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  purchasesRouter,
  suppliersRouter
});
