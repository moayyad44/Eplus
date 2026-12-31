import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma';
import { login, type Client } from './helpers';

/** Invoice templates are used only by the roles and users ticked on them (none = nobody); the admin always may. */
let admin: Client, reception: Client, other: Client;
let otherId: string, tplId: string;
let body: Record<string, unknown>;
const ids = (r: { body: { id: string }[] }) => r.body.map((x) => x.id);

beforeAll(async () => {
  const role = await prisma.role.create({ data: { key: 'tpl_clerk', name: 'فوترة محدودة', permissions: { create: ['invoices.view', 'invoices.create', 'patients.view'].map((permissionKey) => ({ permissionKey })) } } });
  otherId = (await prisma.user.create({ data: { username: 'tpl.other', fullName: 'موظف نموذج', passwordHash: await bcrypt.hash('Test@12345', 4), roleId: role.id } })).id;
  [admin, reception, other] = await Promise.all([login('admin'), login('reception'), login('tpl.other')]);
  const svc = await prisma.service.findFirstOrThrow({ where: { deletedAt: null, isActive: true, price: { gt: 0 } } });
  const t = await admin.post('/api/settings/invoice-templates', { name: 'نموذج الاستقبال فقط', items: [], allowedRoleKeys: ['receptionist'] });
  expect(t.status, JSON.stringify(t.body)).toBe(201);
  tplId = t.body.id;
  const patient = await prisma.patient.findFirstOrThrow({ where: { deletedAt: null } });
  body = { patientId: patient.id, templateId: tplId, items: [{ serviceId: svc.id, quantity: 1 }], issue: false };
});

afterAll(async () => { await prisma.invoiceTemplate.update({ where: { id: tplId }, data: { isActive: false } }); });

describe('invoice templates per role and user', () => {
  it('only the allowed role (and the admin) see and use it; adding the user lets them in', async () => {
    expect(ids(await reception.get('/api/settings/invoice-templates'))).toContain(tplId);
    expect(ids(await admin.get('/api/settings/invoice-templates'))).toContain(tplId);
    expect(ids(await other.get('/api/settings/invoice-templates'))).not.toContain(tplId);
    const refused = await other.post('/api/billing/invoices', body);
    expect([refused.status, refused.body.error.message]).toEqual([403, expect.stringContaining('غير مسموح')]);
    expect((await reception.post('/api/billing/invoices', body)).status).toBe(201);

    expect((await admin.put(`/api/settings/invoice-templates/${tplId}`, { name: 'نموذج الاستقبال فقط', items: [], allowedRoleKeys: ['receptionist'], allowedUserIds: [otherId] })).status).toBe(200);
    expect(ids(await other.get('/api/settings/invoice-templates'))).toContain(tplId);
    expect((await other.post('/api/billing/invoices', body)).status).toBe(201);
    // nothing ticked: nobody but the admin
    expect((await admin.put(`/api/settings/invoice-templates/${tplId}`, { name: 'نموذج الاستقبال فقط', items: [] })).status).toBe(200);
    expect(ids(await reception.get('/api/settings/invoice-templates'))).not.toContain(tplId);
    expect((await reception.post('/api/billing/invoices', body)).status).toBe(403);
    expect(ids(await admin.get('/api/settings/invoice-templates'))).toContain(tplId);
    // an unknown role is refused
    expect((await admin.put(`/api/settings/invoice-templates/${tplId}`, { name: 'x', items: [], allowedRoleKeys: ['no_such_role'] })).status).toBe(400);
  });
});
