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
var assets_exports = {};
__export(assets_exports, {
  assetsRouter: () => assetsRouter,
  monthlyDepreciation: () => monthlyDepreciation
});
module.exports = __toCommonJS(assets_exports);
var import_express = require("express");
var import_zod = require("zod");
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
var import_common = require("./common");
const assetsRouter = (0, import_express.Router)();
const day = import_zod.z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
function monthlyDepreciation(a, done) {
  const base = (0, import_money.D)(a.cost).sub(a.salvage);
  const left = base.sub(done);
  if (left.lte(0)) return (0, import_money.D)(0);
  const v = a.method === "DECLINING" ? (0, import_money.D)(a.cost).sub(done).mul((0, import_money.D)(a.rate ?? 0).div(100)).div(12) : base.div(a.usefulLifeMonths);
  return (0, import_money.r3)(v.gt(left) ? left : v);
}
async function view(id) {
  const a = await import_prisma.prisma.fixedAsset.findUnique({ where: { id }, include: { depreciations: { orderBy: { month: "asc" } } } });
  if (!a) throw (0, import_errors.notFound)("\u0627\u0644\u0623\u0635\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const acc = a.depreciations.reduce((t, d) => t.add(d.amount), (0, import_money.D)(0));
  return { ...a, purchaseDate: (0, import_dates.dateOnlyStr)(a.purchaseDate), disposedAt: a.disposedAt && (0, import_dates.dateOnlyStr)(a.disposedAt), accumulated: acc.toNumber(), bookValue: (0, import_money.D)(a.cost).sub(acc).toNumber() };
}
assetsRouter.get("/assets", (0, import_auth.requireAnyPerm)("accounting.assets.manage", "accounting.reports.view"), (0, import_http.ah)(async (_req, res) => {
  const rows = await import_prisma.prisma.fixedAsset.findMany({ orderBy: { code: "asc" }, include: { depreciations: { select: { amount: true } } } });
  const accounts = await import_prisma.prisma.account.findMany({ where: { id: { in: rows.map((r) => r.accountId) } }, select: { id: true, name: true } });
  res.json(rows.map((a) => {
    const acc = a.depreciations.reduce((t, d) => t.add(d.amount), (0, import_money.D)(0));
    return { ...a, depreciations: void 0, purchaseDate: (0, import_dates.dateOnlyStr)(a.purchaseDate), disposedAt: a.disposedAt && (0, import_dates.dateOnlyStr)(a.disposedAt), category: accounts.find((x) => x.id === a.accountId)?.name, accumulated: acc.toNumber(), bookValue: (0, import_money.D)(a.cost).sub(acc).toNumber() };
  }));
}));
assetsRouter.get("/assets/:id", (0, import_auth.requireAnyPerm)("accounting.assets.manage", "accounting.reports.view"), (0, import_http.ah)(async (req, res) => res.json(await view(req.params.id))));
const assetBody = import_zod.z.object({
  name: import_zod.z.string().trim().min(2).max(150),
  accountId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0641\u0626\u0629 \u0627\u0644\u0623\u0635\u0644 (\u062D\u0633\u0627\u0628\u0647)"),
  purchaseDate: day,
  cost: import_zod.z.coerce.number().positive(),
  salvage: import_zod.z.coerce.number().min(0).default(0),
  usefulLifeMonths: import_zod.z.coerce.number().int().min(1).max(600),
  method: import_zod.z.enum(["STRAIGHT_LINE", "DECLINING"]).default("STRAIGHT_LINE"),
  rate: import_zod.z.coerce.number().min(0).max(100).nullable().optional(),
  supplierId: import_zod.z.string().uuid().nullable().optional(),
  fundingAccountId: import_zod.z.string().uuid("\u0627\u062E\u062A\u0631 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0645\u0648\u0644 (\u0635\u0646\u062F\u0648\u0642\u060C \u0628\u0646\u0643 \u0623\u0648 \u0627\u0644\u0645\u0648\u0631\u062F\u0648\u0646)"),
  location: (0, import_http.nullableStr)(150),
  notes: (0, import_http.nullableStr)(500)
});
assetsRouter.post("/assets", (0, import_auth.requirePerm)("accounting.assets.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(assetBody, req.body);
  if (b.salvage >= b.cost) throw (0, import_errors.badRequest)("\u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u062A\u0628\u0642\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0642\u0644 \u0645\u0646 \u0627\u0644\u062A\u0643\u0644\u0641\u0629");
  if (b.method === "DECLINING" && !b.rate) throw (0, import_errors.badRequest)("\u062D\u062F\u0651\u062F \u0646\u0633\u0628\u0629 \u0627\u0644\u0625\u0647\u0644\u0627\u0643 \u0644\u0644\u0642\u0633\u0637 \u0627\u0644\u0645\u062A\u0646\u0627\u0642\u0635");
  const a = await import_prisma.prisma.$transaction(async (tx) => {
    const acc = await tx.account.findUnique({ where: { id: b.accountId }, include: { parent: true } });
    if (!acc || acc.isGroup || acc.type !== "ASSET") throw (0, import_errors.badRequest)("\u0641\u0626\u0629 \u0627\u0644\u0623\u0635\u0644 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u062D\u0633\u0627\u0628 \u0623\u0635\u0648\u0644 \u0641\u0631\u0639\u064A\u0627\u064B");
    const created = await tx.fixedAsset.create({ data: { ...b, code: await (0, import_common.docNumber)(tx, "FA", 4), purchaseDate: (0, import_journal.dayOf)(b.purchaseDate), cost: (0, import_money.r3)(b.cost), salvage: (0, import_money.r3)(b.salvage), createdById: req.ctx.userId } });
    await (0, import_link.postDoc)(tx, "asset", created.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "asset.create", entityType: "fixed_asset", entityId: created.id, summary: `${created.code} ${created.name}: ${b.cost}` });
    return created;
  });
  res.status(201).json(await view(a.id));
}));
assetsRouter.put("/assets/:id", (0, import_auth.requirePerm)("accounting.assets.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ name: import_zod.z.string().trim().min(2).max(150), location: (0, import_http.nullableStr)(150), notes: (0, import_http.nullableStr)(500), usefulLifeMonths: import_zod.z.coerce.number().int().min(1).max(600), salvage: import_zod.z.coerce.number().min(0), rate: import_zod.z.coerce.number().min(0).max(100).nullable() }).partial(), req.body);
  const before = await import_prisma.prisma.fixedAsset.findUnique({ where: { id: req.params.id } });
  if (!before) throw (0, import_errors.notFound)();
  if (b.salvage !== void 0 && b.salvage >= (0, import_money.D)(before.cost).toNumber()) throw (0, import_errors.badRequest)("\u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u062A\u0628\u0642\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0642\u0644 \u0645\u0646 \u0627\u0644\u062A\u0643\u0644\u0641\u0629");
  const a = await import_prisma.prisma.fixedAsset.update({ where: { id: before.id }, data: b });
  await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "asset.update", entityType: "fixed_asset", entityId: a.id, summary: `${a.code} ${a.name}`, before, after: a });
  res.json(await view(a.id));
}));
assetsRouter.post("/assets/depreciation", (0, import_auth.requirePerm)("accounting.assets.manage"), (0, import_http.ah)(async (req, res) => {
  const { month } = (0, import_validate.parse)(import_zod.z.object({ month: import_zod.z.string().regex(/^\d{4}-\d{2}$/) }), req.body);
  const [y, m] = month.split("-").map(Number);
  const end = new Date(Date.UTC(y, m, 0));
  const r = await import_prisma.prisma.$transaction(async (tx) => {
    await (0, import_journal.ensureOpenPeriod)(tx, end);
    const assets = await tx.fixedAsset.findMany({ where: { purchaseDate: { lte: end }, OR: [{ status: "ACTIVE" }, { disposedAt: { gt: end } }] }, include: { depreciations: true } });
    await tx.assetDepreciation.deleteMany({ where: { month } });
    let n = 0, total = (0, import_money.D)(0);
    for (const a of assets) {
      const done = a.depreciations.filter((d) => d.month < month).reduce((t, d) => t.add(d.amount), (0, import_money.D)(0)).toNumber();
      const v = monthlyDepreciation(a, done);
      if (v.gt(0)) {
        await tx.assetDepreciation.create({ data: { assetId: a.id, month, amount: v } });
        n++;
        total = total.add(v);
      }
    }
    await (0, import_link.postDoc)(tx, "depreciation", month);
    await (0, import_audit.audit)(tx, req.ctx, { action: "asset.depreciation", entityType: "fixed_asset", entityId: month, summary: `\u0625\u0647\u0644\u0627\u0643 ${month}: ${n} \u0623\u0635\u0644 \u0628\u0642\u064A\u0645\u0629 ${total.toFixed(3)}` });
    return { month, assets: n, total: total.toNumber() };
  });
  res.json(r);
}));
assetsRouter.post("/assets/:id/dispose", (0, import_auth.requirePerm)("accounting.assets.manage"), (0, import_http.ah)(async (req, res) => {
  const b = (0, import_validate.parse)(import_zod.z.object({ date: day, sold: import_zod.z.boolean(), proceeds: import_zod.z.coerce.number().min(0).default(0), proceedsAccountId: import_zod.z.string().uuid().nullable().optional(), notes: (0, import_http.nullableStr)(300) }), req.body);
  if (b.sold && (!b.proceeds || !b.proceedsAccountId)) throw (0, import_errors.badRequest)("\u0623\u062F\u062E\u0644 \u0645\u0628\u0644\u063A \u0627\u0644\u0628\u064A\u0639 \u0648\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0630\u064A \u0642\u064F\u0628\u0636 \u0641\u064A\u0647");
  await import_prisma.prisma.$transaction(async (tx) => {
    const a = await tx.fixedAsset.findUnique({ where: { id: req.params.id } });
    if (!a || a.status !== "ACTIVE") throw (0, import_errors.badRequest)("\u0627\u0644\u0623\u0635\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0623\u0648 \u0645\u0633\u062A\u0628\u0639\u062F");
    const month = b.date.slice(0, 7);
    if (await tx.assetDepreciation.findFirst({ where: { assetId: a.id, month: { gt: month } } })) throw (0, import_errors.badRequest)("\u0644\u0644\u0623\u0635\u0644 \u0625\u0647\u0644\u0627\u0643 \u0645\u0633\u062C\u0644 \u0628\u0639\u062F \u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0627\u0633\u062A\u0628\u0639\u0627\u062F");
    await tx.fixedAsset.update({ where: { id: a.id }, data: { status: b.sold ? "SOLD" : "DISPOSED", disposedAt: (0, import_journal.dayOf)(b.date), proceeds: b.sold ? (0, import_money.r3)(b.proceeds) : 0, proceedsAccountId: b.sold ? b.proceedsAccountId : null, notes: b.notes ?? a.notes } });
    await (0, import_link.postDoc)(tx, "asset-disposal", a.id);
    await (0, import_audit.audit)(tx, req.ctx, { action: "asset.dispose", entityType: "fixed_asset", entityId: a.id, summary: `${a.code}: ${b.sold ? `\u0628\u064A\u0639 \u0628\u0640 ${b.proceeds}` : "\u0627\u0633\u062A\u0628\u0639\u0627\u062F"}` });
  });
  res.json(await view(req.params.id));
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  assetsRouter,
  monthlyDepreciation
});
