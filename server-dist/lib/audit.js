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
var audit_exports = {};
__export(audit_exports, {
  audit: () => audit
});
module.exports = __toCommonJS(audit_exports);
var import_prisma = require("./prisma");
const SECRET_KEYS = /* @__PURE__ */ new Set(["passwordHash", "password", "refreshTokenHash", "clientId", "secretKey", "clientIdEnc", "secretKeyEnc"]);
const clean = (v) => {
  if (v === void 0) return void 0;
  return JSON.parse(
    JSON.stringify(v, (k, val) => SECRET_KEYS.has(k) ? "[redacted]" : val)
  );
};
const diff = (before, after) => {
  const b = {};
  const a = {};
  for (const key of /* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === "updatedAt") continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      b[key] = before[key];
      a[key] = after[key];
    }
  }
  return { b, a };
};
async function audit(db, ctx, entry) {
  let before = clean(entry.before);
  let after = clean(entry.after);
  if (before && after && typeof before === "object" && typeof after === "object" && !Array.isArray(before)) {
    const d = diff(before, after);
    before = d.b;
    after = d.a;
  }
  await (db ?? import_prisma.prisma).auditLog.create({
    data: {
      userId: ctx?.userId,
      userName: ctx?.userName ?? "\u0627\u0644\u0646\u0638\u0627\u0645",
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary,
      before,
      after,
      ip: ctx?.ip,
      userAgent: ctx?.userAgent
    }
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  audit
});
