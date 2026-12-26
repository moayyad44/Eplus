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
var routes_exports = {};
__export(routes_exports, {
  accountingRouter: () => accountingRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_settings = require("../../lib/settings");
var import_context = require("../../auth/context");
var import_journal = require("./journal");
var import_ledger = require("./ledger");
var import_opening = require("./opening");
var import_treasury = require("./treasury");
var import_visa = require("./visa");
var import_cheques = require("./cheques");
var import_accounts = require("./accounts");
var import_payroll = require("./payroll");
var import_assets = require("./assets");
var import_analytics = require("./analytics");
var import_bankrec = require("./bankrec");
var import_imports = require("./imports");
var import_link = require("./link");
const accountingRouter = (0, import_express.Router)();
accountingRouter.use((0, import_auth.requirePerm)("accounting.access"));
accountingRouter.use(import_opening.openingRouter);
accountingRouter.use(import_treasury.treasuryRouter);
accountingRouter.use(import_visa.visaRouter);
accountingRouter.use(import_cheques.chequesRouter);
accountingRouter.use(import_payroll.payrollRouter);
accountingRouter.use(import_assets.assetsRouter);
accountingRouter.use(import_analytics.analyticsRouter);
accountingRouter.use(import_bankrec.bankRecRouter);
accountingRouter.use(import_imports.importsRouter);
const today = () => (0, import_journal.dayOf)((/* @__PURE__ */ new Date()).toLocaleDateString("en-CA"));
const monthStart = () => (0, import_journal.dayOf)(`${(/* @__PURE__ */ new Date()).toLocaleDateString("en-CA").slice(0, 7)}-01`);
const day = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
const money = import_zod.z.union([import_zod.z.number(), import_zod.z.string()]).optional().nullable();
accountingRouter.get("/settings", (0, import_http.ah)(async (_req, res) => res.json(await (0, import_link.pinMappings)())));
accountingRouter.put("/settings", (0, import_auth.requirePerm)("accounting.settings"), (0, import_http.ah)(async (req, res) => {
  const current = await (0, import_settings.getSetting)("accounting");
  const body = { ...req.body ?? {} };
  for (const k of ["accountMap", "methodAccounts", "expenseAccounts", "revenueAccounts", "insuranceAccounts", "employeeAccounts", "supplierAccounts"]) {
    const sent = body[k];
    if (!sent || typeof sent !== "object") continue;
    const merged = { ...current[k] };
    for (const [id, acc] of Object.entries(sent)) {
      if (acc) merged[id] = acc;
      else delete merged[id];
    }
    body[k] = merged;
  }
  delete body.mappingPinned;
  const value = import_settings.settingSchemas.accounting.parse({ ...current, ...body });
  const mapped = [...Object.values(value.accountMap), ...Object.values(value.methodAccounts), ...Object.values(value.expenseAccounts), ...Object.values(value.revenueAccounts), ...Object.values(value.insuranceAccounts), ...Object.values(value.employeeAccounts), ...Object.values(value.supplierAccounts)];
  if (mapped.length) {
    const found = await import_prisma.prisma.account.findMany({ where: { id: { in: mapped } } });
    for (const id of new Set(mapped)) {
      const a = found.find((x) => x.id === id);
      if (!a) throw (0, import_errors.badRequest)("\u0623\u062D\u062F \u0627\u0644\u062D\u0633\u0627\u0628\u0627\u062A \u0627\u0644\u0645\u062E\u062A\u0627\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      if (a.isGroup) throw (0, import_errors.badRequest)(`\xAB${a.name}\xBB \u062D\u0633\u0627\u0628 \u0631\u0626\u064A\u0633\u064A\u061B \u0627\u062E\u062A\u0631 \u062D\u0633\u0627\u0628\u0627\u064B \u0641\u0631\u0639\u064A\u0627\u064B`);
      if (!a.isActive) throw (0, import_errors.badRequest)(`\u0627\u0644\u062D\u0633\u0627\u0628 \xAB${a.name}\xBB \u0645\u0648\u0642\u0648\u0641`);
    }
  }
  if (current.startDate && value.startDate !== current.startDate && await import_prisma.prisma.journalEntry.count({ where: { sourceType: { not: null }, status: "POSTED" } })) {
    throw (0, import_errors.badRequest)("\u0628\u062F\u0623 \u0627\u0644\u062A\u0631\u062D\u064A\u0644 \u0627\u0644\u062A\u0644\u0642\u0627\u0626\u064A \u0628\u0627\u0644\u0641\u0639\u0644\u061B \u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u063A\u064A\u064A\u0631 \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0628\u062F\u0621");
  }
  await import_prisma.prisma.$transaction(async (tx) => {
    await tx.setting.upsert({ where: { key: "accounting" }, create: { key: "accounting", value, updatedBy: req.ctx.userId }, update: { value, updatedBy: req.ctx.userId } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "accounting.settings", entityType: "setting", entityId: "accounting", before: current, after: value });
  });
  if (value.startDate && value.startDate !== current.startDate) {
    await (0, import_link.resyncFrom)(value.startDate);
    void (0, import_link.processPending)();
  } else if (["accountMap", "methodAccounts", "expenseAccounts", "revenueAccounts", "insuranceAccounts"].some((k) => JSON.stringify(value[k]) !== JSON.stringify(current[k]))) await (0, import_link.retryFailed)();
  for (const u of /* @__PURE__ */ new Set([...Object.keys(value.employeeAccounts), ...Object.keys(current.employeeAccounts)])) if (value.employeeAccounts[u] !== current.employeeAccounts[u]) await (0, import_payroll.repostEmployee)(u);
  for (const x of /* @__PURE__ */ new Set([...Object.keys(value.supplierAccounts), ...Object.keys(current.supplierAccounts)])) if (value.supplierAccounts[x] !== current.supplierAccounts[x]) await (0, import_link.repostSupplier)(x);
  res.json(value);
}));
accountingRouter.get("/link/config", (0, import_auth.requirePerm)("accounting.settings"), (0, import_http.ah)(async (_req, res) => {
  await import_prisma.prisma.$transaction((tx) => (0, import_link.ensureInsuranceAccounts)(tx));
  const [m, methods, cats, companies] = await Promise.all([(0, import_link.loadMapping)(), import_prisma.prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } }), import_prisma.prisma.expenseCategory.findMany({ orderBy: { name: "asc" } }), import_prisma.prisma.insuranceCompany.findMany({ orderBy: { nameAr: "asc" }, select: { id: true, nameAr: true, isActive: true } })]);
  const safe = (f) => {
    try {
      return f();
    } catch {
      return null;
    }
  };
  res.json({
    roles: import_link.ROLES.map((k) => ({ key: k, accountId: safe(() => m.role(k)), custom: !!m.cfg.accountMap[k] })),
    // A method or category that was deleted (stopped) is hidden once it has an account; without one it stays so its old operations can still be mapped.
    methods: methods.map((x) => ({ id: x.id, code: x.code, name: x.name, isActive: x.isActive, accountId: safe(() => m.method(x.id)), custom: !!m.cfg.methodAccounts[x.id] })).filter((x) => x.isActive || !x.accountId),
    expenses: cats.map((x) => ({ id: x.id, name: x.name, isActive: x.isActive, accountId: safe(() => m.expense(x.id)), custom: !!m.cfg.expenseAccounts[x.id] })).filter((x) => x.isActive || !x.accountId),
    revenues: Object.keys(import_link.REVENUE_DEFAULT).map((c) => ({ key: c, accountId: safe(() => m.revenue(c)), custom: !!m.cfg.revenueAccounts[c] })),
    insurers: companies.map((x) => ({ id: x.id, name: x.nameAr, isActive: x.isActive, accountId: safe(() => m.insurer(x.id)), custom: !!m.cfg.insuranceAccounts[x.id] }))
  });
}));
accountingRouter.get("/link", (0, import_auth.requireAnyPerm)("accounting.settings", "accounting.journal.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({ status: import_zod.z.enum(["PENDING", "DONE", "FAILED", "SKIPPED"]).optional(), kind: import_zod.z.string().optional() }), req.query);
  const where = { ...q.status && { status: q.status }, ...q.kind && { kind: q.kind } };
  const [items, total, counts, cfg] = await Promise.all([
    import_prisma.prisma.accountingEvent.findMany({ where, orderBy: { queuedAt: "desc" }, ...(0, import_http.paginate)(q) }),
    import_prisma.prisma.accountingEvent.count({ where }),
    import_prisma.prisma.accountingEvent.groupBy({ by: ["status"], _count: true }),
    (0, import_settings.getSetting)("accounting")
  ]);
  const entries = await import_prisma.prisma.journalEntry.findMany({ where: { id: { in: items.map((i) => i.entryId).filter(Boolean) } }, select: { id: true, number: true, status: true } });
  res.json({
    ...(0, import_http.paged)(items.map((i) => ({ ...i, entry: entries.find((e) => e.id === i.entryId) ?? null })), total, q),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
    startDate: cfg.startDate
  });
}));
accountingRouter.post("/link/retry", (0, import_auth.requirePerm)("accounting.settings"), (0, import_http.ah)(async (req, res) => {
  const { ids } = (0, import_validate.parse)(import_zod.z.object({ ids: import_zod.z.array(import_zod.z.string().uuid()).max(1e3).optional() }), req.body);
  res.json(await (0, import_link.retryFailed)(ids));
}));
accountingRouter.post("/link/resync", (0, import_auth.requirePerm)("accounting.settings"), (0, import_http.ah)(async (req, res) => {
  const cfg = await (0, import_settings.getSetting)("accounting");
  if (!cfg.startDate) throw (0, import_errors.badRequest)("\u062D\u062F\u0651\u062F \u062A\u0627\u0631\u064A\u062E \u0628\u062F\u0621 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u0629 \u0623\u0648\u0644\u0627\u064B");
  const queued = await (0, import_link.resyncFrom)(cfg.startDate);
  await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "accounting.resync", entityType: "setting", entityId: "accounting", summary: `\u0625\u0639\u0627\u062F\u0629 \u0641\u062D\u0635 \u0627\u0644\u0631\u0628\u0637 \u0645\u0646\u0630 ${cfg.startDate}: ${queued} \u0639\u0645\u0644\u064A\u0629` });
  const r = await (0, import_link.processPending)(5e3);
  res.json({ queued, ...r });
}));
accountingRouter.get("/accounts", (0, import_auth.requireAnyPerm)("accounting.accounts.view", "accounting.journal.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ from: day.optional(), to: day.optional() }), req.query);
  const to = (0, import_ledger.parseDay)(q.to, today());
  const from = (0, import_ledger.parseDay)(q.from, (0, import_journal.dayOf)(`${(0, import_journal.dayStr)(to).slice(0, 4)}-01-01`));
  const [rows, used] = await Promise.all([
    (0, import_ledger.accountBalances)(from, to),
    import_prisma.prisma.journalLine.groupBy({ by: ["accountId"], _count: true })
  ]);
  res.json(rows.map((r) => ({ ...r, lines: used.find((u) => u.accountId === r.id)?._count ?? 0 })));
}));
accountingRouter.post("/accounts", (0, import_auth.requirePerm)("accounting.accounts.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_accounts.accountBody, req.body);
  const a = await import_prisma.prisma.$transaction((tx) => (0, import_accounts.createAccount)(tx, req.ctx, b));
  res.status(201).json(a);
}));
accountingRouter.put("/accounts/:id", (0, import_auth.requirePerm)("accounting.accounts.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_accounts.accountBody.partial().extend({ isActive: import_zod.z.boolean().optional() }), req.body);
  const a = await import_prisma.prisma.$transaction(async (tx) => {
    const before = await tx.account.findUnique({ where: { id: req.params.id } });
    if (!before) throw (0, import_errors.notFound)("\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    const used = await tx.journalLine.count({ where: { accountId: before.id } });
    if (b.code && b.code !== before.code && await tx.account.findUnique({ where: { code: b.code } })) throw (0, import_errors.badRequest)("\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0633\u062A\u062E\u062F\u0645");
    if (b.type && b.type !== before.type && (used || before.isSystem)) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u063A\u064A\u064A\u0631 \u0646\u0648\u0639 \u062D\u0633\u0627\u0628 \u0639\u0644\u064A\u0647 \u0642\u064A\u0648\u062F \u0623\u0648 \u062D\u0633\u0627\u0628 \u0623\u0633\u0627\u0633\u064A");
    if (b.nature && b.nature !== before.nature && used) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u063A\u064A\u064A\u0631 \u0637\u0628\u064A\u0639\u0629 \u062D\u0633\u0627\u0628 \u0639\u0644\u064A\u0647 \u0642\u064A\u0648\u062F");
    if (b.isGroup !== void 0 && b.isGroup !== before.isGroup) {
      if (b.isGroup && used) throw (0, import_errors.badRequest)("\u0639\u0644\u064A\u0647 \u0642\u064A\u0648\u062F\u061B \u0644\u0627 \u064A\u0645\u0643\u0646 \u062C\u0639\u0644\u0647 \u062D\u0633\u0627\u0628\u0627\u064B \u0631\u0626\u064A\u0633\u064A\u0627\u064B");
      if (!b.isGroup && await tx.account.count({ where: { parentId: before.id } })) throw (0, import_errors.badRequest)("\u0644\u0647 \u062D\u0633\u0627\u0628\u0627\u062A \u0641\u0631\u0639\u064A\u0629");
    }
    if (b.parentId !== void 0 && b.parentId !== before.parentId && b.parentId) {
      const p = await tx.account.findUnique({ where: { id: b.parentId } });
      if (!p) throw (0, import_errors.badRequest)("\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      if (p.type !== (b.type ?? before.type)) throw (0, import_errors.badRequest)("\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0628 \u0645\u0646 \u0646\u0648\u0639 \u0645\u062E\u062A\u0644\u0641");
      for (let cur = p; cur; cur = cur.parentId ? await tx.account.findUnique({ where: { id: cur.parentId } }) : null) if (cur.id === before.id) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062C\u0639\u0644 \u0627\u0644\u062D\u0633\u0627\u0628 \u062A\u0627\u0628\u0639\u0627\u064B \u0644\u0623\u062D\u062F \u0641\u0631\u0648\u0639\u0647");
      if (!p.isGroup) {
        if (p.systemKey || await tx.journalLine.count({ where: { accountId: p.id } }) || await tx.treasury.count({ where: { accountId: p.id } })) throw (0, import_errors.badRequest)(`\xAB${p.name}\xBB \u062D\u0633\u0627\u0628 \u0641\u0631\u0639\u064A \u0639\u0644\u064A\u0647 \u0642\u064A\u0648\u062F\u061B \u0627\u062E\u062A\u0631 \u062D\u0633\u0627\u0628\u0627\u064B \u0631\u0626\u064A\u0633\u064A\u0627\u064B`);
        await tx.account.update({ where: { id: p.id }, data: { isGroup: true } });
      }
    }
    if (b.isActive === false && before.systemKey) throw (0, import_errors.badRequest)("\u062D\u0633\u0627\u0628 \u0623\u0633\u0627\u0633\u064A \u062A\u0633\u062A\u062E\u062F\u0645\u0647 \u0627\u0644\u0642\u064A\u0648\u062F \u0627\u0644\u062A\u0644\u0642\u0627\u0626\u064A\u0629\u061B \u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u064A\u0642\u0627\u0641\u0647");
    const updated = await tx.account.update({ where: { id: before.id }, data: b });
    await (0, import_audit.audit)(tx, req.ctx, { action: "account.update", entityType: "account", entityId: before.id, summary: `${updated.code} ${updated.name}`, before, after: updated });
    return updated;
  });
  res.json(a);
}));
accountingRouter.delete("/accounts/:id", (0, import_auth.requirePerm)("accounting.accounts.manage"), (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction(async (tx) => {
    const a = await tx.account.findUnique({ where: { id: req.params.id } });
    if (!a) throw (0, import_errors.notFound)("\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    if (a.isSystem) throw (0, import_errors.badRequest)("\u062D\u0633\u0627\u0628 \u0623\u0633\u0627\u0633\u064A\u061B \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0627\u0633\u0645\u0647 \u0644\u0627 \u062D\u0630\u0641\u0647");
    if (await tx.journalLine.count({ where: { accountId: a.id } })) throw (0, import_errors.badRequest)("\u0639\u0644\u064A\u0647 \u0642\u064A\u0648\u062F\u061B \u0623\u0648\u0642\u0641\u0647 \u0628\u062F\u0644\u0627\u064B \u0645\u0646 \u062D\u0630\u0641\u0647 (\u064A\u0628\u0642\u0649 \u062A\u0627\u0631\u064A\u062E\u0647 \u0645\u062D\u0641\u0648\u0638\u0627\u064B)");
    if (await tx.account.count({ where: { parentId: a.id } })) throw (0, import_errors.badRequest)("\u0644\u0647 \u062D\u0633\u0627\u0628\u0627\u062A \u0641\u0631\u0639\u064A\u0629");
    await tx.account.delete({ where: { id: a.id } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "account.delete", entityType: "account", entityId: a.id, summary: `${a.code} ${a.name}`, before: a });
  });
  res.json({ ok: true });
}));
const lineBody = import_zod.z.object({
  accountId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628"),
  debit: money,
  credit: money,
  description: (0, import_http.nullableStr)(300),
  partyType: (0, import_http.nullableStr)(20),
  partyId: (0, import_http.nullableStr)(60),
  partyName: (0, import_http.nullableStr)(150),
  doctorId: import_zod.z.string().uuid().nullable().optional()
});
const entryBody = import_zod.z.object({
  date: day,
  type: import_zod.z.nativeEnum(import_client.JournalType).default("GENERAL"),
  description: import_zod.z.string().trim().min(2, "\u0627\u0644\u0628\u064A\u0627\u0646 \u0645\u0637\u0644\u0648\u0628").max(500),
  reference: (0, import_http.nullableStr)(100),
  lines: import_zod.z.array(lineBody).min(2, "\u0627\u0644\u0642\u064A\u062F \u064A\u062D\u062A\u0627\u062C \u0633\u0637\u0631\u064A\u0646 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644").max(500),
  /** Reason for an edit: optional unless the settings require it. */
  reason: (0, import_http.nullableStr)(300)
});
const MANUAL_TYPES = /* @__PURE__ */ new Set(["GENERAL", "OPENING", "ADJUSTMENT", "CLOSING", "EXPENSE", "REVENUE", "RECEIPT", "PAYMENT", "PAYROLL", "PURCHASE", "CHEQUE", "BANK_RECONCILIATION", "DEPRECIATION", "CORRECTION"]);
accountingRouter.get("/journal", (0, import_auth.requirePerm)("accounting.journal.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_http.pageQuery.extend({
    from: day.optional(),
    to: day.optional(),
    type: import_zod.z.nativeEnum(import_client.JournalType).optional(),
    status: import_zod.z.nativeEnum(import_client.JournalStatus).optional(),
    accountId: import_zod.z.string().uuid().optional(),
    source: import_zod.z.enum(["manual", "auto"]).optional(),
    includeDeleted: import_zod.z.enum(["true", "false"]).optional()
  }), req.query);
  const where = {
    ...q.status ? { status: q.status } : q.includeDeleted === "true" ? {} : { status: { not: "DELETED" } },
    ...(q.from || q.to) && { date: { ...q.from && { gte: (0, import_journal.dayOf)(q.from) }, ...q.to && { lte: (0, import_journal.dayOf)(q.to) } } },
    ...q.type && { type: q.type },
    ...q.accountId && { lines: { some: { accountId: q.accountId } } },
    ...q.source === "manual" && { sourceType: null },
    ...q.source === "auto" && { sourceType: { not: null } },
    ...q.q && { OR: [{ number: { contains: q.q, mode: "insensitive" } }, { description: { contains: q.q, mode: "insensitive" } }, { reference: { contains: q.q, mode: "insensitive" } }] }
  };
  const [items, total, sum] = await Promise.all([
    import_prisma.prisma.journalEntry.findMany({ where, orderBy: [{ date: q.order }, { number: q.order }], ...(0, import_http.paginate)(q), include: { _count: { select: { lines: true } } } }),
    import_prisma.prisma.journalEntry.count({ where }),
    import_prisma.prisma.journalEntry.aggregate({ where, _sum: { totalDebit: true } })
  ]);
  const ids = [...new Set(items.flatMap((e) => [e.createdById, e.updatedById]).filter(Boolean))];
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
  const name = (id) => users.find((u) => u.id === id)?.fullName ?? null;
  res.json({ ...(0, import_http.paged)(items.map((e) => ({ ...e, date: (0, import_journal.dayStr)(e.date), createdBy: name(e.createdById), updatedBy: name(e.updatedById) })), total, q), totalAmount: sum._sum.totalDebit ?? 0 });
}));
accountingRouter.get("/journal/:id", (0, import_auth.requirePerm)("accounting.journal.view"), (0, import_http.ah)(async (req, res) => {
  const e = await import_prisma.prisma.journalEntry.findUnique({
    where: { id: req.params.id },
    include: { lines: { orderBy: { lineNo: "asc" }, include: { account: { select: { id: true, code: true, name: true } } } }, revisions: { orderBy: [{ createdAt: "asc" }] } }
  });
  if (!e) throw (0, import_errors.notFound)("\u0627\u0644\u0642\u064A\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const ids = [...new Set([e.createdById, e.updatedById, e.postedById, e.deletedById, ...e.revisions.map((r) => r.userId)].filter(Boolean))];
  const users = await import_prisma.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
  const name = (id) => users.find((u) => u.id === id)?.fullName ?? null;
  res.json({
    ...e,
    date: (0, import_journal.dayStr)(e.date),
    createdBy: name(e.createdById),
    updatedBy: name(e.updatedById),
    postedBy: name(e.postedById),
    deletedBy: name(e.deletedById),
    revisions: e.revisions.map((r) => ({ ...r, user: name(r.userId) }))
  });
}));
accountingRouter.post("/journal", (0, import_auth.requirePerm)("accounting.journal.create"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(entryBody, req.body);
  if (!MANUAL_TYPES.has(b.type)) throw (0, import_errors.badRequest)("\u0646\u0648\u0639 \u0642\u064A\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  const { requireApproval } = await (0, import_settings.getSetting)("accounting");
  const post = !requireApproval || (0, import_context.can)(req.ctx, "accounting.journal.approve");
  const e = await import_prisma.prisma.$transaction((tx) => (0, import_journal.createEntry)(tx, req.ctx, b, { post }));
  res.status(201).json({ id: e.id, number: e.number, status: e.status });
}));
accountingRouter.put("/journal/:id", (0, import_auth.requireAnyPerm)("accounting.journal.create", "accounting.journal.edit_posted"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(entryBody, req.body);
  const e = await import_prisma.prisma.$transaction(async (tx) => {
    const cur = await tx.journalEntry.findUnique({ where: { id: req.params.id } });
    if (!cur) throw (0, import_errors.notFound)("\u0627\u0644\u0642\u064A\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    if (cur.status === "POSTED" && !(0, import_context.can)(req.ctx, "accounting.journal.edit_posted")) throw (0, import_errors.forbidden)("\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0642\u064A\u0648\u062F \u0627\u0644\u0645\u0631\u062D\u0651\u0644\u0629 \u064A\u062D\u062A\u0627\u062C \u0635\u0644\u0627\u062D\u064A\u0629 \xAB\u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0642\u064A\u0648\u062F \u0628\u0639\u062F \u062A\u0631\u062D\u064A\u0644\u0647\u0627\xBB");
    if (cur.status === "DRAFT" && cur.createdById !== req.ctx.userId && !(0, import_context.can)(req.ctx, "accounting.journal.approve")) throw (0, import_errors.forbidden)("\u0644\u0627 \u064A\u0645\u0643\u0646\u0643 \u062A\u0639\u062F\u064A\u0644 \u0642\u064A\u062F \u0623\u0646\u0634\u0623\u0647 \u063A\u064A\u0631\u0643");
    if ((await (0, import_settings.getSetting)("accounting", tx)).requireReason && !b.reason) throw (0, import_errors.badRequest)("\u0633\u0628\u0628 \u0627\u0644\u062A\u0639\u062F\u064A\u0644 \u0645\u0637\u0644\u0648\u0628");
    return (0, import_journal.updateEntry)(tx, req.ctx, cur.id, b, { reason: b.reason });
  });
  res.json({ id: e.id, number: e.number, status: e.status, version: e.version });
}));
accountingRouter.post("/journal/:id/approve", (0, import_auth.requirePerm)("accounting.journal.approve"), (0, import_http.ah)(async (req, res) => {
  const e = await import_prisma.prisma.$transaction((tx) => (0, import_journal.approveEntry)(tx, req.ctx, req.params.id));
  res.json({ id: e.id, status: e.status });
}));
accountingRouter.delete("/journal/:id", (0, import_auth.requirePerm)("accounting.journal.delete"), (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction((tx) => (0, import_journal.deleteEntry)(tx, req.ctx, req.params.id));
  res.json({ ok: true });
}));
const range = import_zod.z.object({ from: day.optional(), to: day.optional() });
accountingRouter.get("/reports/trial-balance", (0, import_auth.requirePerm)("accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(range, req.query);
  res.json(await (0, import_ledger.trialBalance)((0, import_ledger.parseDay)(q.from, monthStart()), (0, import_ledger.parseDay)(q.to, today())));
}));
accountingRouter.get("/reports/income-statement", (0, import_auth.requirePerm)("accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(range, req.query);
  res.json(await (0, import_ledger.incomeStatement)((0, import_ledger.parseDay)(q.from, monthStart()), (0, import_ledger.parseDay)(q.to, today())));
}));
accountingRouter.get("/reports/balance-sheet", (0, import_auth.requirePerm)("accounting.reports.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(import_zod.z.object({ asOf: day.optional() }), req.query);
  res.json(await (0, import_ledger.balanceSheet)((0, import_ledger.parseDay)(q.asOf, today())));
}));
accountingRouter.get("/reports/statement", (0, import_auth.requireAnyPerm)("accounting.reports.view", "accounting.journal.view"), (0, import_http.ah)(async (req, res) => {
  const q = (0, import_validate.parse)(range.extend({ accountId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628"), partyId: import_zod.z.string().optional() }), req.query);
  res.json(await (0, import_ledger.accountStatement)(q.accountId, (0, import_ledger.parseDay)(q.from, monthStart()), (0, import_ledger.parseDay)(q.to, today()), { partyId: q.partyId }));
}));
accountingRouter.get("/fiscal-years", (0, import_http.ah)(async (_req, res) => {
  const years = await import_prisma.prisma.fiscalYear.findMany({ orderBy: { startDate: "desc" }, include: { periods: { orderBy: { startDate: "asc" } } } });
  const counts = await import_prisma.prisma.$queryRaw`
    SELECT p.id, COUNT(e.id) AS n FROM acc_fiscal_periods p LEFT JOIN acc_journal_entries e ON e.status = 'POSTED' AND e.date BETWEEN p."startDate" AND p."endDate" GROUP BY p.id`;
  res.json(years.map((y) => ({ ...y, startDate: (0, import_journal.dayStr)(y.startDate), endDate: (0, import_journal.dayStr)(y.endDate), periods: y.periods.map((p) => ({ ...p, startDate: (0, import_journal.dayStr)(p.startDate), endDate: (0, import_journal.dayStr)(p.endDate), entries: Number(counts.find((c) => c.id === p.id)?.n ?? 0) })) })));
}));
accountingRouter.post("/fiscal-years", (0, import_auth.requirePerm)("accounting.periods.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ name: import_zod.z.string().trim().min(2).max(60), startDate: day, endDate: day }), req.body);
  const start = (0, import_journal.dayOf)(b.startDate), end = (0, import_journal.dayOf)(b.endDate);
  if (end <= start) throw (0, import_errors.badRequest)("\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0646\u0647\u0627\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0628\u0639\u062F \u0627\u0644\u0628\u062F\u0627\u064A\u0629");
  if ((end.getTime() - start.getTime()) / 864e5 > 400) throw (0, import_errors.badRequest)("\u0627\u0644\u0633\u0646\u0629 \u0627\u0644\u0645\u0627\u0644\u064A\u0629 \u0644\u0627 \u062A\u062A\u062C\u0627\u0648\u0632 13 \u0634\u0647\u0631\u0627\u064B");
  const y = await import_prisma.prisma.$transaction(async (tx) => {
    if (await tx.fiscalYear.findFirst({ where: { startDate: { lte: end }, endDate: { gte: start } } })) throw (0, import_errors.badRequest)("\u062A\u062A\u062F\u0627\u062E\u0644 \u0645\u0639 \u0633\u0646\u0629 \u0645\u0627\u0644\u064A\u0629 \u0645\u0648\u062C\u0648\u062F\u0629");
    const periods = [];
    for (let s = start; s <= end; ) {
      const monthEnd = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 0));
      const e = monthEnd < end ? monthEnd : end;
      periods.push({ name: `${String(s.getUTCMonth() + 1).padStart(2, "0")}/${s.getUTCFullYear()}`, startDate: s, endDate: e });
      s = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate() + 1));
    }
    const created = await tx.fiscalYear.create({ data: { name: b.name, startDate: start, endDate: end, periods: { create: periods } } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "fiscal_year.create", entityType: "fiscal_year", entityId: created.id, summary: `${b.name}: ${b.startDate} \u2192 ${b.endDate}` });
    return created;
  });
  res.status(201).json(y);
}));
accountingRouter.post("/periods/:id/close", (0, import_auth.requirePerm)("accounting.periods.manage"), (0, import_http.ah)(async (req, res) => {
  await import_prisma.prisma.$transaction(async (tx) => {
    const p = await tx.fiscalPeriod.findUnique({ where: { id: req.params.id } });
    if (!p) throw (0, import_errors.notFound)("\u0627\u0644\u0641\u062A\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    if (p.status === "CLOSED") throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u062A\u0631\u0629 \u0645\u063A\u0644\u0642\u0629 \u0645\u0633\u0628\u0642\u0627\u064B");
    const waiting = await tx.journalEntry.count({ where: { status: "DRAFT", date: { gte: p.startDate, lte: p.endDate } } });
    if (waiting) throw (0, import_errors.badRequest)(`\u0641\u064A \u0627\u0644\u0641\u062A\u0631\u0629 ${waiting} \u0642\u064A\u062F \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F\u061B \u0627\u0639\u062A\u0645\u062F\u0647\u0627 \u0623\u0648 \u0627\u062D\u0630\u0641\u0647\u0627 \u0642\u0628\u0644 \u0627\u0644\u0625\u063A\u0644\u0627\u0642`);
    await tx.fiscalPeriod.update({ where: { id: p.id }, data: { status: "CLOSED", closedAt: /* @__PURE__ */ new Date(), closedById: req.ctx.userId } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "fiscal_period.close", entityType: "fiscal_period", entityId: p.id, summary: `\u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0641\u062A\u0631\u0629 ${p.name}` });
  });
  res.json({ ok: true });
}));
accountingRouter.post("/periods/:id/reopen", (0, import_auth.requirePerm)("accounting.periods.reopen"), (0, import_http.ah)(async (req, res) => {
  const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(3, "\u0633\u0628\u0628 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0641\u062A\u062D \u0645\u0637\u0644\u0648\u0628").max(300) }), req.body);
  await import_prisma.prisma.$transaction(async (tx) => {
    const p = await tx.fiscalPeriod.findUnique({ where: { id: req.params.id }, include: { fiscalYear: true } });
    if (!p) throw (0, import_errors.notFound)("\u0627\u0644\u0641\u062A\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    if (p.status === "OPEN") throw (0, import_errors.badRequest)("\u0627\u0644\u0641\u062A\u0631\u0629 \u0645\u0641\u062A\u0648\u062D\u0629");
    if (p.fiscalYear.status === "CLOSED") throw (0, import_errors.badRequest)("\u0627\u0644\u0633\u0646\u0629 \u0627\u0644\u0645\u0627\u0644\u064A\u0629 \u0645\u0642\u0641\u0644\u0629");
    await tx.fiscalPeriod.update({ where: { id: p.id }, data: { status: "OPEN", reopenedAt: /* @__PURE__ */ new Date(), reopenedById: req.ctx.userId, reopenReason: reason } });
    await (0, import_audit.audit)(tx, req.ctx, { action: "fiscal_period.reopen", entityType: "fiscal_period", entityId: p.id, summary: `\u0625\u0639\u0627\u062F\u0629 \u0641\u062A\u062D \u0627\u0644\u0641\u062A\u0631\u0629 ${p.name}: ${reason}` });
  });
  res.json({ ok: true });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  accountingRouter
});
