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
  expensesRouter: () => expensesRouter
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_dates = require("../../lib/dates");
var import_link = require("../accounting/link");
const expensesRouter = (0, import_express.Router)();
const body = import_zod.z.object({
  categoryId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062A\u0635\u0646\u064A\u0641"),
  amount: import_zod.z.coerce.number().positive("\u0627\u0644\u0645\u0628\u0644\u063A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631").max(1e7),
  expenseDate: import_http.requiredDate,
  paymentMethodId: import_zod.z.string().uuid().nullable().optional(),
  // Paying a supplier is recorded from the supplier page (it then counts here automatically), not as an expense line.
  description: import_zod.z.string().trim().min(2, "\u0627\u0644\u0648\u0635\u0641 \u0645\u0637\u0644\u0648\u0628").max(500),
  reference: (0, import_http.nullableStr)(100)
});
expensesRouter.get(
  "/",
  (0, import_auth.requirePerm)("expenses.view"),
  (0, import_http.ah)(async (req, res) => {
    const q = (0, import_validate.parse)(import_http.pageQuery.extend({ from: import_zod.z.string().optional(), to: import_zod.z.string().optional(), categoryId: import_zod.z.string().uuid().optional(), includeVoided: import_zod.z.enum(["true", "false"]).optional() }), req.query);
    const where = {
      ...q.includeVoided !== "true" && { voidedAt: null },
      ...q.categoryId && { categoryId: q.categoryId },
      ...(q.from || q.to) && { expenseDate: { ...q.from && { gte: (0, import_dates.dateOnly)(q.from) }, ...q.to && { lte: (0, import_dates.dateOnly)(q.to) } } },
      ...q.q && { OR: [{ description: { contains: q.q, mode: "insensitive" } }, { reference: { contains: q.q } }] }
    };
    const [items, total, sum] = await Promise.all([
      import_prisma.prisma.expense.findMany({
        where,
        ...(0, import_http.paginate)(q),
        orderBy: [(0, import_http.sortBy)(q.sort, ["expenseDate", "amount", "createdAt"], "expenseDate", q.order), { createdAt: "desc" }],
        include: { category: { select: { name: true } }, paymentMethod: { select: { name: true } }, supplier: { select: { id: true, name: true } }, _count: { select: { attachments: { where: { deletedAt: null } } } } }
      }),
      import_prisma.prisma.expense.count({ where }),
      import_prisma.prisma.expense.aggregate({ where: { ...where, voidedAt: null }, _sum: { amount: true } })
    ]);
    const userIds = [...new Set(items.map((i) => i.createdById).filter(Boolean))];
    const users = await import_prisma.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
    const names = Object.fromEntries(users.map((u) => [u.id, u.fullName]));
    res.json({ ...(0, import_http.paged)(items.map((i) => ({ ...i, createdByName: i.createdById ? names[i.createdById] : null })), total, q), sum: sum._sum.amount ?? 0 });
  })
);
expensesRouter.post(
  "/",
  (0, import_auth.requirePerm)("expenses.manage"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(body, req.body);
    const e = await import_prisma.prisma.$transaction(async (tx) => {
      const row = await tx.expense.create({ data: { ...data, expenseDate: (0, import_dates.dateOnly)(data.expenseDate), branchId: req.ctx.branchId, createdById: req.ctx.userId } });
      await (0, import_link.enqueue)(tx, "expense", row.id);
      await (0, import_audit.audit)(tx, req.ctx, { action: "expense.create", entityType: "expense", entityId: row.id, summary: `${data.description}: ${data.amount}`, after: row });
      return row;
    });
    res.status(201).json(e);
  })
);
expensesRouter.put(
  "/:id",
  (0, import_auth.requirePerm)("expenses.manage"),
  (0, import_http.ah)(async (req, res) => {
    const data = (0, import_validate.parse)(body.partial(), req.body);
    const e = await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.expense.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      if (before.voidedAt) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0635\u0631\u0648\u0641 \u0645\u0644\u063A\u0649");
      const row = await tx.expense.update({ where: { id: before.id }, data: { ...data, ...data.expenseDate && { expenseDate: (0, import_dates.dateOnly)(data.expenseDate) } } });
      await (0, import_link.enqueue)(tx, "expense", row.id);
      await (0, import_audit.audit)(tx, req.ctx, { action: "expense.update", entityType: "expense", entityId: row.id, before, after: row });
      return row;
    });
    res.json(e);
  })
);
expensesRouter.post(
  "/:id/void",
  (0, import_auth.requirePerm)("expenses.manage"),
  (0, import_http.ah)(async (req, res) => {
    const { reason } = (0, import_validate.parse)(import_zod.z.object({ reason: import_zod.z.string().trim().min(3, "\u064A\u0631\u062C\u0649 \u0630\u0643\u0631 \u0627\u0644\u0633\u0628\u0628").max(300) }), req.body);
    await import_prisma.prisma.$transaction(async (tx) => {
      const before = await tx.expense.findUnique({ where: { id: req.params.id } });
      if (!before) throw (0, import_errors.notFound)();
      if (before.voidedAt) throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0635\u0631\u0648\u0641 \u0645\u0644\u063A\u0649 \u0645\u0633\u0628\u0642\u0627\u064B");
      await tx.expense.update({ where: { id: before.id }, data: { voidedAt: /* @__PURE__ */ new Date(), voidedById: req.ctx.userId, voidReason: reason } });
      await (0, import_link.enqueue)(tx, "expense", before.id);
      await (0, import_audit.audit)(tx, req.ctx, { action: "expense.void", entityType: "expense", entityId: before.id, summary: `\u0625\u0644\u063A\u0627\u0621 \u0645\u0635\u0631\u0648\u0641 ${before.description}: ${reason}` });
    });
    res.json({ ok: true });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  expensesRouter
});
