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
var service_exports = {};
__export(service_exports, {
  TXN_SIGN: () => TXN_SIGN,
  recordMovement: () => recordMovement,
  resolveWarehouse: () => resolveWarehouse,
  saleWarehouse: () => saleWarehouse
});
module.exports = __toCommonJS(service_exports);
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_money = require("../../lib/money");
var import_notify = require("../../lib/notify");
var import_settings = require("../../lib/settings");
var import_link = require("../accounting/link");
const TXN_SIGN = {
  PURCHASE: 1,
  RECEIPT: 1,
  RETURN: 1,
  SALE_REVERSAL: 1,
  ISSUE: -1,
  CONSUMPTION: -1,
  SALE: -1,
  PURCHASE_REVERSAL: -1,
  ADJUSTMENT: 0,
  STOCK_COUNT: 0,
  TRANSFER_OUT: -1,
  TRANSFER_IN: 1
};
async function resolveWarehouse(tx, warehouseId) {
  const w = warehouseId ? await tx.warehouse.findUnique({ where: { id: warehouseId } }) : await tx.warehouse.findFirst({ where: { isDefault: true } });
  if (!w) throw (0, import_errors.badRequest)(warehouseId ? "\u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" : "\u0644\u0627 \u064A\u0648\u062C\u062F \u0645\u0633\u062A\u0648\u062F\u0639 \u0627\u0641\u062A\u0631\u0627\u0636\u064A");
  if (!w.isActive) throw (0, import_errors.badRequest)(`\u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 "${w.name}" \u063A\u064A\u0631 \u0641\u0639\u0651\u0627\u0644`);
  return w;
}
async function saleWarehouse(tx) {
  const { saleWarehouseId } = await (0, import_settings.getSetting)("inventory", tx);
  if (saleWarehouseId) {
    const w = await tx.warehouse.findUnique({ where: { id: saleWarehouseId } });
    if (w?.isActive) return w;
  }
  return resolveWarehouse(tx);
}
async function recordMovement(tx, ctx, m) {
  const rows = await tx.$queryRaw`
    SELECT id, quantity, name, "minQuantity" FROM inventory_items WHERE id = ${m.itemId} AND "deletedAt" IS NULL FOR UPDATE`;
  const item = rows[0];
  if (!item) throw (0, import_errors.notFound)("\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const sign = TXN_SIGN[m.type];
  const magnitude = (0, import_money.D)(m.quantity);
  if (sign !== 0 && magnitude.lte(0)) throw (0, import_errors.badRequest)("\u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631");
  if (sign === 0 && magnitude.eq(0)) throw (0, import_errors.badRequest)("\u0643\u0645\u064A\u0629 \u0627\u0644\u062A\u0639\u062F\u064A\u0644 \u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0635\u0641\u0631\u0627\u064B");
  const delta = sign === 0 ? magnitude : magnitude.mul(sign);
  const transfer = m.type === "TRANSFER_OUT" || m.type === "TRANSFER_IN";
  const balance = transfer ? (0, import_money.D)(item.quantity) : (0, import_money.D)(item.quantity).add(delta);
  const wh = await resolveWarehouse(tx, m.warehouseId);
  const stock = await tx.warehouseStock.findUnique({ where: { warehouseId_itemId: { warehouseId: wh.id, itemId: item.id } } });
  const whBefore = (0, import_money.D)(stock?.quantity);
  const whBalance = whBefore.add(delta);
  if (whBalance.lt(0)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0643\u0645\u064A\u0629 \u063A\u064A\u0631 \u0643\u0627\u0641\u064A\u0629 \u0645\u0646 "${item.name}" \u0641\u064A ${wh.name} (\u0627\u0644\u0645\u062A\u0648\u0641\u0631 ${whBefore.toNumber()})`);
  if (balance.lt(0)) throw (0, import_errors.badRequest)(`\u0627\u0644\u0643\u0645\u064A\u0629 \u063A\u064A\u0631 \u0643\u0627\u0641\u064A\u0629 \u0645\u0646 "${item.name}" (\u0627\u0644\u0645\u062A\u0648\u0641\u0631 ${(0, import_money.D)(item.quantity).toNumber()})`);
  await tx.warehouseStock.upsert({
    where: { warehouseId_itemId: { warehouseId: wh.id, itemId: item.id } },
    create: { warehouseId: wh.id, itemId: item.id, quantity: whBalance },
    update: { quantity: whBalance }
  });
  const itemUpdate = transfer ? {} : { quantity: balance };
  if (m.type === "PURCHASE" && m.unitCost != null) itemUpdate.purchasePrice = (0, import_money.D)(m.unitCost);
  if ((m.type === "PURCHASE" || m.type === "RECEIPT") && m.batchNumber) itemUpdate.batchNumber = m.batchNumber;
  if ((m.type === "PURCHASE" || m.type === "RECEIPT") && m.expiryDate) itemUpdate.expiryDate = m.expiryDate;
  if (Object.keys(itemUpdate).length) await tx.inventoryItem.update({ where: { id: item.id }, data: itemUpdate });
  const txn = await tx.inventoryTransaction.create({
    data: {
      itemId: item.id,
      type: m.type,
      quantity: delta,
      balanceAfter: balance,
      warehouseId: wh.id,
      warehouseBalanceAfter: whBalance,
      unitCost: m.unitCost != null ? (0, import_money.D)(m.unitCost) : null,
      reason: m.reason ?? null,
      reference: m.reference ?? null,
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      batchNumber: m.batchNumber ?? null,
      expiryDate: m.expiryDate ?? null,
      userId: ctx?.userId
    }
  });
  if (["CONSUMPTION", "ISSUE", "RETURN", "RECEIPT", "ADJUSTMENT", "STOCK_COUNT"].includes(m.type)) await (0, import_link.enqueue)(tx, "inv-move", txn.id);
  await (0, import_audit.audit)(tx, ctx, {
    action: "inventory.movement",
    entityType: "inventory_item",
    entityId: item.id,
    summary: `${item.name} (${wh.name}): ${m.type} ${delta.toNumber() > 0 ? "+" : ""}${delta.toNumber()} \u2192 ${whBalance.toNumber()} (\u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A ${balance.toNumber()})`,
    before: { quantity: (0, import_money.D)(item.quantity).toNumber(), warehouse: whBefore.toNumber() },
    after: { quantity: balance.toNumber(), warehouse: whBalance.toNumber(), warehouseId: wh.id, type: m.type, reference: m.reference }
  });
  if (delta.lt(0) && m.type !== "TRANSFER_OUT" && balance.lte(item.minQuantity) && (0, import_money.D)(item.quantity).gt(item.minQuantity)) {
    await (0, import_notify.notifyPermission)("inventory.view", {
      type: "LOW_STOCK",
      title: `\u0627\u0646\u062E\u0641\u0627\u0636 \u0645\u062E\u0632\u0648\u0646: ${item.name}`,
      body: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u062A\u0628\u0642\u064A\u0629 ${balance.toNumber()}`,
      link: `/inventory/items/${item.id}`,
      dedupeKey: `low:${item.id}:${txn.id}`
    }, tx);
  }
  return txn;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  TXN_SIGN,
  recordMovement,
  resolveWarehouse,
  saleWarehouse
});
