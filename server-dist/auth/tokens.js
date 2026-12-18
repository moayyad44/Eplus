"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var tokens_exports = {};
__export(tokens_exports, {
  hashToken: () => hashToken,
  newRefreshToken: () => newRefreshToken,
  signAccessToken: () => signAccessToken,
  verifyAccessToken: () => verifyAccessToken
});
module.exports = __toCommonJS(tokens_exports);
var import_node_crypto = __toESM(require("node:crypto"));
var import_jsonwebtoken = __toESM(require("jsonwebtoken"));
var import_env = require("../config/env");
const signAccessToken = (claims) => import_jsonwebtoken.default.sign(claims, import_env.env.JWT_SECRET, { expiresIn: `${import_env.env.ACCESS_TOKEN_TTL_MIN}m`, issuer: "emergencyplus" });
const verifyAccessToken = (token) => import_jsonwebtoken.default.verify(token, import_env.env.JWT_SECRET, { issuer: "emergencyplus" });
const newRefreshToken = () => import_node_crypto.default.randomBytes(48).toString("base64url");
const hashToken = (token) => import_node_crypto.default.createHash("sha256").update(token).digest("hex");
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  hashToken,
  newRefreshToken,
  signAccessToken,
  verifyAccessToken
});
