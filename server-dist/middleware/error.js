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
var error_exports = {};
__export(error_exports, {
  errorHandler: () => errorHandler
});
module.exports = __toCommonJS(error_exports);
var import_client = require("@prisma/client");
var import_zod = require("zod");
var import_multer = require("multer");
var import_errors = require("../lib/errors");
function errorHandler(err, req, res, _next) {
  if (err instanceof import_errors.AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err instanceof import_zod.ZodError) {
    const fields = {};
    for (const issue of err.issues) {
      const key = issue.path.join(".") || "_";
      if (!fields[key]) fields[key] = issue.message;
    }
    return res.status(400).json({ error: { code: "VALIDATION", message: "\u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u062F\u062E\u0644\u0629 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629", details: fields } });
  }
  if (err instanceof import_multer.MulterError) {
    return res.status(400).json({ error: { code: "UPLOAD", message: err.code === "LIMIT_FILE_SIZE" ? "\u062D\u062C\u0645 \u0627\u0644\u0645\u0644\u0641 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0645\u0633\u0645\u0648\u062D" : err.message } });
  }
  if (err instanceof import_client.Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const target = err.meta?.target?.join(", ");
      return res.status(409).json({ error: { code: "DUPLICATE", message: "\u0627\u0644\u0642\u064A\u0645\u0629 \u0645\u0633\u062A\u062E\u062F\u0645\u0629 \u0645\u0633\u0628\u0642\u0627\u064B", details: { target } } });
    }
    if (err.code === "P2025") return res.status(404).json({ error: { code: "NOT_FOUND", message: "\u0627\u0644\u0639\u0646\u0635\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" } });
    if (err.code === "P2003") return res.status(409).json({ error: { code: "IN_USE", message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0646\u0641\u064A\u0630 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0644\u0648\u062C\u0648\u062F \u0628\u064A\u0627\u0646\u0627\u062A \u0645\u0631\u062A\u0628\u0637\u0629" } });
  }
  const msg = err instanceof Error ? err.message : "";
  const ACC = [
    ["ACC_UNBALANCED", "\u0627\u0644\u0642\u064A\u062F \u063A\u064A\u0631 \u0645\u062A\u0648\u0627\u0632\u0646"],
    ["ACC_TOTAL_MISMATCH", "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u064A\u062F \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 \u0633\u0637\u0648\u0631\u0647"],
    ["ACC_PERIOD_CLOSED", "\u0627\u0644\u0641\u062A\u0631\u0629 \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u064A\u0629 \u0645\u063A\u0644\u0642\u0629"],
    ["ACC_NO_PERIOD", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0641\u062A\u0631\u0629 \u0645\u062D\u0627\u0633\u0628\u064A\u0629 \u062A\u0634\u0645\u0644 \u0647\u0630\u0627 \u0627\u0644\u062A\u0627\u0631\u064A\u062E"],
    ["ACC_GROUP_ACCOUNT", "\u0644\u0627 \u064A\u064F\u0642\u064A\u064E\u0651\u062F \u0639\u0644\u0649 \u062D\u0633\u0627\u0628 \u0631\u0626\u064A\u0633\u064A\u061B \u0627\u062E\u062A\u0631 \u062D\u0633\u0627\u0628\u0627\u064B \u0641\u0631\u0639\u064A\u0627\u064B"],
    ["ACC_ACCOUNT_USED", "\u0627\u0644\u062D\u0633\u0627\u0628 \u0639\u0644\u064A\u0647 \u0642\u064A\u0648\u062F\u061B \u0623\u0648\u0642\u0641\u0647 \u0628\u062F\u0644\u0627\u064B \u0645\u0646 \u062D\u0630\u0641\u0647"],
    ["ACC_NO_DELETE", "\u0627\u0644\u0642\u064A\u0648\u062F \u0644\u0627 \u062A\u064F\u062D\u0630\u0641 \u0646\u0647\u0627\u0626\u064A\u0627\u064B"],
    ["ACC_APPEND_ONLY", "\u0627\u0644\u0633\u062C\u0644 \u0644\u0627 \u064A\u064F\u0639\u062F\u064E\u0651\u0644"]
  ];
  const hit = ACC.find(([code]) => msg.includes(code));
  if (hit) return res.status(400).json({ error: { code: hit[0], message: hit[1] } });
  if (err && typeof err === "object" && "type" in err && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: { code: "BAD_JSON", message: "\u0635\u064A\u063A\u0629 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629" } });
  }
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(500).json({ error: { code: "INTERNAL", message: "\u062D\u062F\u062B \u062E\u0637\u0623 \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639 \u0641\u064A \u0627\u0644\u062E\u0627\u062F\u0645" } });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  errorHandler
});
