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
    for (let key2 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key2) && key2 !== except)
        __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var secrets_exports = {};
__export(secrets_exports, {
  seal: () => seal,
  unseal: () => unseal
});
module.exports = __toCommonJS(secrets_exports);
var import_node_crypto = require("node:crypto");
var import_env = require("../config/env");
const key = () => Buffer.from((0, import_node_crypto.hkdfSync)("sha256", import_env.env.SECRETS_KEY ?? import_env.env.JWT_SECRET, "eplus-secrets", "stored-credentials", 32));
function seal(plain) {
  const iv = (0, import_node_crypto.randomBytes)(12);
  const c = (0, import_node_crypto.createCipheriv)("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return { v: 1, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
}
function unseal(s) {
  if (!s?.data) return null;
  try {
    const d = (0, import_node_crypto.createDecipheriv)("aes-256-gcm", key(), Buffer.from(s.iv, "base64"));
    d.setAuthTag(Buffer.from(s.tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(s.data, "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  seal,
  unseal
});
