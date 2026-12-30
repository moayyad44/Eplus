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
var storage_exports = {};
__export(storage_exports, {
  ALLOWED_MIME: () => ALLOWED_MIME,
  sniffMatches: () => sniffMatches,
  storage: () => storage
});
module.exports = __toCommonJS(storage_exports);
var import_node_fs = __toESM(require("node:fs"));
var import_promises = __toESM(require("node:fs/promises"));
var import_node_path = __toESM(require("node:path"));
var import_node_crypto = __toESM(require("node:crypto"));
var import_env = require("../config/env");
const root = import_node_path.default.resolve(import_env.env.UPLOAD_DIR);
const safePath = (key) => {
  const p = import_node_path.default.resolve(root, key);
  if (!p.startsWith(root + import_node_path.default.sep)) throw new Error("Invalid storage key");
  return p;
};
const storage = {
  async put(buffer, originalName) {
    const now = /* @__PURE__ */ new Date();
    const ext = import_node_path.default.extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
    const key = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${import_node_crypto.default.randomUUID()}${ext}`;
    const full = safePath(key);
    await import_promises.default.mkdir(import_node_path.default.dirname(full), { recursive: true });
    await import_promises.default.writeFile(full, buffer, { flag: "wx" });
    return key;
  },
  stream: (key) => import_node_fs.default.createReadStream(safePath(key)),
  async exists(key) {
    try {
      await import_promises.default.access(safePath(key));
      return true;
    } catch {
      return false;
    }
  }
};
const ALLOWED_MIME = /* @__PURE__ */ new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain"
]);
function sniffMatches(buffer, mime) {
  const b = buffer.subarray(0, 12);
  const starts = (sig) => sig.every((x, i) => b[i] === x);
  switch (mime) {
    case "application/pdf":
      return starts([37, 80, 68, 70]);
    case "image/jpeg":
      return starts([255, 216, 255]);
    case "image/png":
      return starts([137, 80, 78, 71]);
    case "image/gif":
      return starts([71, 73, 70]);
    case "image/webp":
      return starts([82, 73, 70, 70]) && b.subarray(8, 12).toString() === "WEBP";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return starts([80, 75, 3, 4]);
    default:
      return true;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ALLOWED_MIME,
  sniffMatches,
  storage
});
