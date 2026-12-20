import { beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma';
import { login, type Client } from './helpers';

/** Social security (employee share deducted from the basic salary, clinic share recorded) and fixed monthly deductions. */
let admin: Client;
const Y = new Date().getFullYear();
const MONTH = `${Y}-11`;
const acc: Record<string, string> = {};
let emp: string, hourly: string;
const n = (v: unknown) => Number(v);
const entryOf = (key: string) => prisma.journalEntry.findUnique({ where: { sourceKey: key }, include: { lines: true } });
const net = (e: { lines: { accountId: string; debit: unknown; credit: unknown }[] } | null, id: string) => Number((e?.lines ?? []).filter((l) => l.accountId === id).reduce((t, l) => t + n(l.debit) - n(l.credit), 0).toFixed(3));
type Item = { id: string; kind: string; amount: string; state: string };
type Slip = { id: string; userId: string; net: string; socialSecurity: string; ssEmployer: string; fixedDeductions: string; items: Item[] };

beforeAll(async () => {
  const role = await prisma.role.findUniqueOrThrow({ where: { key: 'receptionist' } });
  const hash = await bcrypt.hash('Test@12345', 4);
  emp = (await prisma.user.create({ data: { username: 'ss.monthly', fullName: 'موظف مشترك بالضمان', passwordHash: hash, roleId: role.id } })).id;
  hourly = (await prisma.user.create({ data: { username: 'ss.hourly', fullName: 'موظف بالساعة', passwordHash: hash, roleId: role.id } })).id;
  admin = await login('admin');
  for (const a of await prisma.account.findMany({ where: { systemKey: { not: null } } })) acc[a.systemKey!] = a.id;
});

describe('social security and fixed deductions', () => {
  it('profile: monthly salaries only; each fixed deduction needs a posting account', async () => {
    expect((await admin.put(`/api/accounting/payroll/profiles/${hourly}`, { payType: 'HOURLY', hourlyRate: 3, socialSecurity: true })).status).toBe(400);
    expect((await admin.put(`/api/accounting/payroll/profiles/${emp}`, { basic: 500, fixedDeductions: [{ name: 'تأمين صحي', amount: 10, accountId: acc.CASH_GROUP }] })).status).toBe(400);
    const r = await admin.put(`/api/accounting/payroll/profiles/${emp}`, { basic: 500, allowances: [{ name: 'مواصلات', amount: 40 }], socialSecurity: true, fixedDeductions: [{ name: 'تأمين صحي', amount: 10, accountId: acc.ACCRUED_EXPENSES }] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect([r.body.socialSecurity, r.body.fixedDeductions.length]).toEqual([true, 1]);
  });

  it('every month: 7.5% of the basic (not the allowances) deducted, 14.25% on the clinic, the fixed deduction too; waivable for a month', async () => {
    const run = await admin.post('/api/accounting/payroll/runs', { month: MONTH });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    const s = run.body.slips.find((x: Slip) => x.userId === emp) as Slip;
    expect([n(s.socialSecurity), n(s.ssEmployer), n(s.fixedDeductions), n(s.net)]).toEqual([37.5, 71.25, 10, 492.5]); // 500 + 40 − 37.5 − 10
    expect(s.items.map((i) => i.kind).sort()).toEqual(['FIXED', 'SS', 'SS_EMPLOYER']);
    // waived this month by the approver: back in the net; restored
    const ss = s.items.find((i) => i.kind === 'SS')!;
    const w = await admin.post(`/api/accounting/payroll/runs/${run.body.id}/items/${ss.id}/waive`, { waived: true, reason: 'اشتراك موقوف هذا الشهر' });
    expect(n((w.body.slips as Slip[]).find((x) => x.userId === emp)!.net)).toBe(530);
    await admin.post(`/api/accounting/payroll/runs/${run.body.id}/items/${ss.id}/waive`, { waived: false, reason: 'إعادة' });
    // recalculating keeps it once
    const re = await admin.post(`/api/accounting/payroll/runs/${run.body.id}/recalculate`, {});
    expect(n((re.body.slips as Slip[]).find((x) => x.userId === emp)!.net)).toBe(492.5);

    // approved: salaries expense stays whole; both shares owed to social security, the fixed deduction to its account
    expect((await admin.post(`/api/accounting/payroll/runs/${run.body.id}/approve`, {})).status).toBe(200);
    const e = await entryOf(`payroll:${run.body.id}`);
    expect(e?.status).toBe('POSTED');
    const dr = e!.lines.reduce((t, l) => t + n(l.debit), 0), cr = e!.lines.reduce((t, l) => t + n(l.credit), 0);
    expect(dr.toFixed(3)).toBe(cr.toFixed(3));
    expect([net(e, acc.OTHER_LIABILITIES), net(e, acc.ACCRUED_EXPENSES)]).toEqual([-108.75, -10]);
    expect(e!.lines.some((l) => l.description?.includes('حصة المنشأة') && n(l.debit) === 71.25)).toBe(true);
    await prisma.salaryProfile.updateMany({ where: { userId: emp }, data: { isActive: false } });
  });

  it('a salary subject to social security other than the basic, and rates changed in the settings', async () => {
    const r = await admin.put(`/api/accounting/payroll/profiles/${emp}`, { basic: 500, socialSecurity: true, ssWage: 400 });
    expect([r.status, n(r.body.ssWage)]).toEqual([200, 400]);
    const cur = (await admin.get('/api/settings/attendance')).body;
    expect((await admin.put('/api/settings/attendance', { ...cur, payroll: { ...cur.payroll, ssEmployeeRate: 8, ssEmployerRate: 15 }, reason: 'تعديل نسب الضمان' })).status).toBe(200);
    const run = await admin.post('/api/accounting/payroll/runs', { month: `${Y}-12` });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    const s = run.body.slips.find((x: Slip) => x.userId === emp) as Slip;
    expect([n(s.socialSecurity), n(s.ssEmployer), n(s.net)]).toEqual([32, 60, 468]); // 8% and 15% of 400; 500 − 32
    // cleared: back to the basic
    expect(n((await admin.put(`/api/accounting/payroll/profiles/${emp}`, { basic: 500, socialSecurity: true, ssWage: null })).body.ssWage ?? 0)).toBe(0);
    await admin.put('/api/settings/attendance', { ...cur, reason: 'إرجاع النسب' });
    await prisma.salaryProfile.updateMany({ where: { userId: emp }, data: { isActive: false } });
  });
});
