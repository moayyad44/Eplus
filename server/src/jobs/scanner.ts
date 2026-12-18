import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { addDays, dateOnly, ymd } from '../lib/dates';
import { getSetting } from '../lib/settings';
import { notifyPermission, notifyUsers, usersWithPermission } from '../lib/notify';
import { num } from '../lib/money';
import { shiftWindow } from '../modules/staff/attendance';
import { processQueue } from '../modules/einvoice/service';
import { processExpiry } from '../modules/ecoin/wallet';
import { evaluatePenalties } from '../modules/ecoin/penalty';
import { processPending } from '../modules/accounting/link';
import { expireStaleRequests } from '../modules/shiftx/actions';
import { runGrowthSync, pruneEventLog } from '../modules/growth/sync';
import { runFollowUps, syncLeadsWithAppointments } from '../modules/growth/followup';
import { runScheduledReports } from '../modules/growth/cmo';
import { processWaQueue } from '../modules/whatsapp/service';

/**
 * Periodic scanner that turns data conditions into notifications and keeps time-based states current.
 * Idempotent: every notification carries a dedupeKey, so running it often never duplicates alerts.
 */
export async function runScan(now = new Date()) {
  const today = dateOnly(now);
  const day = ymd(now);
  const { expiryAlertDays } = await getSetting('inventory');

  // 1. Low stock (once per item per day)
  const low = await prisma.$queryRaw<{ id: string; name: string; quantity: Prisma.Decimal }[]>`
    SELECT id, name, quantity FROM inventory_items WHERE "deletedAt" IS NULL AND "isActive" AND quantity <= "minQuantity"`;
  for (const i of low) {
    await notifyPermission('inventory.view', { type: 'LOW_STOCK', title: `انخفاض مخزون: ${i.name}`, body: `الكمية الحالية ${num(i.quantity)}`, link: `/inventory/items/${i.id}`, dedupeKey: `low:${i.id}:${day}` });
  }

  // 2. Expiring / expired items (once per item per week)
  const week = `${now.getFullYear()}-w${Math.floor((now.getTime() / 86_400_000 + 4) / 7)}`;
  const expiring = await prisma.inventoryItem.findMany({
    where: { deletedAt: null, isActive: true, quantity: { gt: 0 }, expiryDate: { lte: addDays(today, expiryAlertDays) } },
    select: { id: true, name: true, expiryDate: true },
  });
  for (const i of expiring) {
    const expired = i.expiryDate! < today;
    await notifyPermission('inventory.view', {
      type: 'EXPIRY', title: `${expired ? 'صنف منتهي الصلاحية' : 'قرب انتهاء صلاحية'}: ${i.name}`, body: `تاريخ الانتهاء ${i.expiryDate!.toISOString().slice(0, 10)}`,
      link: `/inventory/items/${i.id}`, dedupeKey: `exp:${i.id}:${week}`,
    });
  }

  // 3. Overdue invoices → status OVERDUE + notification
  const overdue = await prisma.invoice.findMany({
    where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, balance: { gt: 0 }, dueDate: { lt: now } },
    select: { id: true, invoiceNumber: true, balance: true, patient: { select: { fullName: true } } },
  });
  if (overdue.length) {
    await prisma.invoice.updateMany({ where: { id: { in: overdue.map((o) => o.id) } }, data: { status: 'OVERDUE' } });
    const finance = await usersWithPermission('cashier.view');
    for (const o of overdue) {
      await notifyUsers(finance, { type: 'UNPAID_INVOICE', title: `فاتورة متأخرة ${o.invoiceNumber}`, body: `${o.patient.fullName} — المتبقي ${num(o.balance)}`, link: `/billing/invoices/${o.id}`, dedupeKey: `overdue:${o.id}` });
    }
  }

  // 4. Upcoming appointments within the next hour (doctor + reception)
  const soon = await prisma.appointment.findMany({
    where: { startAt: { gte: now, lte: new Date(now.getTime() + 60 * 60_000) }, status: { in: ['SCHEDULED', 'CONFIRMED'] } },
    include: { patient: { select: { fullName: true } } },
  });
  if (soon.length) {
    const reception = await usersWithPermission('appointments.manage');
    for (const a of soon) {
      const t = a.startAt.toLocaleTimeString('ar-JO', { hour: '2-digit', minute: '2-digit' });
      await notifyUsers([a.doctorId, ...reception], { type: 'UPCOMING_APPOINTMENT', title: `موعد قادم الساعة ${t}`, body: a.patient.fullName, link: `/appointments?date=${ymd(a.startAt)}`, dedupeKey: `appt:${a.id}` });
    }
  }

  // Schedule-only mode: check-in/out play no part, so nobody is reminded and nothing is recorded for a shift.
  const { autoAbsent, method } = await getSetting('attendance');
  const roster = method === 'ROSTER';

  // 5. Shifts that ended while the employee is still checked in
  const openShifts = await prisma.shiftAssignment.findMany({
    where: { date: { gte: addDays(today, -1), lte: today }, userId: { not: null }, attendance: { some: { checkIn: { not: null }, checkOut: null } } },
    include: { user: { select: { id: true, fullName: true } } },
  });
  for (const a of roster ? [] : openShifts) {
    if (shiftWindow(a).end > now) continue;
    if (!a.userId) continue;
    await notifyUsers([a.userId], { type: 'SHIFT_ENDING', title: 'انتهى الشفت', body: 'لا تنسَ تسجيل المغادرة', link: '/staff/attendance', dedupeKey: `shiftend:${a.id}` });
  }

  // 6. Yesterday's scheduled staff with nothing recorded: approved leave → LEAVE; otherwise ABSENT, or NO_RECORD
  // (not assumed present nor absent, waiting for a manager's review) when automatic absence is turned off.
  const yesterday = addDays(today, -1);
  const missing = roster ? [] : await prisma.shiftAssignment.findMany({ where: { date: yesterday, userId: { not: null }, attendance: { none: {} } }, select: { id: true, userId: true } });
  for (const m of missing) {
    if (!m.userId) continue; // vacant slot
    const onLeave = await prisma.leave.findFirst({ where: { userId: m.userId, status: 'APPROVED', startDate: { lte: yesterday }, endDate: { gte: yesterday } } });
    // A record that day outside any shift (not linked): left for the manager to review, never marked absent.
    if (!onLeave && await prisma.attendance.findFirst({ where: { userId: m.userId, date: yesterday, slot: 'day' } })) continue;
    // One record per shift: a doctor with two shifts gets a record for each.
    await prisma.attendance.upsert({
      where: { userId_date_slot: { userId: m.userId, date: yesterday, slot: m.id } },
      create: { userId: m.userId, date: yesterday, slot: m.id, shiftAssignmentId: m.id, status: onLeave ? 'LEAVE' : autoAbsent ? 'ABSENT' : 'NO_RECORD', notes: 'تسجيل تلقائي' },
      update: {},
    });
  }

  // 6b. E Coin & shift exchange: expire coins by their own dates (and warn before), close requests whose
  // shifts started, then judge closed blocks of worked shifts for the incentive rule (after the absence pass).
  await processExpiry(now).catch((e) => console.error('[ecoin expiry]', e));
  await expireStaleRequests(now).catch((e) => console.error('[shift requests]', e));
  await evaluatePenalties(now).catch((e) => console.error('[ecoin penalties]', e));
  await processPending().catch((e) => console.error('[accounting link]', e));

  // 7. Insurance memberships expiring within 7 days or already expired while still marked active (reception, once a week)
  const insExpiring = await prisma.patientInsurance.findMany({
    where: { deletedAt: null, status: 'ACTIVE', endDate: { not: null, gte: addDays(today, -30), lte: addDays(today, 7) } },
    include: { patient: { select: { id: true, fullName: true } }, company: { select: { nameAr: true } } },
  });
  for (const m of insExpiring) {
    const days = Math.round((m.endDate!.getTime() - today.getTime()) / 86_400_000);
    await notifyPermission('insurance.update', {
      type: 'INSURANCE', title: days < 0 ? `تأمين منتهي: ${m.patient.fullName}` : `ينتهي التأمين خلال ${days} يوم: ${m.patient.fullName}`,
      body: `${m.company.nameAr} — عضوية ${m.memberId} — ${m.endDate!.toISOString().slice(0, 10)}`, link: `/patients/${m.patient.id}?tab=insurance`, dedupeKey: `insexp:${m.id}:${week}`,
    });
  }

  // 7b. AI Growth: lead status follows real appointments, automatic follow-ups, scheduled CMO reports.
  await syncLeadsWithAppointments().catch((e) => console.error('[growth appointments]', e));
  await runFollowUps(now).catch((e) => console.error('[growth follow-up]', e));
  void runScheduledReports(now).catch((e) => console.error('[growth reports]', e));
  await pruneEventLog().catch((e) => console.error('[growth events]', e));

  // 8. Housekeeping: drop sessions expired more than 30 days ago
  await prisma.session.deleteMany({ where: { expiresAt: { lt: addDays(now, -30) } } });
}

export function startJobs() {
  const tick = () => runScan().catch((e) => console.error('[scanner]', e));
  setTimeout(tick, 10_000);
  const scan = setInterval(tick, 10 * 60_000);
  // National e-invoicing: send what is pending and retry unknown outcomes (same ID+UUID) every minute.
  const einv = setInterval(() => processQueue().catch((e) => console.error('[einvoice]', (e as Error)?.message)), 60_000);
  // AI Growth: exchange with the cloud engine (outbound only) every 15 seconds; idle until it is connected.
  const growth = setInterval(() => runGrowthSync().catch((e) => console.error('[growth sync]', (e as Error)?.message)), 15_000);
  // WhatsApp to patients: due messages every 30 seconds (they wait while off, not connected or outside hours).
  const wa = setInterval(() => processWaQueue().catch((e) => console.error('[whatsapp]', (e as Error)?.message)), 30_000);
  return { scan, einv, growth, wa };
}
