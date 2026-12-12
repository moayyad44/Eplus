import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { login, type Client } from './helpers';

let admin: Client;
let userId: string, shiftId: string;
const Y = new Date().getFullYear() - 3; // far from other files' months
const D = (d: number) => new Date(`${Y}-03-${String(d).padStart(2, '0')}T00:00:00Z`);
const mk = (d: number) => prisma.shiftAssignment.create({ data: { userId, shiftId, date: D(d), startTime: '08:00', endTime: '16:00' } });
const auto = (a: { id: string }, d: number, extra = {}) =>
  prisma.attendance.create({ data: { userId, date: D(d), slot: a.id, shiftAssignmentId: a.id, status: 'NO_RECORD', notes: 'تسجيل تلقائي', ...extra } });

beforeAll(async () => {
  admin = await login('admin');
  const role = await prisma.role.findUniqueOrThrow({ where: { key: 'receptionist' } });
  userId = (await prisma.user.create({ data: { username: 'sched.del1', fullName: 'موظف حذف دوام', passwordHash: 'x', roleId: role.id } })).id;
  shiftId = (await prisma.shift.findFirstOrThrow({ where: { isActive: true } })).id;
});

describe('deleting a past shift', () => {
  it('goes with its automatic empty mark; real or reviewed attendance still blocks', async () => {
    const a = await mk(1); await auto(a, 1);
    const r = await admin.del(`/api/staff/schedule/${a.id}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await prisma.shiftAssignment.count({ where: { id: a.id } })).toBe(0);
    expect(await prisma.attendance.count({ where: { shiftAssignmentId: a.id } })).toBe(0);

    const b = await mk(2); await auto(b, 2, { status: 'PRESENT', checkIn: new Date(`${Y}-03-02T08:00:00Z`) });
    expect((await admin.del(`/api/staff/schedule/${b.id}`)).status).toBe(400);
    const c = await mk(3); await auto(c, 3, { excused: true });
    expect((await admin.del(`/api/staff/schedule/${c.id}`)).status).toBe(400);
    expect(await prisma.shiftAssignment.count({ where: { id: { in: [b.id, c.id] } } })).toBe(2);

    // a locked payroll month keeps even the automatic mark
    const run = await prisma.payrollRun.create({ data: { month: `${Y}-03`, status: 'APPROVED' } });
    const e = await mk(4); await auto(e, 4);
    expect((await admin.del(`/api/staff/schedule/${e.id}`)).status).toBe(400);
    await prisma.payrollRun.delete({ where: { id: run.id } });
  });
});
