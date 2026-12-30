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
var docs_exports = {};
__export(docs_exports, {
  planDoc: () => planDoc
});
module.exports = __toCommonJS(docs_exports);
var import_money = require("../../lib/money");
var import_dates = require("../../lib/dates");
var import_link = require("./link");
const empNames = async (db, ids) => new Map((ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }) : []).map((u) => [u.id, u.fullName]));
const empParty = (userId, names) => ({ partyType: "EMPLOYEE", partyId: userId, partyName: names.get(userId) ?? null });
async function planDoc(db, kind, id, m) {
  const tAcc = async (treasuryId) => {
    if (!treasuryId) throw new Error("\u0627\u062E\u062A\u0631 \u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0623\u0648 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A");
    const t = await db.treasury.findUnique({ where: { id: treasuryId } });
    if (!t) throw new Error("\u0627\u0644\u0635\u0646\u062F\u0648\u0642 \u0623\u0648 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0628\u0646\u0643\u064A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
    return t.accountId;
  };
  switch (kind) {
    case "voucher": {
      const v = await db.voucher.findUnique({ where: { id } });
      if (!v || v.status === "CANCELLED") return { do: "undo", why: "\u0633\u0646\u062F \u0645\u0644\u063A\u0649" };
      const party = { partyType: v.partyType, partyId: v.partyId, partyName: v.partyName };
      const money = v.method === "VISA" ? m.role("VISA_CLEARING") : v.method === "CHEQUE" ? m.role(v.kind === "RECEIPT" ? "CHEQUES_ON_HAND" : "CHEQUES_ISSUED") : await tAcc(v.treasuryId);
      const lines = v.kind === "RECEIPT" ? [(0, import_link.L)(money, v.amount, 0, { description: v.purpose }), (0, import_link.L)(v.counterAccountId, 0, v.amount, { ...party, description: v.purpose })] : [(0, import_link.L)(v.counterAccountId, v.amount, 0, { ...party, description: v.purpose }), (0, import_link.L)(money, 0, v.amount, { description: v.purpose })];
      return { do: "post", date: (0, import_dates.dateOnlyStr)(v.date), type: v.kind === "RECEIPT" ? "RECEIPT" : "PAYMENT", description: `${v.kind === "RECEIPT" ? "\u0633\u0646\u062F \u0642\u0628\u0636" : "\u0633\u0646\u062F \u0635\u0631\u0641"} ${v.number} \u2014 ${v.partyName}: ${v.purpose}`, reference: v.number, lines };
    }
    case "transfer": {
      const t = await db.treasuryTransfer.findUnique({ where: { id } });
      if (!t || t.status === "CANCELLED") return { do: "undo", why: "\u062A\u062D\u0648\u064A\u0644 \u0645\u0644\u063A\u0649" };
      const [from, to] = await Promise.all([tAcc(t.fromId), tAcc(t.toId)]);
      return {
        do: "post",
        date: (0, import_dates.dateOnlyStr)(t.date),
        type: "GENERAL",
        description: `\u062A\u062D\u0648\u064A\u0644 ${t.number}${t.notes ? ` \u2014 ${t.notes}` : ""}`,
        reference: t.reference ?? t.number,
        lines: (0, import_link.nonZero)([(0, import_link.L)(to, t.amount, 0), (0, import_link.L)(m.role("BANK_CHARGES"), t.fee, 0, { description: "\u0639\u0645\u0648\u0644\u0629 \u0627\u0644\u062A\u062D\u0648\u064A\u0644" }), (0, import_link.L)(from, 0, (0, import_money.D)(t.amount).add(t.fee))])
      };
    }
    case "cash-count": {
      const c = await db.cashCount.findUnique({ where: { id } });
      if (!c || c.status !== "APPROVED" || (0, import_money.D)(c.difference).eq(0)) return { do: "skip", note: "\u0644\u0627 \u0641\u0631\u0642 \u0645\u0639\u062A\u0645\u062F" };
      const cash = await tAcc(c.treasuryId);
      const diff = (0, import_money.D)(c.difference);
      const lines = diff.gt(0) ? [(0, import_link.L)(cash, diff, 0), (0, import_link.L)(m.role("COUNT_DIFFERENCES"), 0, diff, { description: "\u0632\u064A\u0627\u062F\u0629 \u0635\u0646\u062F\u0648\u0642" })] : [(0, import_link.L)(m.role("COUNT_DIFFERENCES"), diff.abs(), 0, { description: "\u0639\u062C\u0632 \u0635\u0646\u062F\u0648\u0642" }), (0, import_link.L)(cash, 0, diff.abs())];
      return { do: "post", date: (0, import_dates.dateOnlyStr)(c.date), type: "ADJUSTMENT", description: `\u062A\u0633\u0648\u064A\u0629 \u062C\u0631\u062F \u0627\u0644\u0635\u0646\u062F\u0648\u0642 ${c.number}: ${c.reason ?? ""}`, reference: c.number, lines };
    }
    case "visa-settlement": {
      const s = await db.visaSettlement.findUnique({ where: { id } });
      if (!s || s.status === "CANCELLED") return { do: "undo", why: "\u062A\u0633\u0648\u064A\u0629 \u0645\u0644\u063A\u0627\u0629" };
      return {
        do: "post",
        date: (0, import_dates.dateOnlyStr)(s.date),
        type: "BANK_RECONCILIATION",
        description: `\u062A\u0633\u0648\u064A\u0629 \u0641\u064A\u0632\u0627 ${s.number}: \u0625\u062C\u0645\u0627\u0644\u064A ${(0, import_money.D)(s.gross).toFixed(3)} \u2212 \u0639\u0645\u0648\u0644\u0629 ${(0, import_money.D)(s.fee).toFixed(3)}`,
        reference: s.reference ?? s.number,
        lines: (0, import_link.nonZero)([(0, import_link.L)(await tAcc(s.treasuryId), s.net, 0), (0, import_link.L)(m.role("VISA_FEES"), s.fee, 0, { description: "\u0639\u0645\u0648\u0644\u0629 \u0627\u0644\u0641\u064A\u0632\u0627" }), (0, import_link.L)(m.role("VISA_CLEARING"), 0, s.gross)])
      };
    }
    case "cheque-event": {
      const ev = await db.chequeEvent.findUnique({ where: { id }, include: { cheque: true } });
      if (!ev) return { do: "undo", why: "\u062D\u0631\u0643\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" };
      const c = ev.cheque;
      const from = ev.fromStatus, to = ev.toStatus;
      const party = { partyName: c.counterparty };
      const amt = c.amount;
      const date = (0, import_dates.dateOnlyStr)(ev.date);
      const desc = (s) => `\u0634\u064A\u0643 ${c.direction === "IN" ? "\u0648\u0627\u0631\u062F" : "\u0635\u0627\u062F\u0631"} ${c.number} (${c.bankName}) \u2014 ${s}`;
      let lines = [];
      let title = "";
      if (c.direction === "IN") {
        const onHand = c.holdAccountId ?? m.role("CHEQUES_ON_HAND");
        const where = from === "UNDER_COLLECTION" || from === "DEPOSITED" ? m.role("CHEQUES_UNDER_COLLECTION") : from === "COLLECTED" ? await tAcc(c.treasuryId) : onHand;
        if (to === "UNDER_COLLECTION" || to === "DEPOSITED") {
          if (from === "UNDER_COLLECTION" || from === "DEPOSITED") return { do: "skip", note: "\u0644\u0627 \u0623\u062B\u0631" };
          title = "\u0625\u064A\u062F\u0627\u0639 \u0644\u0644\u062A\u062D\u0635\u064A\u0644";
          lines = [(0, import_link.L)(m.role("CHEQUES_UNDER_COLLECTION"), amt, 0), (0, import_link.L)(onHand, 0, amt)];
        } else if (to === "COLLECTED") {
          title = "\u062A\u062D\u0635\u064A\u0644";
          lines = [(0, import_link.L)(await tAcc(ev.treasuryId ?? c.treasuryId), amt, 0), (0, import_link.L)(where, 0, amt)];
        } else if (to === "BOUNCED") {
          title = "\u0627\u0631\u062A\u062C\u0627\u0639";
          lines = [(0, import_link.L)(m.role("AR_OTHER"), amt, 0, party), (0, import_link.L)(where, 0, amt)];
          if ((0, import_money.D)(ev.fee).gt(0)) lines.push((0, import_link.L)(m.role("BANK_CHARGES"), ev.fee, 0, { description: "\u0631\u0633\u0648\u0645 \u0634\u064A\u0643 \u0645\u0631\u062A\u062C\u0639" }), (0, import_link.L)(await tAcc(ev.treasuryId ?? c.treasuryId), 0, ev.fee));
        } else if (["CANCELLED", "RETURNED_TO_OWNER", "REPLACED"].includes(to)) {
          if (from === "BOUNCED") return { do: "skip", note: "\u0627\u0644\u0630\u0645\u0629 \u0645\u062B\u0628\u062A\u0629 \u0639\u0646\u062F \u0627\u0644\u0627\u0631\u062A\u062C\u0627\u0639" };
          title = to === "REPLACED" ? "\u0627\u0633\u062A\u0628\u062F\u0627\u0644" : to === "CANCELLED" ? "\u0625\u0644\u063A\u0627\u0621" : "\u0625\u0631\u062C\u0627\u0639 \u0644\u0635\u0627\u062D\u0628\u0647";
          lines = [(0, import_link.L)(to === "REPLACED" ? m.role("AR_OTHER") : c.counterAccountId, amt, 0, party), (0, import_link.L)(where, 0, amt)];
        } else return { do: "skip", note: "\u062A\u063A\u064A\u064A\u0631 \u062D\u0627\u0644\u0629 \u0628\u0644\u0627 \u0623\u062B\u0631 \u0645\u0627\u0644\u064A" };
      } else {
        const issued = c.holdAccountId ?? m.role("CHEQUES_ISSUED");
        if (to === "CLEARED") {
          title = "\u0635\u0631\u0641 \u0645\u0646 \u0627\u0644\u0628\u0646\u0643";
          lines = [(0, import_link.L)(issued, amt, 0), (0, import_link.L)(await tAcc(c.treasuryId), 0, amt)];
        } else if (["CANCELLED", "STOPPED", "BOUNCED", "REPLACED"].includes(to)) {
          title = to === "STOPPED" ? "\u0625\u064A\u0642\u0627\u0641" : to === "REPLACED" ? "\u0627\u0633\u062A\u0628\u062F\u0627\u0644" : "\u0625\u0644\u063A\u0627\u0621";
          lines = [(0, import_link.L)(issued, amt, 0), (0, import_link.L)(c.counterAccountId, 0, amt, party)];
        } else return { do: "skip", note: "\u062A\u063A\u064A\u064A\u0631 \u062D\u0627\u0644\u0629 \u0628\u0644\u0627 \u0623\u062B\u0631 \u0645\u0627\u0644\u064A" };
      }
      return { do: "post", date, type: "CHEQUE", description: desc(title), reference: c.ref, lines };
    }
    case "advance": {
      const a = await db.employeeAdvance.findUnique({ where: { id } });
      if (!a || a.status === "CANCELLED") return { do: "undo", why: "\u0633\u0644\u0641\u0629 \u0645\u0644\u063A\u0627\u0629" };
      const u = await db.user.findUnique({ where: { id: a.userId }, select: { fullName: true } });
      const party = { partyType: "EMPLOYEE", partyId: a.userId, partyName: u?.fullName ?? null };
      return { do: "post", date: (0, import_dates.dateOnlyStr)(a.date), type: "PAYROLL", description: `\u0633\u0644\u0641\u0629 ${a.number} \u2014 ${u?.fullName ?? ""}`, reference: a.number, lines: [(0, import_link.L)(m.employee(a.userId) ?? m.role("EMPLOYEE_ADVANCES"), a.amount, 0, party), (0, import_link.L)(await tAcc(a.treasuryId), 0, a.amount)] };
    }
    case "payroll": {
      const r = await db.payrollRun.findUnique({ where: { id }, include: { slips: { include: { items: { where: { kind: "FIXED", waived: false } } } } } });
      if (!r || r.status === "DRAFT") return { do: "undo", why: "\u0643\u0634\u0641 \u0631\u0648\u0627\u062A\u0628 \u063A\u064A\u0631 \u0645\u0639\u062A\u0645\u062F" };
      const sum = (k) => r.slips.reduce((t, s) => t.add(s[k]), (0, import_money.D)(0));
      const ss = sum("socialSecurity"), ssEmployer = sum("ssEmployer");
      const fixed = /* @__PURE__ */ new Map();
      for (const s of r.slips) for (const i of s.items) if (i.accountId) fixed.set(i.accountId, (fixed.get(i.accountId) ?? (0, import_money.D)(0)).add(i.amount));
      const expense = sum("basic").add(sum("allowances")).add(sum("commission")).add(sum("bonus")).add(sum("overtime")).sub(sum("absenceDeduction")).sub(sum("lateDeduction")).sub(sum("earlyDeduction")).sub(sum("deductions"));
      const own = r.slips.filter((s) => m.employee(s.userId));
      const rest = r.slips.filter((s) => !m.employee(s.userId));
      const names = await empNames(db, own.map((s) => s.userId));
      const restSum = (k) => rest.reduce((t, s) => t.add(s[k]), (0, import_money.D)(0));
      return {
        do: "post",
        date: r.dueDate ? (0, import_dates.dateOnlyStr)(r.dueDate) : `${r.month}-28`,
        type: "PAYROLL",
        description: `\u0631\u0648\u0627\u062A\u0628 \u0634\u0647\u0631 ${r.month}`,
        reference: `PAY-${r.month}`,
        lines: (0, import_link.nonZero)([
          (0, import_link.L)(m.role("SALARIES"), expense, 0),
          ...own.map((s) => (0, import_link.L)(m.employee(s.userId), 0, (0, import_money.D)(s.net).add(s.advance), { description: `\u0631\u0627\u062A\u0628 \u0634\u0647\u0631 ${r.month}${(0, import_money.D)(s.advance).gt(0) ? ` (\u0645\u0646\u0647 \u0627\u0633\u062A\u0631\u062F\u0627\u062F \u0633\u0644\u0641 ${(0, import_money.r3)((0, import_money.D)(s.advance))})` : ""}`, ...empParty(s.userId, names) })),
          (0, import_link.L)(m.role("SALARIES_PAYABLE"), 0, restSum("net")),
          (0, import_link.L)(m.role("EMPLOYEE_ADVANCES"), 0, restSum("advance"), { description: "\u0627\u0633\u062A\u0631\u062F\u0627\u062F \u0633\u0644\u0641" }),
          (0, import_link.L)(m.role("SS_EXPENSE"), ssEmployer, 0, { description: "\u062D\u0635\u0629 \u0627\u0644\u0645\u0646\u0634\u0623\u0629 \u0645\u0646 \u0627\u0644\u0636\u0645\u0627\u0646 \u0627\u0644\u0627\u062C\u062A\u0645\u0627\u0639\u064A" }),
          (0, import_link.L)(m.role("SS_PAYABLE"), 0, ss.add(ssEmployer), { description: `\u0636\u0645\u0627\u0646 \u0627\u062C\u062A\u0645\u0627\u0639\u064A: \u062D\u0635\u0629 \u0627\u0644\u0645\u0648\u0638\u0641\u064A\u0646 ${(0, import_money.r3)(ss)} + \u062D\u0635\u0629 \u0627\u0644\u0645\u0646\u0634\u0623\u0629 ${(0, import_money.r3)(ssEmployer)}` }),
          ...[...fixed].map(([acc, amt]) => (0, import_link.L)(acc, 0, amt, { description: "\u062E\u0635\u0648\u0645\u0627\u062A \u062B\u0627\u0628\u062A\u0629 \u0645\u0646 \u0627\u0644\u0631\u0648\u0627\u062A\u0628" }))
        ])
      };
    }
    case "payroll-pay": {
      const r = await db.payrollRun.findUnique({ where: { id }, include: { slips: true } });
      if (!r || r.status !== "PAID" || !r.paidDate) return { do: "undo", why: "\u0627\u0644\u0631\u0648\u0627\u062A\u0628 \u063A\u064A\u0631 \u0645\u062F\u0641\u0648\u0639\u0629" };
      const net = r.slips.reduce((t, s) => t.add(s.net), (0, import_money.D)(0));
      const own = r.slips.filter((s) => m.employee(s.userId));
      const names = await empNames(db, own.map((s) => s.userId));
      const restNet = r.slips.filter((s) => !m.employee(s.userId)).reduce((t, s) => t.add(s.net), (0, import_money.D)(0));
      return {
        do: "post",
        date: (0, import_dates.dateOnlyStr)(r.paidDate),
        type: "PAYROLL",
        description: `\u0635\u0631\u0641 \u0631\u0648\u0627\u062A\u0628 \u0634\u0647\u0631 ${r.month}`,
        reference: `PAY-${r.month}`,
        lines: (0, import_link.nonZero)([...own.map((s) => (0, import_link.L)(m.employee(s.userId), s.net, 0, { description: `\u0635\u0631\u0641 \u0631\u0627\u062A\u0628 \u0634\u0647\u0631 ${r.month}`, ...empParty(s.userId, names) })), (0, import_link.L)(m.role("SALARIES_PAYABLE"), restNet, 0), (0, import_link.L)(await tAcc(r.treasuryId), 0, net)])
      };
    }
    case "asset": {
      const a = await db.fixedAsset.findUnique({ where: { id } });
      if (!a) return { do: "undo", why: "\u0623\u0635\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
      return { do: "post", date: (0, import_dates.dateOnlyStr)(a.purchaseDate), type: "PURCHASE", description: `\u0634\u0631\u0627\u0621 \u0623\u0635\u0644 ${a.code} \u2014 ${a.name}`, reference: a.code, lines: [(0, import_link.L)(a.accountId, a.cost, 0), (0, import_link.L)(a.fundingAccountId, 0, a.cost)] };
    }
    case "depreciation": {
      const rows = await db.assetDepreciation.findMany({ where: { month: id } });
      const total = rows.reduce((t, r) => t.add(r.amount), (0, import_money.D)(0));
      if (total.eq(0)) return { do: "undo", why: "\u0644\u0627 \u0625\u0647\u0644\u0627\u0643" };
      const [y, mo] = id.split("-").map(Number);
      const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
      return { do: "post", date: last, type: "DEPRECIATION", description: `\u0625\u0647\u0644\u0627\u0643 \u0627\u0644\u0623\u0635\u0648\u0644 \u0627\u0644\u062B\u0627\u0628\u062A\u0629 \u0644\u0634\u0647\u0631 ${id} (${rows.length} \u0623\u0635\u0644)`, reference: `DEP-${id}`, lines: [(0, import_link.L)(m.role("DEPRECIATION"), total, 0), (0, import_link.L)(m.role("ACCUM_DEPRECIATION"), 0, total)] };
    }
    case "asset-disposal": {
      const a = await db.fixedAsset.findUnique({ where: { id }, include: { depreciations: true } });
      if (!a || a.status === "ACTIVE" || !a.disposedAt) return { do: "undo", why: "\u0627\u0644\u0623\u0635\u0644 \u063A\u064A\u0631 \u0645\u0633\u062A\u0628\u0639\u062F" };
      const acc = a.depreciations.reduce((t, r) => t.add(r.amount), (0, import_money.D)(0));
      const proceeds = (0, import_money.D)(a.proceeds);
      const result = proceeds.add(acc).sub(a.cost);
      return {
        do: "post",
        date: (0, import_dates.dateOnlyStr)(a.disposedAt),
        type: "ADJUSTMENT",
        description: `${a.status === "SOLD" ? "\u0628\u064A\u0639" : "\u0627\u0633\u062A\u0628\u0639\u0627\u062F"} \u0627\u0644\u0623\u0635\u0644 ${a.code} \u2014 ${a.name}`,
        reference: a.code,
        lines: (0, import_link.nonZero)([
          (0, import_link.L)(m.role("ACCUM_DEPRECIATION"), acc, 0),
          (0, import_link.L)(a.proceedsAccountId ?? m.role("CASH_MAIN"), proceeds, 0),
          (0, import_link.L)(m.role("LOSS_ON_DISPOSAL"), result.lt(0) ? result.abs() : 0, 0, { description: "\u062E\u0633\u0627\u0631\u0629 \u0627\u0633\u062A\u0628\u0639\u0627\u062F \u0623\u0635\u0644" }),
          (0, import_link.L)(a.accountId, 0, a.cost),
          (0, import_link.L)(m.role("GAIN_ON_DISPOSAL"), 0, result.gt(0) ? result : 0, { description: "\u0631\u0628\u062D \u0628\u064A\u0639 \u0623\u0635\u0644" })
        ])
      };
    }
    case "year-close": {
      const y = await db.fiscalYear.findUnique({ where: { id } });
      if (!y || y.status !== "CLOSED") return { do: "undo", why: "\u0627\u0644\u0633\u0646\u0629 \u063A\u064A\u0631 \u0645\u0642\u0641\u0644\u0629" };
      const rows = await db.$queryRaw`
        SELECT l."accountId", SUM(l.debit - l.credit) AS net FROM acc_journal_lines l JOIN acc_journal_entries e ON e.id = l."entryId" JOIN acc_accounts a ON a.id = l."accountId"
        WHERE e.status = 'POSTED' AND e.date BETWEEN ${y.startDate} AND ${y.endDate} AND a.type IN ('REVENUE','EXPENSE') AND COALESCE(e."sourceKey", '') <> ${`year-close:${id}`}
        GROUP BY l."accountId" HAVING SUM(l.debit - l.credit) <> 0`;
      const lines = rows.map((r) => {
        const n = (0, import_money.D)(r.net);
        return n.gt(0) ? (0, import_link.L)(r.accountId, 0, n) : (0, import_link.L)(r.accountId, n.abs(), 0);
      });
      const result = rows.reduce((t, r) => t.add((0, import_money.D)(r.net)), (0, import_money.D)(0));
      lines.push(result.gt(0) ? (0, import_link.L)(m.role("RETAINED_EARNINGS"), result, 0, { description: "\u062E\u0633\u0627\u0631\u0629 \u0627\u0644\u0633\u0646\u0629" }) : (0, import_link.L)(m.role("RETAINED_EARNINGS"), 0, result.abs(), { description: "\u0631\u0628\u062D \u0627\u0644\u0633\u0646\u0629" }));
      const real = (0, import_link.nonZero)(lines);
      if (real.length < 2) return { do: "skip", note: "\u0644\u0627 \u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0648\u0644\u0627 \u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0644\u0644\u0625\u0642\u0641\u0627\u0644" };
      return { do: "post", date: (0, import_dates.dateOnlyStr)(y.endDate), type: "CLOSING", description: `\u0642\u064A\u062F \u0625\u0642\u0641\u0627\u0644 ${y.name}: \u062A\u0631\u062D\u064A\u0644 \u0646\u062A\u064A\u062C\u0629 \u0627\u0644\u0633\u0646\u0629 \u0644\u0644\u0623\u0631\u0628\u0627\u062D \u0627\u0644\u0645\u062D\u062A\u062C\u0632\u0629`, reference: y.name, lines: real };
    }
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  planDoc
});
