import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { login, type Client } from './helpers';

let admin: Client, reception: Client;
const Y = new Date().getFullYear();
const acc: Record<string, string> = {};
let box: { id: string; accountId: string };
let emp: { id: string }, other: { id: string };
let own: { id: string };
const n = (v: unknown) => Number(v);
const entryOf = (key: string) => prisma.journalEntry.findUnique({ where: { sourceKey: key }, include: { lines: true } });
const net = (e: { lines: { accountId: string; debit: unknown; credit: unknown }[] } | null, id: string) => Number((e?.lines ?? []).filter((l) => l.accountId === id).reduce((t, l) => t + n(l.debit) - n(l.credit), 0).toFixed(3));

beforeAll(async () => {
  const role = await prisma.role.findUniqueOrThrow({ where: { key: 'receptionist' } });
  const mk = (u: string, name: string) => prisma.user.create({ data: { username: u, fullName: name, passwordHash: 'x', roleId: role.id } });
  emp = await mk('emp.acc1', 'موظف بحساب');
  other = await mk('emp.acc2', 'موظف بدون حساب');
  [admin, reception] = await Promise.all([login('admin'), login('reception')]);
  for (const a of await prisma.account.findMany({ where: { systemKey: { not: null } } })) acc[a.systemKey!] = a.id;
  box = (await admin.post('/api/accounting/treasuries', { kind: 'CASH', name: 'صندوق حسابات الموظفين' })).body;
  const parent = await prisma.account.findUniqueOrThrow({ where: { id: acc.EMPLOYEE_ADVANCES } });
  own = (await admin.post('/api/accounting/accounts', { code: '118801', name: 'جاري موظف بحساب', parentId: parent.parentId })).body;
  expect(own.id).toBeTruthy();
});

// These employees must not join other files' payroll runs.
afterAll(async () => { await prisma.salaryProfile.updateMany({ where: { userId: { in: [emp.id, other.id] } }, data: { isActive: false } }); });

describe('employee own account (salary and advances together)', () => {
  it('advance before the account is set moves to it; salary credited, payment debited per employee; others unchanged', async () => {
    for (const u of [emp, other]) expect((await admin.put(`/api/accounting/payroll/profiles/${u.id}`, { basic: 500, paymentMethod: 'CASH', treasuryId: box.id })).status).toBe(200);
    const adv = await admin.post('/api/accounting/payroll/advances', { userId: emp.id, date: `${Y}-10-05`, amount: 200, installment: 50, treasuryId: box.id });
    expect(adv.status, JSON.stringify(adv.body)).toBe(201);
    expect(net(await entryOf(`advance:${adv.body.id}`), acc.EMPLOYEE_ADVANCES)).toBe(200);

    // a group account is refused; a reception user cannot set it
    const grp = await prisma.account.findFirstOrThrow({ where: { isGroup: true, type: 'ASSET' } });
    expect((await admin.put(`/api/accounting/payroll/profiles/${emp.id}`, { basic: 500, accountId: grp.id })).status).toBe(400);
    expect((await reception.put(`/api/accounting/payroll/profiles/${emp.id}`, { basic: 500, accountId: own.id })).status).toBe(403);

    const set = await admin.put(`/api/accounting/payroll/profiles/${emp.id}`, { basic: 500, paymentMethod: 'CASH', treasuryId: box.id, accountId: own.id });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body.accountId).toBe(own.id);
    const prof = (await admin.get('/api/accounting/payroll/profiles')).body.find((r: { user: { id: string } }) => r.user.id === emp.id);
    expect(prof.accountId).toBe(own.id);
    // the earlier advance now sits on the employee's account
    const ae = await entryOf(`advance:${adv.body.id}`);
    expect([net(ae, own.id), net(ae, acc.EMPLOYEE_ADVANCES)]).toEqual([200, 0]);
    expect(ae!.lines.find((l) => l.accountId === own.id)!.partyId).toBe(emp.id);

    const run = await admin.post('/api/accounting/payroll/runs', { month: `${Y}-10` });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    const slip = run.body.slips.find((s: { userId: string }) => s.userId === emp.id);
    expect([n(slip.advance), n(slip.net)]).toEqual([50, 450]);
    expect((await admin.post(`/api/accounting/payroll/runs/${run.body.id}/approve`, {})).status).toBe(200);
    const pe = await entryOf(`payroll:${run.body.id}`);
    const otherNet = n(run.body.slips.find((s: { userId: string }) => s.userId === other.id).net);
    // the whole salary (500) is credited to the employee; nothing of theirs goes through the general accounts
    expect(net(pe, own.id)).toBe(-500);
    expect(net(pe, acc.SALARIES_PAYABLE)).toBeLessThanOrEqual(-otherNet);

    const pay = await admin.post(`/api/accounting/payroll/runs/${run.body.id}/pay`, { date: `${Y}-11-01`, treasuryId: box.id });
    expect(pay.status, JSON.stringify(pay.body)).toBe(200);
    const pp = await entryOf(`payroll-pay:${run.body.id}`);
    expect(net(pp, own.id)).toBe(450);
    // advance 200 − salary 500 + paid 450 = 150: the advance still owed by the employee
    const bal = await prisma.journalLine.aggregate({ where: { accountId: own.id, entry: { status: 'POSTED' } }, _sum: { debit: true, credit: true } });
    expect(n(bal._sum.debit) - n(bal._sum.credit)).toBe(150);

    // clearing the account moves everything back to the general accounts
    expect((await admin.put(`/api/accounting/payroll/profiles/${emp.id}`, { basic: 500, paymentMethod: 'CASH', treasuryId: box.id, accountId: null })).status).toBe(200);
    expect(net(await entryOf(`payroll-pay:${run.body.id}`), own.id)).toBe(0);
    expect(net(await entryOf(`advance:${adv.body.id}`), acc.EMPLOYEE_ADVANCES)).toBe(200);
  });
});
