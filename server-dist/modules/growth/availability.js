"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var availability_exports = {};
__export(availability_exports, {
  freeSlots: () => freeSlots
});
module.exports = __toCommonJS(availability_exports);
var import_prisma = require("../../lib/prisma");
const toMin = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
async function freeSlots(db = import_prisma.prisma, opts = {}) {
  const from = opts.from ?? new Date(Date.now() + 2 * 60 * 6e4);
  const days = opts.days ?? 7;
  const rules = await db.growthAvailability.findMany({
    where: { isActive: true, growthService: { isActive: true }, doctor: { isActive: true, deletedAt: null }, ...opts.growthServiceId && { growthServiceId: opts.growthServiceId } },
    include: { growthService: { select: { id: true, name: true } } }
  });
  if (!rules.length) return [];
  const until = new Date(from.getTime() + days * 864e5);
  const appts = await db.appointment.findMany({
    where: { doctorId: { in: [...new Set(rules.map((r) => r.doctorId))] }, status: { in: ["SCHEDULED", "CONFIRMED", "ARRIVED"] }, startAt: { lt: until }, endAt: { gt: from } },
    select: { doctorId: true, startAt: true, endAt: true }
  });
  const byService = /* @__PURE__ */ new Map();
  for (let d = 0; d <= days; d++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + d);
    for (const r of rules.filter((x) => x.weekday === day.getDay())) {
      const step = Math.max(10, r.slotMinutes);
      for (let m = toMin(r.startTime); m + step <= toMin(r.endTime); m += step) {
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(m / 60), m % 60);
        const end = new Date(at.getTime() + step * 6e4);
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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  freeSlots
});
