import type { Db } from '../../lib/prisma';
import { prisma } from '../../lib/prisma';

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/**
 * Free booking times per service line for the next days: the weekly hours set for the line, minus the doctor's
 * existing appointments (scheduled / confirmed / arrived). Times are in the clinic's time zone (server TZ).
 */
export async function freeSlots(db: Db = prisma, opts: { days?: number; from?: Date; perService?: number; growthServiceId?: string } = {}) {
  const from = opts.from ?? new Date(Date.now() + 2 * 60 * 60_000); // not sooner than 2 hours from now
  const days = opts.days ?? 7;
  const rules = await db.growthAvailability.findMany({
    where: { isActive: true, growthService: { isActive: true }, doctor: { isActive: true, deletedAt: null }, ...(opts.growthServiceId && { growthServiceId: opts.growthServiceId }) },
    include: { growthService: { select: { id: true, name: true } } },
  });
  if (!rules.length) return [];
  const until = new Date(from.getTime() + days * 86_400_000);
  const appts = await db.appointment.findMany({
    where: { doctorId: { in: [...new Set(rules.map((r) => r.doctorId))] }, status: { in: ['SCHEDULED', 'CONFIRMED', 'ARRIVED'] }, startAt: { lt: until }, endAt: { gt: from } },
    select: { doctorId: true, startAt: true, endAt: true },
  });
  const byService = new Map<string, { serviceId: string; serviceName: string; slots: { at: Date; doctorId: string }[] }>();
  for (let d = 0; d <= days; d++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + d);
    for (const r of rules.filter((x) => x.weekday === day.getDay())) {
      const step = Math.max(10, r.slotMinutes);
      for (let m = toMin(r.startTime); m + step <= toMin(r.endTime); m += step) {
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(m / 60), m % 60);
        const end = new Date(at.getTime() + step * 60_000);
        if (at < from || at >= until) continue;
        if (appts.some((a) => a.doctorId === r.doctorId && a.startAt < end && a.endAt > at)) continue;
        const e = byService.get(r.growthServiceId) ?? { serviceId: r.growthService.id, serviceName: r.growthService.name, slots: [] };
        if (!e.slots.some((s) => s.at.getTime() === at.getTime())) e.slots.push({ at, doctorId: r.doctorId });
        byService.set(r.growthServiceId, e);
      }
    }
  }
  return [...byService.values()].map((e) => ({ ...e, slots: e.slots.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, opts.perService ?? 40) }));
}
