import { beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma';
import { processPending } from '../src/modules/accounting/link';
import { login, type Client } from './helpers';

/** Correcting an issued insurance invoice sent nowhere: same number; shares, claim, stock and entry follow; an extra paid stays as overpaid. */
let admin: Client, reception: Client, editor: Client;
let patientId: string, membershipId: string, templateId: string, cashId: string;
let proc: { id: string }, para: { id: string; inventoryItemId: string | null };
const day = (o: number) => new Date(Date.now() + o * 86_400_000).toISOString().slice(0, 10);
const n = (v: unknown) => Number(v);
const stock = async () => n((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: para.inventoryItemId! } })).quantity);

beforeAll(async () => {
  [admin, reception] = await Promise.all([login('admin'), login('reception')]);
  const role = await prisma.role.findUniqueOrThrow({ where: { key: 'receptionist' } });
  const ed = await prisma.role.create({ data: { key: 'inv_editor', name: 'محرر فواتير', permissions: { create: [...(await prisma.rolePermission.findMany({ where: { roleId: role.id } })).map((p) => ({ permissionKey: p.permissionKey })), { permissionKey: 'invoices.edit_issued' }] } } });
  await prisma.user.create({ data: { username: 'inv.editor', fullName: 'محرر الفواتير', passwordHash: await bcrypt.hash('Test@12345', 4), roleId: ed.id } });
  editor = await login('inv.editor');
  proc = (await admin.post('/api/settings/services', { code: 'EDT-PROC', name: 'إجراء للتعديل', category: 'PROCEDURE', price: 50 })).body;
  para = await prisma.service.findUniqueOrThrow({ where: { code: 'MED-PARA' } });
  cashId = (await prisma.paymentMethod.findUniqueOrThrow({ where: { code: 'CASH' } })).id;
  const company = (await admin.post('/api/insurance/companies', { nameAr: 'تأمين التعديل', nameEn: 'Edit Ins' })).body;
  const contract = (await admin.post(`/api/insurance/companies/${company.id}/contracts`, { name: 'عقد التعديل', coveragePercent: 80, startDate: day(-30), endDate: day(365), rules: [] })).body;
  patientId = (await reception.post('/api/patients', { fullName: 'مريض تعديل الفاتورة', phone: '0791234999', gender: 'MALE' })).body.id;
  membershipId = (await reception.post(`/api/insurance/patients/${patientId}/memberships`, { contractId: contract.id, memberId: 'E-1', startDate: day(-10), endDate: day(200) })).body.memberships[0].id;
  templateId = (await prisma.invoiceTemplate.findFirstOrThrow({ where: { isDefault: false, items: { none: {} } } })).id;
  await prisma.invoiceTemplate.update({ where: { id: templateId }, data: { allowedRoleKeys: { push: 'inv_editor' } } });
});

describe('editing an issued insurance invoice', () => {
  it('keeps the number; shares, claim, stock and entry follow; the patient’s extra payment shows as overpaid', async () => {
    const v = await reception.post('/api/visits', { patientId });
    const body = (items: { serviceId: string; quantity: number }[]) => ({ patientId, visitId: v.body.id, templateId, payerType: 'INSURANCE', patientInsuranceId: membershipId, items });
    const s0 = await stock();
    const inv = await reception.post('/api/billing/invoices', body([{ serviceId: proc.id, quantity: 2 }, { serviceId: para.id, quantity: 2 }]));
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const total0 = n(inv.body.total);
    expect(n(inv.body.insuranceShare)).toBeCloseTo(total0 * 0.8, 3);
    expect(await stock()).toBe(s0 - 2);
    expect(inv.body.editableIssued).toBe(true);
    // the patient pays their whole share
    expect((await reception.post(`/api/billing/invoices/${inv.body.id}/payments`, { amount: n(inv.body.patientShare), methodId: cashId })).status).toBe(201);
    await processPending(5000);

    // without the permission: refused
    expect((await reception.put(`/api/billing/invoices/${inv.body.id}`, body([{ serviceId: proc.id, quantity: 1 }]))).status).toBe(403);
    const r = await editor.put(`/api/billing/invoices/${inv.body.id}`, body([{ serviceId: proc.id, quantity: 1 }]));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.invoiceNumber).toBe(inv.body.invoiceNumber);
    expect([n(r.body.total), n(r.body.insuranceShare), n(r.body.patientShare)]).toEqual([50, 40, 10]);
    expect(n(r.body.overpaid)).toBeCloseTo(n(inv.body.patientShare) - 10, 3);
    expect(await stock()).toBe(s0); // the medicine went back

    const claim = await prisma.insuranceClaim.findUniqueOrThrow({ where: { invoiceId: inv.body.id }, include: { items: true } });
    expect([n(claim.insuranceAmount), n(claim.pendingAmount), claim.items.length]).toEqual([40, 40, 1]);
    await processPending(5000);
    const e = await prisma.journalEntry.findUnique({ where: { sourceKey: `invoice:${inv.body.id}` }, include: { lines: true } });
    if (e) expect(e.lines.reduce((t, l) => t + n(l.debit), 0)).toBeCloseTo(50, 3); // revenue 50, no cost left

    // once the claim was sent to the company: no more edits
    expect((await admin.post(`/api/insurance/claims/${claim.id}/submit`, {})).status).toBe(200);
    const blocked = await editor.put(`/api/billing/invoices/${inv.body.id}`, body([{ serviceId: proc.id, quantity: 2 }]));
    expect([blocked.status, blocked.body.error.message]).toEqual([409, expect.stringContaining('أُرسلت للشركة')]);
    expect((await editor.get(`/api/billing/invoices/${inv.body.id}`)).body.editableIssued).toBe(false);
  });

  it('a cash invoice is not edited in place', async () => {
    const tpl = (await prisma.invoiceTemplate.findFirstOrThrow({ where: { isDefault: false, items: { none: {} } } })).id;
    const inv = await reception.post('/api/billing/invoices', { patientId, templateId: tpl, payerType: 'SELF_PAY', items: [{ serviceId: proc.id, quantity: 1 }] });
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    expect((await editor.put(`/api/billing/invoices/${inv.body.id}`, { patientId, templateId: tpl, payerType: 'SELF_PAY', items: [{ serviceId: proc.id, quantity: 2 }] })).status).toBe(400);
  });
});
