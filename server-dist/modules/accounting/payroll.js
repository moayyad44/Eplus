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
var payroll_exports = {};
__export(payroll_exports, {
  payrollRouter: () => payrollRouter,
  repostEmployee: () => repostEmployee
});
module.exports = __toCommonJS(payroll_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_journal = require("./journal");
var import_link = require("./link");
var import_settings = require("../../lib/settings");
var import_common = require("./common");
var import_payrollCalc = require("./payrollCalc");
var import_policy = require("../staff/policy");
var import_context = require("../../auth/context");
const payrollRouter = (0, import_express.Router)();
const month = import_zod.z.string().regex(/^\d{4}-\d{2}$/, "\u0627\u0644\u0634\u0647\u0631 \u0628\u0635\u064A\u063A\u0629 YYYY-MM");
const day = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const allowances = import_zod.z.array(import_zod.z.object({ name: import_zod.z.string().trim().min(1).max(60), amount: import_zod.z.coerce.number().min(0).max(1e5) })).max(20);
const fixedDeductions = import_zod.z.array(import_zod.z.object({ name: import_zod.z.string().trim().min(1, "\u0627\u0643\u062A\u0628 \u0627\u0633\u0645 \u0627\u0644\u062E\u0635\u0645").max(60), amount: import_zod.z.coerce.number().min(0).max(1e5), accountId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u0635\u0645") })).max(20);
payrollRouter.get("/payroll/profiles", (0, import_auth.requireAnyPerm)("accounting.payroll.view", "accounting.payroll.manage"), (0, import_http.ah)(async (_req, res) => {
  const [users, profiles, cfg] = await Promise.all([
    import_prisma.prisma.user.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, fullName: true, staffType: true, specialty: true, role: { select: { name: true } } }, orderBy: { fullName: "asc" } }),
    import_prisma.prisma.salaryProfile.findMany(),
    (0, import_settings.getSetting)("accounting")
  ]);
  res.json(users.map((u) => ({ user: u, profile: profiles.find((p) => p.userId === u.id) ?? null, accountId: cfg.employeeAccounts[u.id] ?? null })));
}));
payrollRouter.put("/payroll/profiles/:userId", (0, import_auth.requirePerm)("accounting.payroll.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ jobTitle: (0, import_http.nullableStr)(100), payType: import_zod.z.enum(["MONTHLY", "HOURLY"]).default("MONTHLY"), basic: import_zod.z.coerce.number().min(0).max(1e6).default(0), hourlyRate: import_zod.z.coerce.number().min(0).max(1e4).default(0), allowances: allowances.default([]), socialSecurity: import_zod.z.boolean().default(false), ssWage: import_zod.z.coerce.number().min(0).max(1e6).nullable().default(null), fixedDeductions: fixedDeductions.default([]), paymentMethod: import_zod.z.enum(["CASH", "TRANSFER", "CHEQUE"]).default("TRANSFER"), treasuryId: import_zod.z.string().uuid().nullable().optional(), isActive: import_zod.z.boolean().default(true), policy: import_policy.empPolicySchema.optional(), accountId: import_zod.z.string().uuid().nullable().optional() }), req.body);
  const u = await import_prisma.prisma.user.findUnique({ where: { id: req.params.userId } });
  if (!u) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0648\u0638\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const before = await import_prisma.prisma.salaryProfile.findUnique({ where: { userId: u.id } });
  if (b.isActive && b.payType === "HOURLY" && !b.hourlyRate) throw (0, import_errors.badRequest)("\u0623\u062F\u062E\u0644 \u0623\u062C\u0631 \u0627\u0644\u0633\u0627\u0639\u0629");
  if (b.payType === "HOURLY" && b.socialSecurity) throw (0, import_errors.badRequest)("\u0627\u0644\u0636\u0645\u0627\u0646 \u0627\u0644\u0627\u062C\u062A\u0645\u0627\u0639\u064A \u0644\u0644\u0631\u0648\u0627\u062A\u0628 \u0627\u0644\u0634\u0647\u0631\u064A\u0629 \u0641\u0642\u0637");
  const accIds = [...new Set(b.fixedDeductions.map((f) => f.accountId))];
  if (accIds.length && await import_prisma.prisma.account.count({ where: { id: { in: accIds }, isActive: true, isGroup: false } }) !== accIds.length) throw (0, import_errors.badRequest)("\u062D\u0633\u0627\u0628 \u0623\u062D\u062F \u0627\u0644\u062E\u0635\u0648\u0645\u0627\u062A \u0627\u0644\u062B\u0627\u0628\u062A\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D (\u0627\u062E\u062A\u0631 \u062D\u0633\u0627\u0628\u0627\u064B \u0641\u0631\u0639\u064A\u0627\u064B \u0641\u0639\u0627\u0644\u0627\u064B)");
  const { accountId, ...rest } = b;
  const data = { ...rest, ssWage: b.socialSecurity && b.ssWage !== null ? (0, import_money.r3)(b.ssWage) : null, basic: b.payType === "HOURLY" ? 0 : (0, import_money.r3)(b.basic), hourlyRate: b.payType === "HOURLY" ? (0, import_money.r3)(b.hourlyRate) : 0 };
  const p = await import_prisma.prisma.$transaction(async (tx) => {
    const saved = await tx.salaryProfile.upsert({ where: { userId: u.id }, create: { userId: u.id, ...data }, update: data });
    if (accountId !== void 0 && (0, import_context.can)(req.ctx, "accounting.settings")) {
      const changed = await (0, import_link.setMapping)(tx, "employeeAccounts", u.id, accountId).catch((e) => {
        throw (0, import_errors.badRequest)(e.message);
      });
      if (changed) await (0, import_audit.audit)(tx, req.ctx, { action: "accounting.settings", entityType: "setting", entityId: "accounting", summary: `\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0648\u0638\u0641 ${u.fullName}` });
    }
    await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.profile", entityType: "salary_profile", entityId: u.id, summary: `\u0628\u064A\u0627\u0646\u0627\u062A \u0631\u0627\u062A\u0628 ${u.fullName}`, before, after: saved });
    return saved;
  });
  const moved = accountId !== void 0 && (0, import_context.can)(req.ctx, "accounting.settings") ? await repostEmployee(u.id) : null;
  res.json({ ...p, accountId: (await (0, import_settings.getSetting)("accounting")).employeeAccounts[u.id] ?? null, moved });
}));
payrollRouter.get("/payroll/advances", (0, import_auth.requireAnyPerm)("accounting.payroll.view", "accounting.payroll.manage"), (0, import_http.ah)(async (_req, res) => {
  const rows = await import_prisma.prisma.employeeAdvance.findMany({ orderBy: { date: "desc" }, take: 500 });
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, fullName: true } });
  res.json(rows.map((a) => ({ ...a, date: (0, import_dates.dateOnlyStr)(a.date), user: users.find((u) => u.id === a.userId)?.fullName, remaining: (0, import_money.D)(a.amount).sub(a.recovered).toNumber() })));
}));
payrollRouter.post("/payroll/advances", (0, import_auth.requirePerm)("accounting.payroll.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ userId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0645\u0648\u0638\u0641"), date: day, amount: import_zod.z.coerce.number().positive().max(1e6), installment: import_zod.z.coerce.number().positive(), treasuryId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0623\u0648 \u0627\u0644\u0628\u0646\u0643"), notes: (0, import_http.nullableStr)(300) }), req.body);
  if (b.installment > b.amount) throw (0, import_errors.badRequest)("\u0627\u0644\u0642\u0633\u0637 \u0627\u0644\u0634\u0647\u0631\u064A \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0633\u0644\u0641\u0629");
  const a = await import_prisma.prisma.$transaction(async (tx) => {
    const created = await tx.employeeAdvance.create({ data: { ...b, date: (0, import_journal.dayOf)(b.date), amount: (0, import_money.r3)(b.amount), installment: (0, import_money.r3)(b.installment), number: await (0, import_common.docNumber)(tx, "ADV"), createdById: req.ctx.userId } });
    await (0, import_link.postDoc)(tx, "advance", created.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.advance", entityType: "employee_advance", entityId: created.id, summary: `${created.number}: ${b.amount}` });
    return created;
  });
  res.status(201).json(a);
}));
payrollRouter.post("/payroll/advances/:id/cancel", (0, import_auth.requirePerm)("accounting.payroll.manage"), (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction(async (tx) => {
    const a = await tx.employeeAdvance.findUnique({ where: { id: req.params.id } });
    if (!a || a.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0627\u0644\u0633\u0644\u0641\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0623\u0648 \u0645\u0644\u063A\u0627\u0629");
    if ((0, import_money.D)(a.recovered).gt(0)) throw (0, import_errors.badRequest)("\u0628\u062F\u0623 \u0627\u0633\u062A\u0631\u062F\u0627\u062F \u0627\u0644\u0633\u0644\u0641\u0629 \u0645\u0646 \u0627\u0644\u0631\u0648\u0627\u062A\u0628\u061B \u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0624\u0647\u0627");
    await tx.employeeAdvance.update({ where: { id: a.id }, data: { status: "CANCELLED" } });
    await (0, import_link.postDoc)(tx, "advance", a.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.advance_cancel", entityType: "employee_advance", entityId: a.id, summary: a.number });
  });
  res.json({ ok: true });
}));
async function loadRun(id) {
  const r = await import_prisma.prisma.payrollRun.findUnique({ where: { id }, include: { slips: { include: { items: { orderBy: [{ date: "asc" }, { kind: "asc" }] } } } } });
  if (!r) throw (0, import_errors.notFound)("\u0643\u0634\u0641 \u0627\u0644\u0631\u0648\u0627\u062A\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: r.slips.map((s) => s.userId) } }, select: { id: true, fullName: true } });
  const entries = await import_prisma.prisma.journalEntry.findMany({ where: { sourceKey: { in: [`payroll:${r.id}`, `payroll-pay:${r.id}`] } }, select: { id: true, number: true, sourceKey: true, status: true } });
  return {
    ...r,
    dueDate: r.dueDate && (0, import_dates.dateOnlyStr)(r.dueDate),
    paidDate: r.paidDate && (0, import_dates.dateOnlyStr)(r.paidDate),
    entries,
    slips: r.slips.map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, date: (0, import_dates.dateOnlyStr)(i.date) })), user: users.find((u) => u.id === s.userId)?.fullName ?? "" })).sort((a, b) => a.user.localeCompare(b.user, "ar"))
  };
}
payrollRouter.get("/payroll/runs", (0, import_auth.requireAnyPerm)("accounting.payroll.view", "accounting.payroll.manage"), (0, import_http.ah)(async (_req, res) => {
  const runs = await import_prisma.prisma.payrollRun.findMany({ orderBy: { month: "desc" }, include: { slips: { select: { net: true } } } });
  res.json(runs.map((r) => ({ ...r, slips: void 0, employees: r.slips.length, total: r.slips.reduce((t, s) => t.add(s.net), (0, import_money.D)(0)).toNumber() })));
}));
payrollRouter.get("/payroll/runs/:id", (0, import_auth.requireAnyPerm)("accounting.payroll.view", "accounting.payroll.manage"), (0, import_http.ah)(async (req, res) => res.json(await loadRun(req.params.id))));
const monthRange = (month2) => {
  const [y, m] = month2.split("-").map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 0)) };
};
async function calculateRun(tx, runId, month2, fresh) {
  const { from, to } = monthRange(month2);
  const policy = await (0, import_policy.getPolicy)(tx);
  const profiles = await tx.salaryProfile.findMany({ where: { isActive: true, OR: [{ basic: { gt: 0 } }, { payType: "HOURLY", hourlyRate: { gt: 0 } }] } });
  if (!profiles.length) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u0648\u0638\u0641\u0648\u0646 \u0644\u0647\u0645 \u0628\u064A\u0627\u0646\u0627\u062A \u0631\u0627\u062A\u0628");
  const emp = new Map(profiles.map((p) => [p.userId, (0, import_policy.readEmpPolicy)(p.policy)]));
  await (0, import_policy.reevaluate)(tx, profiles.map((p) => p.userId), from, to, policy, emp);
  const adv = await tx.employeeAdvance.findMany({ where: { status: "ACTIVE", userId: { in: profiles.map((p) => p.userId) } } });
  const existing = await tx.payslip.findMany({ where: { runId }, include: { items: true } });
  for (const p of profiles) {
    const { items, fields } = await (0, import_payrollCalc.calculate)(tx, p, from, to, policy, emp.get(p.userId) ?? {});
    const old = existing.find((s) => s.userId === p.userId);
    const keep = new Map((old?.items ?? []).map((i) => [`${i.kind}|${i.sourceId}`, i]));
    const lines = items.map((i) => {
      const k = keep.get(`${i.kind}|${i.sourceId}`);
      return { ...i, waived: k?.waived ?? false, waiveReason: k?.waiveReason ?? null };
    });
    const manual = old ? { commission: old.commission, bonus: old.bonus, deductions: old.deductions, advance: old.advance, ...!policy.payroll.autoAllowances && { allowances: old.allowances } } : { commission: (0, import_money.D)(0), bonus: (0, import_money.D)(0), deductions: (0, import_money.D)(0), advance: (0, import_money.r3)(adv.filter((a) => a.userId === p.userId).reduce((t, a) => t.add(import_client.Prisma.Decimal.min(a.installment, (0, import_money.D)(a.amount).sub(a.recovered))), (0, import_money.D)(0))) };
    const data = { ...fields, ...manual, ...(0, import_payrollCalc.totals)(lines) };
    const slip = old ? await tx.payslip.update({ where: { id: old.id }, data: { ...data, net: (0, import_payrollCalc.netOf)(data) } }) : await tx.payslip.create({ data: { runId, userId: p.userId, ...data, net: (0, import_payrollCalc.netOf)(data) } });
    const now = new Set(lines.map((i) => `${i.kind}|${i.sourceId}`));
    const gone = (old?.items ?? []).filter((i) => !now.has(`${i.kind}|${i.sourceId}`)).map((i) => i.id);
    if (gone.length) await tx.payslipItem.deleteMany({ where: { id: { in: gone } } });
    for (const i of lines) {
      const k = keep.get(`${i.kind}|${i.sourceId}`);
      const { kind, sourceId, ...rest } = i;
      if (k) await tx.payslipItem.update({ where: { id: k.id }, data: rest });
      else await tx.payslipItem.create({ data: { slipId: slip.id, kind, sourceId, ...rest } });
    }
  }
  if (!fresh) {
    const stale = existing.filter((s) => !profiles.some((p) => p.userId === s.userId)).map((s) => s.id);
    if (stale.length) await tx.payslip.deleteMany({ where: { id: { in: stale } } });
  }
  return profiles.length;
}
payrollRouter.post("/payroll/runs", (0, import_auth.requirePerm)("accounting.payroll.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ month, dueDate: day.nullable().optional() }), req.body);
  const { to } = monthRange(b.month);
  const run = await import_prisma.prisma.$transaction(async (tx) => {
    if (await tx.payrollRun.findUnique({ where: { month: b.month } })) throw (0, import_errors.badRequest)("\u0643\u0634\u0641 \u0647\u0630\u0627 \u0627\u0644\u0634\u0647\u0631 \u0645\u0648\u062C\u0648\u062F");
    const created = await tx.payrollRun.create({ data: { month: b.month, dueDate: b.dueDate ? (0, import_journal.dayOf)(b.dueDate) : to, createdById: req.ctx.userId } });
    const n = await calculateRun(tx, created.id, b.month, true);
    await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.prepare", entityType: "payroll_run", entityId: created.id, summary: `\u0625\u0639\u062F\u0627\u062F \u0631\u0648\u0627\u062A\u0628 ${b.month}: ${n} \u0645\u0648\u0638\u0641` });
    return created;
  }, { timeout: 6e4 });
  res.status(201).json(await loadRun(run.id));
}));
payrollRouter.post("/payroll/runs/:id/recalculate", (0, import_auth.requirePerm)("accounting.payroll.manage"), (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction(async (tx) => {
    const r = await tx.payrollRun.findUnique({ where: { id: req.params.id } });
    if (!r) throw (0, import_errors.notFound)("\u0643\u0634\u0641 \u0627\u0644\u0631\u0648\u0627\u062A\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    if (r.status !== "DRAFT") throw (0, import_errors.badRequest)("\u0627\u0644\u0643\u0634\u0641 \u0645\u0639\u062A\u0645\u062F\u061B \u0623\u0639\u062F \u0641\u062A\u062D\u0647 \u0644\u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0627\u062D\u062A\u0633\u0627\u0628");
    const n = await calculateRun(tx, r.id, r.month, false);
    await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.recalculate", entityType: "payroll_run", entityId: r.id, summary: `\u0625\u0639\u0627\u062F\u0629 \u0627\u062D\u062A\u0633\u0627\u0628 \u0631\u0648\u0627\u062A\u0628 ${r.month} \u0645\u0646 \u0627\u0644\u062F\u0648\u0627\u0645: ${n} \u0645\u0648\u0638\u0641` });
  }, { timeout: 6e4 });
  res.json(await loadRun(req.params.id));
}));
const slipEdit = import_zod.z.object({ hours: import_zod.z.coerce.number().min(0).max(744), hourlyRate: import_zod.z.coerce.number().min(0).max(1e4), allowances: import_zod.z.coerce.number().min(0), commission: import_zod.z.coerce.number().min(0), bonus: import_zod.z.coerce.number().min(0), deductions: import_zod.z.coerce.number().min(0), advance: import_zod.z.coerce.number().min(0), notes: (0, import_http.nullableStr)(300) }).partial();
async function applyEdit(tx, slipId, b) {
  const s = await tx.payslip.findUniqueOrThrow({ where: { id: slipId } });
  const { hours, hourlyRate, notes, ...money } = b;
  const hourly = s.payType === "HOURLY";
  if (!hourly && (hours !== void 0 || hourlyRate !== void 0)) throw (0, import_errors.badRequest)("\u0627\u0644\u0633\u0627\u0639\u0627\u062A \u0648\u0623\u062C\u0631 \u0627\u0644\u0633\u0627\u0639\u0629 \u0644\u0644\u0645\u0648\u0638\u0641\u064A\u0646 \u0628\u0627\u0644\u0633\u0627\u0639\u0629 \u0641\u0642\u0637");
  const hrs = hours !== void 0 ? (0, import_money.D)(hours).toDecimalPlaces(2) : (0, import_money.D)(s.hours), rate = hourlyRate !== void 0 ? (0, import_money.r3)(hourlyRate) : (0, import_money.D)(s.hourlyRate);
  const hourData = hourly ? { hours: hrs, hourlyRate: rate, basic: (0, import_money.r3)(hrs.mul(rate)) } : {};
  const moneyData = Object.fromEntries(Object.entries(money).filter(([, v]) => v !== void 0).map(([k, v]) => [k, (0, import_money.r3)(v)]));
  if (b.advance !== void 0) {
    const open = (await tx.employeeAdvance.findMany({ where: { userId: s.userId, status: "ACTIVE" } })).reduce((t, a) => t.add((0, import_money.D)(a.amount).sub(a.recovered)), (0, import_money.D)(0));
    if ((0, import_money.D)(b.advance).gt(open)) throw (0, import_errors.badRequest)(`\u0627\u0633\u062A\u0631\u062F\u0627\u062F \u0627\u0644\u0633\u0644\u0641 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0645\u062A\u0628\u0642\u064A (${open.toFixed(3)})`);
  }
  const merged = { ...s, ...hourData, ...moneyData };
  const n = (0, import_payrollCalc.netOf)(merged);
  if (n.lt(0)) throw (0, import_errors.badRequest)("\u0635\u0627\u0641\u064A \u0627\u0644\u0631\u0627\u062A\u0628 \u0633\u0627\u0644\u0628");
  await tx.payslip.update({ where: { id: s.id }, data: { ...hourData, ...moneyData, ...notes !== void 0 && { notes }, net: n, pendingAdjust: import_client.Prisma.DbNull } });
}
async function draftSlip(tx, runId, slipId) {
  const s = await tx.payslip.findUnique({ where: { id: slipId }, include: { run: true } });
  if (!s || s.runId !== runId) throw (0, import_errors.notFound)();
  if (s.run.status !== "DRAFT") throw (0, import_errors.badRequest)("\u0627\u0644\u0643\u0634\u0641 \u0645\u0639\u062A\u0645\u062F\u061B \u0623\u0639\u062F \u0641\u062A\u062D\u0647 \u0644\u0644\u062A\u0639\u062F\u064A\u0644");
  return s;
}
payrollRouter.put("/payroll/runs/:id/slips/:slipId", (0, import_auth.requirePerm)("accounting.payroll.adjust"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(slipEdit, req.body);
  const pending = await import_prisma.prisma.$transaction(async (tx) => {
    const s = await draftSlip(tx, req.params.id, req.params.slipId);
    const policy = await (0, import_policy.getPolicy)(tx);
    if (policy.payroll.adjustmentsNeedApproval && !(0, import_context.can)(req.ctx, "accounting.payroll.approve")) {
      const { notes, ...values } = b;
      await tx.payslip.update({ where: { id: s.id }, data: { pendingAdjust: { values, byId: req.ctx.userId, byName: req.ctx.userName, at: (/* @__PURE__ */ new Date()).toISOString() }, ...notes !== void 0 && { notes } } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.adjust_request", entityType: "payslip", entityId: s.id, summary: "\u062A\u0639\u062F\u064A\u0644 \u0639\u0644\u0649 \u0642\u0633\u064A\u0645\u0629 \u0631\u0627\u062A\u0628 \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F", after: values });
      return true;
    }
    await applyEdit(tx, s.id, b);
    await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.adjust", entityType: "payslip", entityId: s.id, summary: "\u062A\u0639\u062F\u064A\u0644 \u0642\u0633\u064A\u0645\u0629 \u0631\u0627\u062A\u0628", before: s, after: await tx.payslip.findUnique({ where: { id: s.id } }) });
    return false;
  });
  res.json({ ...await loadRun(req.params.id), pending });
}));
payrollRouter.post("/payroll/runs/:id/slips/:slipId/adjust-decision", (0, import_auth.requirePerm)("accounting.payroll.approve"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ accept: import_zod.z.boolean(), reason: import_zod.z.string().trim().max(300).optional() }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const s = await draftSlip(tx, req.params.id, req.params.slipId);
    const pa = s.pendingAdjust;
    if (!pa?.values) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u0639\u062F\u064A\u0644 \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F");
    if (b.accept) await applyEdit(tx, s.id, slipEdit.parse(pa.values));
    else await tx.payslip.update({ where: { id: s.id }, data: { pendingAdjust: import_client.Prisma.DbNull } });
    await (0, import_audit.audit)(tx, req.ctx, { action: b.accept ? "payroll.adjust_approve" : "payroll.adjust_reject", entityType: "payslip", entityId: s.id, summary: `${b.accept ? "\u0627\u0639\u062A\u0645\u0627\u062F" : "\u0631\u0641\u0636"} \u062A\u0639\u062F\u064A\u0644 \u0642\u0633\u064A\u0645\u0629 \u0631\u0627\u062A\u0628${b.reason ? ` \u2014 ${b.reason}` : ""}`, before: pa.values });
  });
  res.json(await loadRun(req.params.id));
}));
payrollRouter.post("/payroll/runs/:id/items/:itemId/waive", (0, import_auth.requirePerm)("accounting.payroll.approve"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ waived: import_zod.z.boolean(), reason: import_zod.z.string().trim().min(3, "\u0627\u0643\u062A\u0628 \u0633\u0628\u0628 \u0627\u0644\u0625\u0639\u0641\u0627\u0621").max(300) }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const it = await tx.payslipItem.findUnique({ where: { id: req.params.itemId } });
    if (!it) throw (0, import_errors.notFound)();
    const s = await draftSlip(tx, req.params.id, it.slipId);
    await tx.payslipItem.update({ where: { id: it.id }, data: { waived: b.waived, waiveReason: b.waived ? b.reason : null } });
    const items = await tx.payslipItem.findMany({ where: { slipId: s.id } });
    const t = (0, import_payrollCalc.totals)(items);
    const n = (0, import_payrollCalc.netOf)({ ...s, ...t });
    if (n.lt(0)) throw (0, import_errors.badRequest)("\u0635\u0627\u0641\u064A \u0627\u0644\u0631\u0627\u062A\u0628 \u0633\u0627\u0644\u0628");
    await tx.payslip.update({ where: { id: s.id }, data: { ...t, net: n } });
    await (0, import_audit.audit)(tx, req.ctx, { action: b.waived ? "payroll.item_waive" : "payroll.item_restore", entityType: "payslip_item", entityId: it.id, summary: `${b.waived ? "\u0625\u0639\u0641\u0627\u0621 \u0645\u0646" : "\u0625\u0644\u063A\u0627\u0621 \u0625\u0639\u0641\u0627\u0621"} ${it.kind} ${(0, import_dates.dateOnlyStr)(it.date)} (${it.amount}) \u2014 ${b.reason}` });
  });
  res.json(await loadRun(req.params.id));
}));
async function recover(tx, runId, sign) {
  const slips = await tx.payslip.findMany({ where: { runId, advance: { gt: 0 } } });
  for (const s of slips) {
    let left = (0, import_money.D)(s.advance);
    const advs = await tx.employeeAdvance.findMany({ where: { userId: s.userId, status: "ACTIVE" }, orderBy: { date: sign > 0 ? "asc" : "desc" } });
    for (const a of advs) {
      if (left.lte(0)) break;
      const room = sign > 0 ? (0, import_money.D)(a.amount).sub(a.recovered) : (0, import_money.D)(a.recovered);
      const take = import_client.Prisma.Decimal.min(room, left);
      if (take.gt(0)) await tx.employeeAdvance.update({ where: { id: a.id }, data: { recovered: (0, import_money.D)(a.recovered).add(take.mul(sign)) } });
      left = left.sub(take);
    }
  }
}
payrollRouter.post("/payroll/runs/:id/approve", (0, import_auth.requirePerm)("accounting.payroll.approve"), (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction(async (tx) => {
    const r = await tx.payrollRun.findUnique({ where: { id: req.params.id } });
    if (!r || r.status !== "DRAFT") throw (0, import_errors.badRequest)("\u0627\u0644\u0643\u0634\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0623\u0648 \u0645\u0639\u062A\u0645\u062F");
    const waiting = await tx.payslip.count({ where: { runId: r.id, pendingAdjust: { not: import_client.Prisma.DbNull } } });
    if (waiting) throw (0, import_errors.badRequest)(`\u064A\u0648\u062C\u062F ${waiting} \u062A\u0639\u062F\u064A\u0644 \u0639\u0644\u0649 \u0627\u0644\u0642\u0633\u0627\u0626\u0645 \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F\u061B \u0627\u0639\u062A\u0645\u062F\u0647\u0627 \u0623\u0648 \u0627\u0631\u0641\u0636\u0647\u0627 \u0623\u0648\u0644\u0627\u064B`);
    await tx.payrollRun.update({ where: { id: r.id }, data: { status: "APPROVED", approvedById: req.ctx.userId } });
    await recover(tx, r.id, 1);
    await (0, import_link.postDoc)(tx, "payroll", r.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.approve", entityType: "payroll_run", entityId: r.id, summary: `\u0627\u0639\u062A\u0645\u0627\u062F \u0631\u0648\u0627\u062A\u0628 ${r.month}` });
  });
  res.json(await loadRun(req.params.id));
}));
payrollRouter.post("/payroll/runs/:id/reopen", (0, import_auth.requirePerm)("accounting.payroll.approve"), (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction(async (tx) => {
    const r = await tx.payrollRun.findUnique({ where: { id: req.params.id } });
    if (!r || r.status !== "APPROVED") throw (0, import_errors.badRequest)("\u064A\u0645\u0643\u0646 \u0625\u0639\u0627\u062F\u0629 \u0641\u062A\u062D \u0643\u0634\u0641 \u0645\u0639\u062A\u0645\u062F \u063A\u064A\u0631 \u0645\u062F\u0641\u0648\u0639 \u0641\u0642\u0637");
    await tx.payrollRun.update({ where: { id: r.id }, data: { status: "DRAFT", approvedById: null } });
    await recover(tx, r.id, -1);
    await (0, import_link.postDoc)(tx, "payroll", r.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.reopen", entityType: "payroll_run", entityId: r.id, summary: `\u0625\u0639\u0627\u062F\u0629 \u0641\u062A\u062D \u0631\u0648\u0627\u062A\u0628 ${r.month}` });
  });
  res.json(await loadRun(req.params.id));
}));
payrollRouter.post("/payroll/runs/:id/pay", (0, import_auth.requirePerm)("accounting.payroll.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ date: day, treasuryId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0623\u0648 \u0627\u0644\u0628\u0646\u0643") }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const r = await tx.payrollRun.findUnique({ where: { id: req.params.id } });
    if (!r || r.status !== "APPROVED") throw (0, import_errors.badRequest)("\u0627\u0639\u062A\u0645\u062F \u0627\u0644\u0643\u0634\u0641 \u0642\u0628\u0644 \u0635\u0631\u0641\u0647");
    await tx.payrollRun.update({ where: { id: r.id }, data: { status: "PAID", paidDate: (0, import_journal.dayOf)(b.date), treasuryId: b.treasuryId } });
    await (0, import_link.postDoc)(tx, "payroll-pay", r.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "payroll.pay", entityType: "payroll_run", entityId: r.id, summary: `\u0635\u0631\u0641 \u0631\u0648\u0627\u062A\u0628 ${r.month}` });
  });
  res.json(await loadRun(req.params.id));
}));
async function repostEmployee(userId) {
  const [advances, runs] = await Promise.all([
    import_prisma.prisma.employeeAdvance.findMany({ where: { userId }, select: { id: true } }),
    import_prisma.prisma.payrollRun.findMany({ where: { status: { not: "DRAFT" }, slips: { some: { userId } } }, select: { id: true, status: true } })
  ]);
  const docs = [
    ...advances.map((a) => ["advance", a.id]),
    ...runs.flatMap((r) => [["payroll", r.id], ...r.status === "PAID" ? [["payroll-pay", r.id]] : []])
  ];
  let updated = 0, kept = 0;
  for (const [kind, id] of docs) {
    if (!await import_prisma.prisma.journalEntry.findUnique({ where: { sourceKey: `${kind}:${id}` }, select: { id: true } })) continue;
    try {
      await import_prisma.prisma.$transaction((tx) => (0, import_link.postDoc)(tx, kind, id));
      updated++;
    } catch {
      kept++;
    }
  }
  return { updated, kept };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  payrollRouter,
  repostEmployee
});
