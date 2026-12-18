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
var ledger_exports = {};
__export(ledger_exports, {
  accountBalances: () => accountBalances,
  accountStatement: () => accountStatement,
  balanceSheet: () => balanceSheet,
  incomeStatement: () => incomeStatement,
  parseDay: () => parseDay,
  trialBalance: () => trialBalance,
  yearStartOf: () => yearStartOf
});
module.exports = __toCommonJS(ledger_exports);
var import_client = require("@prisma/client");
var import_prisma = require("../../lib/prisma");
var import_errors = require("../../lib/errors");
var import_money = require("../../lib/money");
var import_journal = require("./journal");
const PL = /* @__PURE__ */ new Set(["REVENUE", "EXPENSE"]);
const sign = (a) => a.nature === "DEBIT" ? 1 : -1;
async function yearStartOf(day) {
  const y = await import_prisma.prisma.fiscalYear.findFirst({ where: { startDate: { lte: day }, endDate: { gte: day } } });
  return y?.startDate ?? day;
}
async function accountBalances(from, to) {
  const ys = await yearStartOf(from);
  const [accounts, sums] = await Promise.all([
    import_prisma.prisma.account.findMany({ orderBy: { code: "asc" } }),
    import_prisma.prisma.$queryRaw`
      SELECT l."accountId",
        SUM(CASE WHEN e.date < ${from} THEN l.debit - l.credit ELSE 0 END) AS before_all,
        SUM(CASE WHEN e.date < ${from} AND e.date >= ${ys} THEN l.debit - l.credit ELSE 0 END) AS before_year,
        SUM(CASE WHEN e.date >= ${from} THEN l.debit ELSE 0 END) AS debit,
        SUM(CASE WHEN e.date >= ${from} THEN l.credit ELSE 0 END) AS credit
      FROM acc_journal_lines l JOIN acc_journal_entries e ON e.id = l."entryId"
      WHERE e.status = 'POSTED' AND e.date <= ${to}
      GROUP BY l."accountId"`
  ]);
  const raw = /* @__PURE__ */ new Map();
  for (const a of accounts) {
    const s = sums.find((x) => x.accountId === a.id);
    raw.set(a.id, { net0: (0, import_money.D)(PL.has(a.type) ? s?.before_year : s?.before_all), dr: (0, import_money.D)(s?.debit), cr: (0, import_money.D)(s?.credit) });
  }
  const carried = accounts.filter((a) => PL.has(a.type)).reduce((t, a) => {
    const s = sums.find((x) => x.accountId === a.id);
    return t.add((0, import_money.D)(s?.before_all).sub((0, import_money.D)(s?.before_year)));
  }, (0, import_money.D)(0));
  const re = accounts.find((a) => a.systemKey === "RETAINED_EARNINGS");
  if (re && !carried.eq(0)) raw.get(re.id).net0 = raw.get(re.id).net0.add(carried);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const agg = new Map(accounts.map((a) => [a.id, { net0: (0, import_money.D)(0), dr: (0, import_money.D)(0), cr: (0, import_money.D)(0) }]));
  for (const a of accounts) {
    const r = raw.get(a.id);
    if (r.net0.eq(0) && r.dr.eq(0) && r.cr.eq(0)) continue;
    for (let cur = a; cur; cur = cur.parentId ? byId.get(cur.parentId) : void 0) {
      const t = agg.get(cur.id);
      t.net0 = t.net0.add(r.net0);
      t.dr = t.dr.add(r.dr);
      t.cr = t.cr.add(r.cr);
    }
  }
  const level = (a) => a.parentId && byId.get(a.parentId) ? level(byId.get(a.parentId)) + 1 : 0;
  return accounts.map((a) => {
    const t = agg.get(a.id);
    const s = sign(a);
    const opening = t.net0.mul(s), closing = t.net0.add(t.dr).sub(t.cr).mul(s);
    return {
      id: a.id,
      code: a.code,
      name: a.name,
      type: a.type,
      nature: a.nature,
      parentId: a.parentId,
      isGroup: a.isGroup,
      isActive: a.isActive,
      systemKey: a.systemKey,
      level: level(a),
      opening: opening.toNumber(),
      debit: t.dr.toNumber(),
      credit: t.cr.toNumber(),
      closing: closing.toNumber()
    };
  });
}
async function trialBalance(from, to) {
  const rows = (await accountBalances(from, to)).filter((r) => !r.isGroup && (r.opening || r.debit || r.credit || r.closing));
  const sideOf = (v, nature) => nature === "DEBIT" ? v : -v;
  const out = rows.map((r) => {
    const o = sideOf(r.opening, r.nature), c = sideOf(r.closing, r.nature);
    return { ...r, openingDebit: Math.max(o, 0), openingCredit: Math.max(-o, 0), closingDebit: Math.max(c, 0), closingCredit: Math.max(-c, 0) };
  });
  const sum = (k) => Number(out.reduce((t, r) => t.add(r[k]), (0, import_money.D)(0)).toFixed(3));
  const totals = { openingDebit: sum("openingDebit"), openingCredit: sum("openingCredit"), debit: sum("debit"), credit: sum("credit"), closingDebit: sum("closingDebit"), closingCredit: sum("closingCredit") };
  return { rows: out, totals, balanced: totals.debit === totals.credit && totals.closingDebit === totals.closingCredit };
}
async function incomeStatement(from, to) {
  const rows = await accountBalances(from, to);
  const pick = (type) => rows.filter((r) => r.type === type).map((r) => ({ ...r, amount: Number((0, import_money.D)(r.credit).sub(r.debit).mul(type === "REVENUE" ? 1 : -1).toFixed(3)) }));
  const revenue = pick("REVENUE"), expense = pick("EXPENSE");
  const top = (list) => list.filter((r) => r.level === 0).reduce((t, r) => t.add(r.amount), (0, import_money.D)(0));
  const totalRevenue = top(revenue).toNumber(), totalExpense = top(expense).toNumber();
  return { revenue, expense, totalRevenue, totalExpense, netProfit: Number((0, import_money.D)(totalRevenue).sub(totalExpense).toFixed(3)) };
}
async function balanceSheet(asOf) {
  const ys = await yearStartOf(asOf);
  const rows = await accountBalances(new Date(Date.UTC(1900, 0, 1)), asOf);
  const pl = await incomeStatement(ys, asOf);
  const earlierPl = await import_prisma.prisma.$queryRaw`
    SELECT SUM(l.credit - l.debit) AS v FROM acc_journal_lines l JOIN acc_journal_entries e ON e.id = l."entryId" JOIN acc_accounts a ON a.id = l."accountId"
    WHERE e.status = 'POSTED' AND e.date < ${ys} AND a.type IN ('REVENUE', 'EXPENSE')`;
  const take = (type) => rows.filter((r) => r.type === type && (r.closing || r.isGroup)).map((r) => ({ ...r, amount: r.closing }));
  const assets = take("ASSET"), liabilities = take("LIABILITY"), equity = take("EQUITY");
  const top = (list) => list.filter((r) => r.level === 0).reduce((t, r) => t.add(r.amount), (0, import_money.D)(0));
  const priorUnclosed = (0, import_money.D)(earlierPl[0]?.v).toNumber();
  const totalAssets = top(assets).toNumber(), totalLiabilities = top(liabilities).toNumber();
  const totalEquity = top(equity).add(pl.netProfit).add(priorUnclosed).toNumber();
  return {
    asOf: (0, import_journal.dayStr)(asOf),
    assets,
    liabilities,
    equity,
    currentProfit: pl.netProfit,
    priorUnclosedProfit: priorUnclosed,
    totalAssets,
    totalLiabilities,
    totalEquity,
    balanced: (0, import_money.D)(totalAssets).eq((0, import_money.D)(totalLiabilities).add(totalEquity))
  };
}
async function accountStatement(accountId, from, to, opts = {}) {
  const acc = await import_prisma.prisma.account.findUnique({ where: { id: accountId } });
  if (!acc) throw (0, import_errors.notFound)("\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (to < from) throw (0, import_errors.badRequest)("\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0646\u0647\u0627\u064A\u0629 \u0642\u0628\u0644 \u0627\u0644\u0628\u062F\u0627\u064A\u0629");
  const all = await import_prisma.prisma.account.findMany({ select: { id: true, parentId: true } });
  const ids = /* @__PURE__ */ new Set([acc.id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const a of all) if (a.parentId && ids.has(a.parentId) && !ids.has(a.id)) {
      ids.add(a.id);
      grew = true;
    }
  }
  const start = PL.has(acc.type) ? await yearStartOf(from) : new Date(Date.UTC(1900, 0, 1));
  const party = opts.partyId ? import_client.Prisma.sql`AND l."partyId" = ${opts.partyId}` : import_client.Prisma.empty;
  const [op] = await import_prisma.prisma.$queryRaw`
    SELECT SUM(l.debit - l.credit) AS v FROM acc_journal_lines l JOIN acc_journal_entries e ON e.id = l."entryId"
    WHERE e.status = 'POSTED' AND l."accountId" IN (${import_client.Prisma.join([...ids])}) AND e.date < ${from} AND e.date >= ${start} ${party}`;
  const lines = await import_prisma.prisma.journalLine.findMany({
    where: { accountId: { in: [...ids] }, ...opts.partyId && { partyId: opts.partyId }, entry: { status: "POSTED", date: { gte: from, lte: to } } },
    include: { entry: { select: { id: true, number: true, date: true, type: true, description: true, reference: true, sourceType: true, sourceId: true } }, account: { select: { code: true, name: true } } },
    orderBy: [{ entry: { date: "asc" } }, { entry: { number: "asc" } }, { lineNo: "asc" }]
  });
  const s = sign(acc);
  let run = (0, import_money.D)(op?.v).mul(s);
  const opening = run.toNumber();
  const rows = lines.map((l) => {
    run = run.add((0, import_money.D)(l.debit).sub(l.credit).mul(s));
    const line = (l.description ?? "").trim(), main = l.entry.description;
    const full = line && line.includes(main);
    return {
      id: l.id,
      entryId: l.entry.id,
      number: l.entry.number,
      date: (0, import_journal.dayStr)(l.entry.date),
      type: l.entry.type,
      description: full ? line : main,
      note: !full && line && line !== main ? line : null,
      reference: l.entry.reference,
      sourceType: l.entry.sourceType,
      sourceId: l.entry.sourceId,
      account: `${l.account.code} ${l.account.name}`,
      party: l.partyName,
      debit: (0, import_money.D)(l.debit).toNumber(),
      credit: (0, import_money.D)(l.credit).toNumber(),
      balance: run.toNumber()
    };
  });
  const debit = lines.reduce((t, l) => t.add(l.debit), (0, import_money.D)(0)).toNumber(), credit = lines.reduce((t, l) => t.add(l.credit), (0, import_money.D)(0)).toNumber();
  return { account: { id: acc.id, code: acc.code, name: acc.name, type: acc.type, nature: acc.nature, isGroup: acc.isGroup }, from: (0, import_journal.dayStr)(from), to: (0, import_journal.dayStr)(to), opening, debit, credit, closing: run.toNumber(), rows };
}
const parseDay = (s, fallback) => s ? (0, import_journal.dayOf)(s) : fallback;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  accountBalances,
  accountStatement,
  balanceSheet,
  incomeStatement,
  parseDay,
  trialBalance,
  yearStartOf
});
