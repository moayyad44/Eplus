import { Prisma, type SalaryProfile } from '@prisma/client';
import type { Tx } from '../../lib/prisma';
import { D, r3 } from '../../lib/money';
import { dateOnlyStr } from '../../lib/dates';
import { type EmpPolicy, type Policy, graceOf } from '../staff/policy';
import { shiftWindow } from '../staff/attendance';

/**
 * Turns a month of attendance into payslip lines, following the policy (Settings → الدوام والرواتب: staff, attendance and
 * payroll) and the employee's own exceptions. Every line keeps its source (attendance record, leave day, manual
 * overtime) and is unique per (slip, kind, source), so recalculating a draft never counts anything twice.
 *
 *  - Lateness / early leave / absence / unpaid leave are deducted from MONTHLY salaries only: an hourly employee is
 *    simply not paid for the time he was not there (deducting it again would charge him twice).
 *  - Overtime = time after the scheduled end (capped at the next shift). Paid only when the policy is on, the employee
 *    is eligible, it reaches the minimum and (when required) a manager approved it; otherwise it is kept for follow-up.
 */
export interface Item { kind: string; sourceType: string; sourceId: string; date: Date; minutes: number; days: number; amount: Prisma.Decimal; state: string; note?: string | null; accountId?: string | null }

const BLOCK = { MINUTE: 1, Q15: 15, Q30: 30, HOUR: 60 } as const;
const roundUp = (m: number, block: number) => (m <= 0 ? 0 : Math.ceil(m / block) * block);
const EFFECT_DAYS = { PAID: 0, HALF: 0.5, UNPAID: 1 } as const;

export function values(profile: Pick<SalaryProfile, 'payType' | 'basic' | 'hourlyRate'>, p: Policy, e: EmpPolicy) {
  const hourly = profile.payType === 'HOURLY';
  const dailyHours = e.dailyHours ?? p.payroll.dailyHours;
  const dayValue = hourly ? D(profile.hourlyRate).mul(dailyHours) : D(profile.basic).div(p.payroll.dayDivisor);
  const hourValue = e.hourValue !== undefined ? D(e.hourValue) : hourly ? D(profile.hourlyRate) : dayValue.div(dailyHours);
  return { hourly, dailyHours, dayValue, hourValue };
}

export async function calculate(tx: Tx, profile: SalaryProfile, from: Date, to: Date, p: Policy, e: EmpPolicy) {
  const { hourly, dayValue, hourValue } = values(profile, p, e);
  const roster = p.method === 'ROSTER';
  const [allAtt, leaves, manual, shifts] = await Promise.all([
    tx.attendance.findMany({ where: { userId: profile.userId, date: { gte: from, lte: to } }, orderBy: { date: 'asc' } }),
    tx.leave.findMany({ where: { userId: profile.userId, status: 'APPROVED', startDate: { lte: to }, endDate: { gte: from } } }),
    tx.overtimeEntry.findMany({ where: { userId: profile.userId, date: { gte: from, lte: to } }, orderBy: { startAt: 'asc' } }),
    roster ? tx.shiftAssignment.findMany({ where: { userId: profile.userId, date: { gte: from, lte: to } } }) : Promise.resolve([]),
  ]);
  // Schedule-only mode: the schedule is the attendance. Of the records only a manager's absence mark counts (the
  // automatic marks and the check-in/out button are not used); lateness is fixed on the schedule, overtime entered by hand.
  const att = roster ? allAtt.filter((r) => r.status === 'ABSENT' && r.recordedById) : allAtt;
  const items: Item[] = [];
  const zero = D(0);
  const onLeave = new Set<string>();
  for (const l of leaves) for (let d = new Date(Math.max(l.startDate.getTime(), from.getTime())); d <= l.endDate && d <= to; d = new Date(d.getTime() + 86_400_000)) onLeave.add(dateOnlyStr(d));

  const grace = graceOf(p, e);
  const block = BLOCK[p.late.rounding];
  const deductFor = (minutes: number) => p.late.method === 'FIXED' ? D(p.late.fixedAmount) : p.late.method === 'PERCENT' ? dayValue.mul(p.late.percent).div(100) : hourValue.mul(minutes).div(60);
  const holiday = (d: Date) => p.overtime.holidayEnabled && (p.overtime.holidayWeekdays.includes(d.getUTCDay()) || p.overtime.holidays.includes(dateOnlyStr(d)));
  const otRate = (d: Date) => {
    const base = p.overtime.method === 'FIXED' ? D(p.overtime.fixedRate) : hourValue;
    const factor = holiday(d) ? p.overtime.holidayMultiplier : p.overtime.method === 'MULTIPLIER' ? e.overtimeMultiplier ?? p.overtime.multiplier : 1;
    return base.mul(factor);
  };
  const otNeedsApproval = e.overtimeNeedsApproval ?? p.overtime.needsApproval;

  // Records are per shift; days are counted once (a doctor with two shifts in a day works or misses one day).
  let regularMinutes = 0, lateCount = 0, lateMinutes = 0, earlyMinutes = 0;
  const absentShift = new Set(att.map((r) => r.shiftAssignmentId));
  const worked = shifts.filter((a) => !absentShift.has(a.id) && !onLeave.has(dateOnlyStr(a.date)));
  const present = roster
    ? new Set(worked.map((a) => dateOnlyStr(a.date)))
    : new Set(att.filter((r) => r.checkIn || r.workedMinutes > 0).map((r) => dateOnlyStr(r.date)));
  const review = new Set(roster ? [] : att.filter((r) => !r.reviewedAt && (r.status === 'NO_RECORD' || (r.checkIn && !r.checkOut))).map((r) => dateOnlyStr(r.date)));
  if (roster) for (const a of worked) { const w = shiftWindow(a); regularMinutes += Math.round((w.end.getTime() - w.start.getTime()) / 60_000); }
  const absentDays = new Map<string, typeof att>();
  for (const r of att) if (r.status === 'ABSENT' && !onLeave.has(dateOnlyStr(r.date))) absentDays.set(dateOnlyStr(r.date), [...(absentDays.get(dateOnlyStr(r.date)) ?? []), r]);
  let absenceDays = 0;
  for (const [day, recs] of absentDays) {
    if (present.has(day)) {
      // Missed one shift but worked another that day: shown, not deducted as a day (a deduction can be added on the slip).
      for (const r of recs) items.push({ kind: 'ABSENCE', sourceType: 'attendance', sourceId: r.id, date: r.date, minutes: 0, days: 0, amount: zero, state: 'PARTIAL', note: 'غياب عن شفت مع دوام شفت آخر في نفس اليوم' });
      continue;
    }
    absenceDays++;
    const excused = recs.every((r) => r.excused);
    const effect = excused ? p.leaves.excusedAbsence : p.leaves.unexcusedAbsence;
    const days = EFFECT_DAYS[effect];
    const state = hourly ? 'HOURLY' : !p.payroll.absenceAffects ? 'OFF' : days ? 'DEDUCTED' : 'PAID';
    recs.forEach((r, i) => items.push(i === 0
      ? { kind: 'ABSENCE', sourceType: 'attendance', sourceId: r.id, date: r.date, minutes: 0, days: 1, amount: state === 'DEDUCTED' ? dayValue.mul(days) : zero, state, note: `${excused ? 'غياب مبرر' : 'غياب غير مبرر'}${recs.length > 1 ? ` (${recs.length} شفتات، يوم واحد)` : ''}` }
      : { kind: 'ABSENCE', sourceType: 'attendance', sourceId: r.id, date: r.date, minutes: 0, days: 0, amount: zero, state: 'SAME_DAY', note: 'شفت آخر في نفس يوم الغياب (يُحسب يوماً واحداً)' }));
  }
  const workDays = present.size, reviewDays = review.size;
  for (const r of roster ? [] : att) {
    const worked = Math.max(0, r.workedMinutes - r.overtimeMinutes);
    regularMinutes += worked;

    if (r.lateMinutes > 0) {
      lateCount++;
      lateMinutes += r.lateMinutes;
      const minutes = roundUp(Math.max(0, r.lateMinutes - grace), block);
      let state = 'DEDUCTED';
      if (hourly) state = 'HOURLY';
      else if (!p.late.deduct) state = 'OFF';
      else if (e.lateExempt || r.lateDecision === 'EXEMPT') state = 'EXEMPT';
      else if (r.lateExcuseStatus === 'ACCEPTED') state = 'EXCUSED';
      else if (r.lateExcuseStatus === 'PENDING') state = 'PENDING';
      else if (p.late.mode === 'APPROVAL' && r.lateDecision !== 'DEDUCT') state = 'PENDING';
      items.push({ kind: 'LATE', sourceType: 'attendance', sourceId: r.id, date: r.date, minutes, days: 0, amount: state === 'DEDUCTED' ? deductFor(minutes) : zero, state, note: `تأخر ${r.lateMinutes} د، سماح ${grace} د${e.lateExempt ? '، الموظف معفى' : ''}` });
    }

    if (r.earlyLeaveMinutes > 0) {
      earlyMinutes += r.earlyLeaveMinutes;
      const minutes = roundUp(Math.max(0, r.earlyLeaveMinutes - grace), block);
      const state = hourly ? 'HOURLY' : !p.early.deduct ? 'OFF' : 'DEDUCTED';
      items.push({ kind: 'EARLY', sourceType: 'attendance', sourceId: r.id, date: r.date, minutes, days: 0, amount: state === 'DEDUCTED' ? deductFor(minutes) : zero, state, note: `غادر قبل نهاية الشفت بـ ${r.earlyLeaveMinutes} د` });
    }

    if (r.overtimeMinutes > 0) {
      let state = 'PAID';
      if (!p.overtime.enabled) state = 'OFF';
      else if (e.overtimeEligible === false) state = 'NOT_ELIGIBLE';
      else if (r.overtimeMinutes < p.overtime.minMinutes) state = 'BELOW_MIN';
      else if (r.overtimeDecision === 'REJECTED') state = 'REJECTED';
      else if (otNeedsApproval && r.overtimeDecision !== 'APPROVED') state = 'PENDING';
      items.push({ kind: 'OVERTIME', sourceType: 'attendance', sourceId: r.id, date: r.date, minutes: r.overtimeMinutes, days: 0, amount: state === 'PAID' ? otRate(r.date).mul(r.overtimeMinutes).div(60) : zero, state, note: holiday(r.date) ? 'يوم عطلة' : null });
    }
  }

  let leaveDays = 0;
  for (const l of leaves) {
    for (let d = new Date(Math.max(l.startDate.getTime(), from.getTime())); d <= l.endDate && d <= to; d = new Date(d.getTime() + 86_400_000)) {
      leaveDays++;
      const effect = p.leaves.pay[l.type];
      const days = EFFECT_DAYS[effect];
      const state = hourly ? 'HOURLY' : days ? 'DEDUCTED' : 'PAID';
      items.push({ kind: 'LEAVE', sourceType: 'leave', sourceId: `${l.id}:${dateOnlyStr(d)}`, date: new Date(d), minutes: 0, days: 1, amount: state === 'DEDUCTED' ? dayValue.mul(days) : zero, state, note: l.type });
    }
  }

  for (const m of manual) {
    const state = !p.overtime.enabled ? 'OFF' : e.overtimeEligible === false ? 'NOT_ELIGIBLE' : 'PAID';
    items.push({ kind: 'OVERTIME_MANUAL', sourceType: 'overtime', sourceId: m.id, date: m.date, minutes: m.minutes, days: 0, amount: state === 'PAID' ? otRate(m.date).mul(m.minutes).div(60) : zero, state, note: m.reason });
  }

  // Social security on the basic salary (monthly salaries only) and the fixed monthly deductions, from the profile.
  if (!hourly && profile.socialSecurity) {
    const base = profile.ssWage !== null ? D(profile.ssWage) : D(profile.basic);
    const of = profile.ssWage !== null ? 'الراتب الخاضع للضمان' : 'الراتب الأساسي';
    items.push({ kind: 'SS', sourceType: 'profile', sourceId: 'ss', date: from, minutes: 0, days: 0, amount: base.mul(p.payroll.ssEmployeeRate).div(100), state: 'DEDUCTED', note: `حصة الموظف ${p.payroll.ssEmployeeRate}% من ${of} ${r3(base)}` });
    items.push({ kind: 'SS_EMPLOYER', sourceType: 'profile', sourceId: 'ss-employer', date: from, minutes: 0, days: 0, amount: base.mul(p.payroll.ssEmployerRate).div(100), state: 'EMPLOYER', note: `حصة المنشأة ${p.payroll.ssEmployerRate}% (على العيادة، لا تُخصم من الراتب)` });
  }
  (profile.fixedDeductions as { name: string; amount: number; accountId: string }[] ?? []).forEach((f, i) => {
    if (f.amount > 0) items.push({ kind: 'FIXED', sourceType: 'profile', sourceId: `fixed:${i}`, date: from, minutes: 0, days: 0, amount: D(f.amount), state: 'DEDUCTED', note: f.name, accountId: f.accountId });
  });

  for (const i of items) i.amount = r3(i.amount);
  const hours = hourly ? D(regularMinutes).div(60).toDecimalPlaces(2) : D(0);
  return {
    items,
    fields: {
      payType: profile.payType, jobTitle: profile.jobTitle,
      hours, hourlyRate: hourly ? profile.hourlyRate : D(0),
      basic: hourly ? r3(hours.mul(profile.hourlyRate)) : D(profile.basic),
      allowances: p.payroll.autoAllowances ? r3((profile.allowances as { amount: number }[]).reduce((t, a) => t.add(a.amount), D(0))) : D(0),
      workDays, absenceDays, leaveDays, reviewDays, lateCount, lateMinutes, earlyMinutes,
    },
  };
}

/** Totals of a slip from its lines (waived lines left out) and its manual amounts. */
export function totals(items: { kind: string; amount: Prisma.Decimal.Value; minutes: number; state: string; waived: boolean }[]) {
  const sum = (kinds: string[]) => r3(items.filter((i) => kinds.includes(i.kind) && !i.waived).reduce((t, i) => t.add(i.amount), D(0)));
  return {
    absenceDeduction: sum(['ABSENCE', 'LEAVE']),
    lateDeduction: sum(['LATE']),
    earlyDeduction: sum(['EARLY']),
    overtime: sum(['OVERTIME', 'OVERTIME_MANUAL']),
    socialSecurity: sum(['SS']),
    ssEmployer: sum(['SS_EMPLOYER']),
    fixedDeductions: sum(['FIXED']),
    overtimeMinutes: items.filter((i) => (i.kind === 'OVERTIME' || i.kind === 'OVERTIME_MANUAL') && i.state === 'PAID' && !i.waived).reduce((t, i) => t + i.minutes, 0),
  };
}

type Money = Prisma.Decimal.Value;
export const netOf = (s: { basic: Money; allowances: Money; commission: Money; bonus: Money; overtime: Money; absenceDeduction: Money; lateDeduction: Money; earlyDeduction: Money; deductions: Money; advance: Money; socialSecurity?: Money; fixedDeductions?: Money }) =>
  r3(D(s.basic).add(s.allowances).add(s.commission).add(s.bonus).add(s.overtime).sub(s.absenceDeduction).sub(s.lateDeduction).sub(s.earlyDeduction).sub(s.deductions).sub(s.socialSecurity ?? 0).sub(s.fixedDeductions ?? 0).sub(s.advance));
