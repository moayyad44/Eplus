import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ah, nullableStr, optionalDate, pageQuery, paged, paginate } from '../../lib/http';
import { parse } from '../../lib/validate';
import { audit } from '../../lib/audit';
import { badRequest, notFound } from '../../lib/errors';
import { requirePerm } from '../../middleware/auth';
import { nextCounter, pad } from '../../lib/counters';
import { D, num, r3 } from '../../lib/money';
import { atTime, dateOnly, ymd } from '../../lib/dates';
import { recordMovement, resolveWarehouse } from './service';
import { enqueue, repostSupplier, setMapping } from '../accounting/link';
import { can } from '../../auth/context';
import { getSetting } from '../../lib/settings';
import type { Ctx } from '../../auth/context';

export const suppliersRouter = Router();

const supplierBody = z.object({
  name: z.string().trim().min(2, 'اسم المورد مطلوب').max(150),
  phone: nullableStr(30),
  email: z.preprocess((v) => (v === '' ? null : v), z.string().email('بريد غير صالح').nullable().optional()),
  address: nullableStr(300),
  taxNumber: nullableStr(40),
  contactPerson: nullableStr(100),
  notes: nullableStr(1000),
  isActive: z.boolean().optional(),
  /** The supplier's own payable account (only for whoever manages the accounting settings); null = «الموردون». */
  accountId: z.string().uuid().nullable().optional(),
});

/** Saves the supplier's own account when it was sent and the user may change accounting settings. */
async function saveAccount(tx: Prisma.TransactionClient, ctx: Ctx, s: { id: string; name: string }, accountId: string | null | undefined) {
  if (accountId === undefined || !can(ctx, 'accounting.settings')) return false;
  const changed = await setMapping(tx, 'supplierAccounts', s.id, accountId).catch((e) => { throw badRequest(e.message); });
  if (changed) await audit(tx, ctx, { action: 'accounting.settings', entityType: 'setting', entityId: 'accounting', summary: `حساب المورد ${s.name}` });
  return changed;
}
const accountOf = async (id: string) => (await getSetting('accounting')).supplierAccounts[id] ?? null;

/** Supplier balance = received purchase orders − non-voided supplier payments. */
async function balances(ids: string[]) {
  if (!ids.length) return new Map<string, { purchases: number; paid: number; balance: number }>();
  const [po, pay] = await Promise.all([
    prisma.purchaseOrder.groupBy({ by: ['supplierId'], where: { supplierId: { in: ids }, status: 'RECEIVED' }, _sum: { total: true } }),
    prisma.supplierPayment.groupBy({ by: ['supplierId'], where: { supplierId: { in: ids }, voidedAt: null }, _sum: { amount: true } }),
  ]);
  return new Map(
    ids.map((id) => {
      const purchases = num(po.find((p) => p.supplierId === id)?._sum.total);
      const paid = num(pay.find((p) => p.supplierId === id)?._sum.amount);
      return [id, { purchases, paid, balance: D(purchases).sub(paid).toNumber() }];
    }),
  );
}

suppliersRouter.get(
  '/',
  requirePerm('suppliers.view'),
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ all: z.enum(['true', 'false']).optional() }), req.query);
    const where: Prisma.SupplierWhereInput = {
      deletedAt: null,
      ...(q.all !== 'true' && { isActive: true }),
      ...(q.q && { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { phone: { contains: q.q } }, { email: { contains: q.q, mode: 'insensitive' } }] }),
    };
    const [items, total] = await Promise.all([prisma.supplier.findMany({ where, orderBy: { name: 'asc' }, ...paginate(q) }), prisma.supplier.count({ where })]);
    const b = await balances(items.map((i) => i.id));
    const accs = (await getSetting('accounting')).supplierAccounts;
    res.json(paged(items.map((i) => ({ ...i, ...b.get(i.id), accountId: accs[i.id] ?? null })), total, q));
  }),
);

suppliersRouter.get(
  '/:id',
  requirePerm('suppliers.view'),
  ah(async (req, res) => {
    const s = await prisma.supplier.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: {
        purchaseOrders: { orderBy: { orderDate: 'desc' }, take: 100, include: { _count: { select: { items: true } } } },
        payments: { orderBy: { paidAt: 'desc' }, take: 100, include: { method: { select: { name: true } }, purchaseOrder: { select: { poNumber: true } } } },
      },
    });
    if (!s) throw notFound();
    res.json({ ...s, ...(await balances([s.id])).get(s.id), accountId: await accountOf(s.id) });
  }),
);

suppliersRouter.post(
  '/',
  requirePerm('suppliers.manage'),
  ah(async (req, res) => {
    const { accountId, ...data } = parse(supplierBody, req.body);
    const s = await prisma.$transaction(async (tx) => {
      const row = await tx.supplier.create({ data });
      await audit(tx, req.ctx, { action: 'supplier.create', entityType: 'supplier', entityId: row.id, summary: row.name, after: row });
      await saveAccount(tx, req.ctx, row, accountId);
      return row;
    });
    res.status(201).json({ ...s, accountId: await accountOf(s.id) });
  }),
);

suppliersRouter.put(
  '/:id',
  requirePerm('suppliers.manage'),
  ah(async (req, res) => {
    const { accountId, ...data } = parse(supplierBody.partial(), req.body);
    let moved = false;
    const s = await prisma.$transaction(async (tx) => {
      const before = await tx.supplier.findFirst({ where: { id: req.params.id, deletedAt: null } });
      if (!before) throw notFound();
      const row = await tx.supplier.update({ where: { id: before.id }, data });
      await audit(tx, req.ctx, { action: 'supplier.update', entityType: 'supplier', entityId: row.id, before, after: row });
      moved = await saveAccount(tx, req.ctx, row, accountId);
      return row;
    });
    // The supplier's earlier purchases and payments move to the newly chosen account.
    if (moved) await repostSupplier(s.id);
    res.json({ ...s, accountId: await accountOf(s.id) });
  }),
);

// ── Purchase orders ──

const poBody = z.object({
  supplierId: z.string().uuid('اختر المورد'),
  orderDate: optionalDate,
  notes: nullableStr(1000),
  items: z
    .array(z.object({ itemId: z.string().uuid(), quantity: z.coerce.number().positive(), unitCost: z.coerce.number().min(0), batchNumber: nullableStr(60), expiryDate: optionalDate }))
    .min(1, 'أضف صنفاً واحداً على الأقل')
    .max(300),
});

const poItems = (items: z.infer<typeof poBody>['items']) =>
  items.map((i) => ({ ...i, expiryDate: i.expiryDate ? dateOnly(i.expiryDate) : null, lineTotal: r3(D(i.quantity).mul(i.unitCost)) }));

export const purchasesRouter = Router();

purchasesRouter.get(
  '/',
  requirePerm('suppliers.view'),
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ supplierId: z.string().uuid().optional(), status: z.enum(['DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED']).optional() }), req.query);
    const where: Prisma.PurchaseOrderWhereInput = {
      ...(q.supplierId && { supplierId: q.supplierId }),
      ...(q.status && { status: q.status }),
      ...(q.q && { OR: [{ poNumber: { contains: q.q, mode: 'insensitive' } }, { supplier: { name: { contains: q.q, mode: 'insensitive' } } }] }),
    };
    const [items, total] = await Promise.all([
      prisma.purchaseOrder.findMany({ where, ...paginate(q), orderBy: { orderDate: 'desc' }, include: { supplier: { select: { id: true, name: true } }, _count: { select: { items: true } } } }),
      prisma.purchaseOrder.count({ where }),
    ]);
    res.json(paged(items, total, q));
  }),
);

purchasesRouter.get(
  '/:id',
  requirePerm('suppliers.view'),
  ah(async (req, res) => {
    const po = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { supplier: true, items: { include: { item: { select: { id: true, name: true, sku: true, unit: { select: { symbol: true } } } } } }, payments: { where: { voidedAt: null }, include: { method: { select: { name: true } } } } },
    });
    if (!po) throw notFound();
    // For the printed purchase invoice: who made it and the warehouse(s) it was received into.
    const [by, moves] = await Promise.all([
      po.createdById ? prisma.user.findUnique({ where: { id: po.createdById }, select: { fullName: true } }) : null,
      po.status === 'RECEIVED' ? prisma.inventoryTransaction.findMany({ where: { referenceType: 'purchase_order', referenceId: po.id, type: 'PURCHASE' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, warehouse: { select: { name: true } } } }) : [],
    ]);
    const last = moves[0]?.createdAt.getTime();
    const receivedInto = [...new Set(moves.filter((m) => Math.abs(m.createdAt.getTime() - last!) < 60_000).map((m) => m.warehouse.name))];
    res.json({ ...po, createdBy: by?.fullName ?? null, receivedInto });
  }),
);

purchasesRouter.post(
  '/',
  requirePerm('suppliers.manage'),
  ah(async (req, res) => {
    const body = parse(poBody, req.body);
    const po = await prisma.$transaction(async (tx) => {
      const items = poItems(body.items);
      const n = await nextCounter(tx, 'purchase_order');
      const row = await tx.purchaseOrder.create({
        data: {
          poNumber: `PO-${pad(n, 5)}`, supplierId: body.supplierId, orderDate: body.orderDate ?? new Date(), notes: body.notes, createdById: req.ctx.userId,
          total: items.reduce((a, i) => a.add(i.lineTotal), D(0)), items: { create: items },
        },
      });
      await audit(tx, req.ctx, { action: 'purchase_order.create', entityType: 'purchase_order', entityId: row.id, summary: `${row.poNumber}: ${row.total}` });
      return row;
    });
    res.status(201).json(po);
  }),
);

purchasesRouter.put(
  '/:id',
  requirePerm('suppliers.manage'),
  ah(async (req, res) => {
    const body = parse(poBody, req.body);
    const po = await prisma.$transaction(async (tx) => {
      const before = await tx.purchaseOrder.findUnique({ where: { id: req.params.id } });
      if (!before) throw notFound();
      if (!['DRAFT', 'ORDERED'].includes(before.status)) throw badRequest('لا يمكن تعديل أمر شراء مستلم أو ملغى');
      const items = poItems(body.items);
      await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: before.id } });
      const row = await tx.purchaseOrder.update({
        where: { id: before.id },
        data: { supplierId: body.supplierId, orderDate: body.orderDate ?? before.orderDate, notes: body.notes, total: items.reduce((a, i) => a.add(i.lineTotal), D(0)), items: { create: items } },
      });
      await audit(tx, req.ctx, { action: 'purchase_order.update', entityType: 'purchase_order', entityId: row.id, before: { total: before.total }, after: { total: row.total } });
      return row;
    });
    res.json(po);
  }),
);

purchasesRouter.post(
  '/:id/status',
  requirePerm('suppliers.manage'),
  ah(async (req, res) => {
    const { status, warehouseId } = parse(z.object({ status: z.enum(['ORDERED', 'RECEIVED', 'CANCELLED']), warehouseId: z.string().uuid().nullable().optional() }), req.body);
    const po = await prisma.$transaction(async (tx) => {
      const before = await tx.purchaseOrder.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!before) throw notFound();
      if (['RECEIVED', 'CANCELLED'].includes(before.status)) throw badRequest('أمر الشراء مغلق');
      if (status === 'ORDERED' && before.status !== 'DRAFT') throw badRequest('أمر الشراء مرسل مسبقاً');
      // Receiving is what puts stock on the shelf — one PURCHASE movement per line.
      let into = '';
      if (status === 'RECEIVED') {
        const wh = await resolveWarehouse(tx, warehouseId); // received into the chosen warehouse (default: the default one)
        into = ` — إلى ${wh.name}`;
        for (const it of before.items) {
          await recordMovement(tx, req.ctx, {
            itemId: it.itemId, type: 'PURCHASE', quantity: it.quantity, warehouseId: wh.id, unitCost: it.unitCost, reason: 'استلام أمر شراء',
            reference: before.poNumber, referenceType: 'purchase_order', referenceId: before.id, batchNumber: it.batchNumber, expiryDate: it.expiryDate,
          });
        }
      }
      const row = await tx.purchaseOrder.update({ where: { id: before.id }, data: { status, ...(status === 'RECEIVED' && { receivedAt: new Date() }) } });
      if (status === 'RECEIVED') await enqueue(tx, 'po', row.id);
      await audit(tx, req.ctx, { action: 'purchase_order.status', entityType: 'purchase_order', entityId: row.id, summary: `${row.poNumber}: ${before.status} → ${status}${into}` });
      return row;
    });
    res.json(po);
  }),
);

/**
 * Undo a receipt to correct the order: the received quantities leave the warehouses they came into
 * (refused when some were already used), the purchase entry goes (or is reversed today in a closed period),
 * and the order is back to «ordered» so it can be edited and received again.
 */
purchasesRouter.post(
  '/:id/unreceive',
  requirePerm('suppliers.manage'),
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'يرجى ذكر سبب إلغاء الاستلام').max(300) }), req.body);
    const po = await prisma.$transaction(async (tx) => {
      const before = await tx.purchaseOrder.findUnique({ where: { id: req.params.id } });
      if (!before) throw notFound();
      if (before.status !== 'RECEIVED') throw badRequest('أمر الشراء غير مستلم');
      const paid = await tx.supplierPayment.count({ where: { purchaseOrderId: before.id, voidedAt: null } });
      if (paid) throw badRequest('على أمر الشراء دفعات للمورد مربوطة به؛ ألغِ الدفعات أولاً من صفحة المورد');
      const day = before.receivedAt && dateOnly(ymd(before.receivedAt));
      if (day && await tx.fiscalPeriod.findFirst({ where: { status: 'CLOSED', startDate: { lte: day }, endDate: { gte: day } } })) {
        throw badRequest('الفترة المحاسبية لتاريخ الاستلام مقفلة؛ لا يمكن إلغاء الاستلام');
      }
      // What this order put on the shelf (less any earlier reversal), per item and warehouse.
      const moves = await tx.inventoryTransaction.findMany({ where: { referenceType: 'purchase_order', referenceId: before.id, type: { in: ['PURCHASE', 'PURCHASE_REVERSAL'] } } });
      const net = new Map<string, { itemId: string; warehouseId: string; q: Prisma.Decimal; unitCost: Prisma.Decimal | null }>();
      for (const m of moves) {
        const k = `${m.itemId}|${m.warehouseId}`;
        const cur = net.get(k) ?? { itemId: m.itemId, warehouseId: m.warehouseId, q: D(0), unitCost: m.unitCost };
        cur.q = cur.q.add(m.quantity);
        net.set(k, cur);
      }
      for (const n of net.values()) {
        if (n.q.lte(0)) continue;
        await recordMovement(tx, req.ctx, {
          itemId: n.itemId, type: 'PURCHASE_REVERSAL', quantity: n.q, warehouseId: n.warehouseId, unitCost: n.unitCost, reason: `إلغاء استلام أمر شراء: ${reason}`,
          reference: before.poNumber, referenceType: 'purchase_order', referenceId: before.id,
        });
      }
      const row = await tx.purchaseOrder.update({ where: { id: before.id }, data: { status: 'ORDERED', receivedAt: null } });
      await enqueue(tx, 'po', row.id);
      await audit(tx, req.ctx, { action: 'purchase_order.unreceive', entityType: 'purchase_order', entityId: row.id, summary: `${row.poNumber}: إلغاء الاستلام — ${reason}` });
      return row;
    });
    res.json(po);
  }),
);

// ── Supplier payments ──

suppliersRouter.post(
  '/:id/payments',
  requirePerm('suppliers.manage'),
  ah(async (req, res) => {
    const body = parse(
      z.object({ amount: z.coerce.number().positive(), methodId: z.string().uuid('اختر طريقة الدفع'), purchaseOrderId: z.string().uuid().nullable().optional(), reference: nullableStr(100), notes: nullableStr(300), paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'تاريخ غير صالح').nullable().optional() }),
      req.body,
    );
    const p = await prisma.$transaction(async (tx) => {
      const s = await tx.supplier.findFirst({ where: { id: req.params.id, deletedAt: null } });
      if (!s) throw notFound();
      if (body.purchaseOrderId) {
        const po = await tx.purchaseOrder.findUnique({ where: { id: body.purchaseOrderId } });
        if (!po || po.supplierId !== s.id) throw badRequest('أمر الشراء لا يخص هذا المورد');
      }
      // A chosen calendar day: today keeps the real time; an earlier day is stamped at noon so it never drifts across midnight.
      const now = new Date();
      const day = body.paidAt ? body.paidAt.slice(0, 10) : ymd(now);
      if (day > ymd(now)) throw badRequest('لا يمكن تسجيل دفعة بتاريخ مستقبلي');
      if (await tx.fiscalPeriod.findFirst({ where: { status: 'CLOSED', startDate: { lte: dateOnly(day) }, endDate: { gte: dateOnly(day) } } })) {
        throw badRequest('الفترة المحاسبية لهذا التاريخ مقفلة');
      }
      const paidAt = day === ymd(now) ? now : atTime(day, '12:00');
      const row = await tx.supplierPayment.create({ data: { ...body, paidAt, supplierId: s.id, createdById: req.ctx.userId } });
      await enqueue(tx, 'supplier-payment', row.id);
      await audit(tx, req.ctx, { action: 'supplier_payment.create', entityType: 'supplier', entityId: s.id, summary: `دفعة ${body.amount} للمورد ${s.name}`, after: row });
      return row;
    });
    res.status(201).json(p);
  }),
);

suppliersRouter.post(
  '/payments/:paymentId/void',
  requirePerm('suppliers.manage'),
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'يرجى ذكر سبب الإلغاء').max(300) }), req.body);
    await prisma.$transaction(async (tx) => {
      const p = await tx.supplierPayment.findUnique({ where: { id: req.params.paymentId } });
      if (!p || p.voidedAt) throw notFound();
      await tx.supplierPayment.update({ where: { id: p.id }, data: { voidedAt: new Date(), voidedById: req.ctx.userId, voidReason: reason } });
      await enqueue(tx, 'supplier-payment', p.id);
      await audit(tx, req.ctx, { action: 'supplier_payment.void', entityType: 'supplier', entityId: p.supplierId, summary: `إلغاء دفعة ${p.amount}: ${reason}`, before: { amount: p.amount }, after: { voided: true, reason } });
    });
    res.json({ ok: true });
  }),
);
