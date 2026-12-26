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
var accounts_exports = {};
__export(accounts_exports, {
  accountBody: () => accountBody,
  createAccount: () => createAccount
});
module.exports = __toCommonJS(accounts_exports);
var import_zod = require("zod");
var import_http = require("../../lib/http");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_chart = require("./chart");
const accountBody = import_zod.z.object({
  code: import_zod.z.string().trim().min(1, "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0637\u0644\u0648\u0628").max(20).regex(/^[0-9A-Za-z.-]+$/, "\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628: \u0623\u0631\u0642\u0627\u0645 \u0648\u0623\u062D\u0631\u0641 \u0625\u0646\u062C\u0644\u064A\u0632\u064A\u0629 \u0641\u0642\u0637"),
  name: import_zod.z.string().trim().min(2, "\u0627\u0633\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0637\u0644\u0648\u0628").max(150),
  parentId: import_zod.z.string().uuid().nullable().optional(),
  type: import_zod.z.enum(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"]).optional(),
  nature: import_zod.z.enum(["DEBIT", "CREDIT"]).optional(),
  isGroup: import_zod.z.boolean().optional(),
  description: (0, import_http.nullableStr)(500)
});
async function createAccount(tx, ctx, b) {
  if (await tx.account.findUnique({ where: { code: b.code } })) throw (0, import_errors.badRequest)(`\u0631\u0642\u0645 \u0627\u0644\u062D\u0633\u0627\u0628 ${b.code} \u0645\u0633\u062A\u062E\u062F\u0645`);
  const parent = b.parentId ? await tx.account.findUnique({ where: { id: b.parentId } }) : null;
  if (b.parentId && !parent) throw (0, import_errors.badRequest)("\u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (parent && !parent.isGroup) {
    if (await tx.journalLine.count({ where: { accountId: parent.id } })) throw (0, import_errors.badRequest)(`\xAB${parent.name}\xBB \u0639\u0644\u064A\u0647 \u0642\u064A\u0648\u062F\u061B \u0644\u0627 \u064A\u0645\u0643\u0646 \u062C\u0639\u0644\u0647 \u062D\u0633\u0627\u0628\u0627\u064B \u0631\u0626\u064A\u0633\u064A\u0627\u064B`);
    await tx.account.update({ where: { id: parent.id }, data: { isGroup: true } });
  }
  const type = parent?.type ?? b.type;
  if (!type) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0646\u0648\u0639 \u0627\u0644\u062D\u0633\u0627\u0628");
  if (parent && b.type && b.type !== parent.type) throw (0, import_errors.badRequest)("\u0646\u0648\u0639 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0641\u0631\u0639\u064A \u064A\u062A\u0628\u0639 \u0646\u0648\u0639 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0628");
  const created = await tx.account.create({ data: { code: b.code, name: b.name, type, nature: b.nature ?? (parent?.type === type && parent.nature !== import_chart.NATURE_OF[type] ? parent.nature : import_chart.NATURE_OF[type]), parentId: parent?.id ?? null, isGroup: !!b.isGroup, description: b.description } });
  await (0, import_audit.audit)(tx, ctx, { action: "account.create", entityType: "account", entityId: created.id, summary: `${created.code} ${created.name}`, after: created });
  return created;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  accountBody,
  createAccount
});
