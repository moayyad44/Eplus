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
var readFile_exports = {};
__export(readFile_exports, {
  labFileRouter: () => labFileRouter
});
module.exports = __toCommonJS(readFile_exports);
var import_express = require("express");
var import_multer = __toESM(require("multer"));
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_audit = require("../../lib/audit");
var import_errors = require("../../lib/errors");
var import_auth = require("../../middleware/auth");
var import_pdfText = require("./pdfText");
var import_labPdf = require("./labPdf");
const labFileRouter = (0, import_express.Router)();
const upload = (0, import_multer.default)({ storage: import_multer.default.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const norm = (s) => s.normalize("NFKC").replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "\u0627").replace(/ى/g, "\u064A").replace(/ة/g, "\u0647").replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();
labFileRouter.post("/orders/:id/read-file", (0, import_auth.requirePerm)("lab.process"), upload.single("file"), (0, import_http.ah)(async (req, res) => {
  if (!req.file) throw (0, import_errors.badRequest)("\u0627\u062E\u062A\u0631 \u0645\u0644\u0641 \u0627\u0644\u0646\u062A\u0627\u0626\u062C");
  if (!/\.pdf$/i.test(req.file.originalname) && req.file.mimetype !== "application/pdf") throw (0, import_errors.badRequest)("\u0627\u0644\u0645\u0644\u0641 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 PDF \u0645\u0646 \u0628\u0631\u0646\u0627\u0645\u062C \u0627\u0644\u0645\u062E\u062A\u0628\u0631");
  const o = await import_prisma.prisma.labOrder.findUnique({ where: { id: req.params.id }, include: { patient: { select: { fullName: true } }, items: { include: { labTest: { select: { code: true, parameters: true } } } } } });
  if (!o) throw (0, import_errors.notFound)();
  if (o.status === "CANCELLED") throw (0, import_errors.badRequest)("\u0627\u0644\u0637\u0644\u0628 \u0645\u0644\u063A\u0649");
  let lines;
  try {
    lines = await (0, import_pdfText.pdfLines)(req.file.buffer);
  } catch {
    throw (0, import_errors.badRequest)("\u062A\u0639\u0630\u0651\u0631\u062A \u0642\u0631\u0627\u0621\u0629 \u0627\u0644\u0645\u0644\u0641. \u062A\u0623\u0643\u062F \u0623\u0646\u0647 PDF \u0633\u0644\u064A\u0645");
  }
  if (!lines.some((l) => /\d/.test(l.text))) throw (0, import_errors.badRequest)("\u0644\u0627 \u064A\u0648\u062C\u062F \u0646\u0635 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 (\u0642\u062F \u064A\u0643\u0648\u0646 \u0635\u0648\u0631\u0629 \u0645\u0645\u0633\u0648\u062D\u0629 \u0636\u0648\u0626\u064A\u0627\u064B). \u0623\u062F\u062E\u0644 \u0627\u0644\u0646\u062A\u0627\u0626\u062C \u064A\u062F\u0648\u064A\u0627\u064B");
  const header = (0, import_labPdf.parseHeader)(lines);
  const results = (0, import_labPdf.parseResults)(lines);
  if (!results.length) throw (0, import_errors.badRequest)("\u0644\u0645 \u064A\u064F\u0639\u062B\u0631 \u0639\u0644\u0649 \u0646\u062A\u0627\u0626\u062C \u0641\u064A \u0627\u0644\u0645\u0644\u0641. \u062A\u0623\u0643\u062F \u0623\u0646\u0647 \u062A\u0642\u0631\u064A\u0631 \u0646\u062A\u0627\u0626\u062C \u0645\u0646 \u0627\u0644\u0645\u062E\u062A\u0628\u0631");
  const proposal = (0, import_labPdf.matchToOrder)(results, o.items.map((it) => ({ id: it.id, testName: it.testName, code: it.labTest.code, parameters: Array.isArray(it.labTest.parameters) ? it.labTest.parameters : [] })));
  let patientCheck = "unknown";
  if (header.patientName) {
    const a = norm(header.patientName).split(" "), b = norm(o.patient.fullName);
    const hits = a.filter((w) => w.length > 1 && b.includes(w)).length;
    patientCheck = hits >= Math.min(2, a.length) ? "match" : "mismatch";
  }
  await (0, import_audit.audit)(import_prisma.prisma, req.ctx, { action: "lab_result.read_file", entityType: "lab_order", entityId: o.id, summary: `\u0642\u0631\u0627\u0621\u0629 \u0645\u0644\u0641 \u0646\u062A\u0627\u0626\u062C \xAB${req.file.originalname}\xBB \u0644\u0640 ${o.orderNumber}: ${results.length} \u0646\u062A\u064A\u062C\u0629` });
  res.json({ header, patientCheck, orderPatient: o.patient.fullName, found: results.length, ...proposal, unassigned: proposal.unassigned.map((u) => ({ ...u, short: (0, import_labPdf.shortName)(u.name) })) });
}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  labFileRouter
});
