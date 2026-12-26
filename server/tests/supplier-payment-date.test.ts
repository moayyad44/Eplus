import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { addDays, ymd } from '../src/lib/dates';
import { login, type Client } from './helpers';

/** A supplier payment can be recorded on an earlier day; the accounting entry uses that same day (ymd(paidAt)). */
let admin: Client;
let supplierId: string, cash: string;

beforeAll(async () => {
  admin = await login('admin');
  supplierId = (await admin.post('/api/suppliers', { name: 'مورد تاريخ الدفعة' })).body.id;
  cash = (await prisma.paymentMethod.findFirstOrThrow({ where: { code: 'CASH' } })).id;
});

describe('supplier payment date', () => {
  it('uses the chosen past day, refuses a future one, and defaults to now', async () => {
    const past = ymd(addDays(new Date(), -3));
    const r = await admin.post(`/api/suppliers/${supplierId}/payments`, { amount: 7, methodId: cash, paidAt: past });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(ymd(new Date(r.body.paidAt))).toBe(past);

    const future = await admin.post(`/api/suppliers/${supplierId}/payments`, { amount: 7, methodId: cash, paidAt: ymd(addDays(new Date(), 2)) });
    expect([future.status, future.body.error.message]).toEqual([400, expect.stringContaining('مستقبلي')]);

    const now = await admin.post(`/api/suppliers/${supplierId}/payments`, { amount: 1, methodId: cash });
    expect(now.status).toBe(201);
    expect(ymd(new Date(now.body.paidAt))).toBe(ymd(new Date()));
  });
});
