import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { processPending } from '../src/modules/accounting/link';
import { login, type Client } from './helpers';

/** «إلغاء الاستلام»: a received purchase order goes back to «ordered» to be corrected and received again. */
let admin: Client;
let item: { id: string }, supplierId: string, cash: string;
const stock = async () => Number((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).quantity);

beforeAll(async () => {
  admin = await login('admin');
  supplierId = (await admin.post('/api/suppliers', { name: 'مورد إلغاء الاستلام' })).body.id;
  item = await prisma.inventoryItem.create({ data: { sku: 'PO-UNREC-1', name: 'صنف إلغاء استلام' } });
  cash = (await prisma.paymentMethod.findFirstOrThrow({ where: { code: 'CASH' } })).id;
});

describe('undo a purchase order receipt', () => {
  it('takes the goods back, drops the entry, reopens the order for editing; guarded by stock used and linked payments', async () => {
    const po = (await admin.post('/api/purchases', { supplierId, items: [{ itemId: item.id, quantity: 10, unitCost: 2 }] })).body;
    expect((await admin.post(`/api/purchases/${po.id}/unreceive`, { reason: 'غلط بالكمية' })).status).toBe(400); // not received yet
    expect((await admin.post(`/api/purchases/${po.id}/status`, { status: 'RECEIVED' })).status).toBe(200);
    await processPending(5000);
    expect(await stock()).toBe(10);

    // a payment linked to the order blocks it until voided
    const pay = await admin.post(`/api/suppliers/${supplierId}/payments`, { amount: 5, methodId: cash, purchaseOrderId: po.id });
    expect(pay.status, JSON.stringify(pay.body)).toBe(201);
    const blocked = await admin.post(`/api/purchases/${po.id}/unreceive`, { reason: 'غلط بالكمية' });
    expect([blocked.status, blocked.body.error.message]).toEqual([400, expect.stringContaining('دفعات')]);
    expect((await admin.post(`/api/suppliers/payments/${pay.body.id}/void`, { reason: 'تجربة' })).status).toBe(200);

    // some of it was used: not enough left to take back
    const used = await admin.post('/api/inventory/transactions', { itemId: item.id, type: 'CONSUMPTION', quantity: 3, reason: 'استهلاك' });
    expect(used.status, JSON.stringify(used.body)).toBe(201);
    expect((await admin.post(`/api/purchases/${po.id}/unreceive`, { reason: 'غلط بالكمية' })).body.error.message).toContain('الكمية غير كافية');
    expect((await admin.post('/api/inventory/transactions', { itemId: item.id, type: 'ADJUSTMENT', quantity: 3, reason: 'إرجاع' })).status).toBe(201);

    const r = await admin.post(`/api/purchases/${po.id}/unreceive`, { reason: 'غلط بالكمية' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect([r.body.status, r.body.receivedAt]).toEqual(['ORDERED', null]);
    expect(await stock()).toBe(0);
    await processPending(5000);
    const e = await prisma.journalEntry.findUnique({ where: { sourceKey: `po:${po.id}` } });
    expect(e?.status ?? 'DELETED').not.toBe('POSTED');

    // corrected and received again
    expect((await admin.put(`/api/purchases/${po.id}`, { supplierId, items: [{ itemId: item.id, quantity: 8, unitCost: 2 }] })).status).toBe(200);
    expect((await admin.post(`/api/purchases/${po.id}/status`, { status: 'RECEIVED' })).status).toBe(200);
    expect(await stock()).toBe(8);
    const moves = await prisma.inventoryTransaction.findMany({ where: { referenceId: po.id }, orderBy: { createdAt: 'asc' } });
    expect(moves.map((m) => [m.type, Number(m.quantity)])).toEqual([['PURCHASE', 10], ['PURCHASE_REVERSAL', -10], ['PURCHASE', 8]]);
  });
});
