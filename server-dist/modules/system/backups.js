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
var backups_exports = {};
__export(backups_exports, {
  backupsRouter: () => backupsRouter,
  listBackups: () => listBackups
});
module.exports = __toCommonJS(backups_exports);
var import_node_fs = __toESM(require("node:fs"));
var import_node_path = __toESM(require("node:path"));
var import_express = require("express");
var import_env = require("../../config/env");
var import_http = require("../../lib/http");
var import_audit = require("../../lib/audit");
var import_prisma = require("../../lib/prisma");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
const FILE_RE = /^eplus-backup-[\d_-]+\.tar$/;
async function listBackups() {
  const dir = import_env.env.BACKUP_DIR;
  if (!dir || !import_node_fs.default.existsSync(dir)) return { enabled: false, items: [], lastError: null, pending: false };
  const names = (await import_node_fs.default.promises.readdir(dir)).filter((n) => FILE_RE.test(n));
  const items = await Promise.all(names.map(async (name) => {
    const st = await import_node_fs.default.promises.stat(import_node_path.default.join(dir, name));
    return { name, size: st.size, createdAt: st.mtime };
  }));
  items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const errFile = import_node_path.default.join(dir, ".last-error");
  const lastError = import_node_fs.default.existsSync(errFile) ? (await import_node_fs.default.promises.readFile(errFile, "utf8")).trim().slice(0, 300) : null;
  return { enabled: true, items, lastError, pending: import_node_fs.default.existsSync(import_node_path.default.join(dir, ".request")) };
}
const backupsRouter = (0, import_express.Router)();
backupsRouter.get("/", (0, import_auth.requirePerm)("backups.manage"), (0, import_http.ah)(async (_req, res) => {
  res.json(await listBackups());
}));
backupsRouter.post("/run", (0, import_auth.requirePerm)("backups.manage"), (0, import_http.ah)(async (req, res) => {
  if (!import_env.env.BACKUP_DIR || !import_node_fs.default.existsSync(import_env.env.BACKUP_DIR)) throw (0, import_errors.badRequest)("\u0627\u0644\u0646\u0633\u062E \u0627\u0644\u0627\u062D\u062A\u064A\u0627\u0637\u064A \u0627\u0644\u062A\u0644\u0642\u0627\u0626\u064A \u063A\u064A\u0631 \u0645\u0641\u0639\u0651\u0644 \u0641\u064A \u0647\u0630\u0627 \u0627\u0644\u062A\u0634\u063A\u064A\u0644");
  await import_node_fs.default.promises.writeFile(import_node_path.default.join(import_env.env.BACKUP_DIR, ".request"), (/* @__PURE__ */ new Date()).toISOString());
  await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "backup.request", entityType: "Backup", summary: "\u0637\u0644\u0628 \u0646\u0633\u062E\u0629 \u0627\u062D\u062A\u064A\u0627\u0637\u064A\u0629 \u0641\u0648\u0631\u064A\u0629" });
  res.status(202).json({ requested: true });
}));
backupsRouter.get("/:name/download", (0, import_auth.requirePerm)("backups.manage"), (0, import_http.ah)(async (req, res) => {
  const name = String(req.params.name);
  if (!import_env.env.BACKUP_DIR || !FILE_RE.test(name)) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0644\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const file = import_node_path.default.join(import_env.env.BACKUP_DIR, name);
  if (!import_node_fs.default.existsSync(file)) throw (0, import_errors.notFound)("\u0627\u0644\u0645\u0644\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "backup.download", entityType: "Backup", entityId: name, summary: `\u062A\u0646\u0632\u064A\u0644 \u0627\u0644\u0646\u0633\u062E\u0629 \u0627\u0644\u0627\u062D\u062A\u064A\u0627\u0637\u064A\u0629 ${name}` });
  res.download(file, name);
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  backupsRouter,
  listBackups
});
