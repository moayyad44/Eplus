import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { login, type Client } from './helpers';

/** A purchase unit cost keeps 4 decimals; the line and order totals are rounded to 3. */
let admin: Client;
let item: { id: string }, supplierId: string;

beforeAll(async () => {
  admin = await login('admin');
  supplierId = (await admin.post('/api/suppliers', { name: 'مورد سعر 4 خانات' })).body.id;
  item = await prisma.inventoryItem.create({ data: { sku: 'UC4-1', name: 'صنف سعر دقيق' } });
});

describe('unit cost with 4 decimals', () => {
  it('stores 0.1234 per unit and totals 1000 units to 123.400', async () => {
    const po = await admin.post('/api/purchases', { supplierId, items: [{ itemId: item.id, quantity: 1000, unitCost: 0.1234 }] });
    expect(po.status, JSON.stringify(po.body)).toBe(201);
    expect(Number(po.body.total)).toBe(123.4);
    const line = await prisma.purchaseOrderItem.findFirstOrThrow({ where: { purchaseOrderId: po.body.id } });
    expect(line.unitCost.toString()).toBe('0.1234');
    expect(line.lineTotal.toString()).toBe('123.4');
    expect((await admin.post(`/api/purchases/${po.body.id}/status`, { status: 'RECEIVED' })).status).toBe(200);
    const it2 = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(it2.purchasePrice.toString()).toBe('0.1234');
  });
});
