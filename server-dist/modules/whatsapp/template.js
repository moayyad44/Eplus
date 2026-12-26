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
var template_exports = {};
__export(template_exports, {
  VARIABLES: () => VARIABLES,
  metaTemplate: () => metaTemplate,
  paramsFor: () => paramsFor,
  render: () => render,
  variablesOf: () => variablesOf,
  waNumber: () => waNumber
});
module.exports = __toCommonJS(template_exports);
var import_phone = require("../../lib/phone");
const VARIABLES = ["patient_name", "clinic_name", "birthday", "last_visit", "invoice_number", "review_link"];
const VAR_RE = /\{([a-z_]+)\}/g;
function variablesOf(text) {
  const used = [];
  const unknown = [];
  for (const m of text.matchAll(VAR_RE)) {
    const v = m[1];
    if (VARIABLES.includes(v)) {
      if (!used.includes(v)) used.push(v);
    } else if (!unknown.includes(v)) unknown.push(v);
  }
  return { used, unknown };
}
function metaTemplate(text) {
  const { used, unknown } = variablesOf(text);
  const body = text.replace(VAR_RE, (all, v) => {
    const i = used.indexOf(v);
    return i < 0 ? all : `{{${i + 1}}}`;
  });
  const problems = [];
  if (unknown.length) problems.push(`\u0645\u062A\u063A\u064A\u0631\u0627\u062A \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641\u0629: ${unknown.map((u) => `{${u}}`).join("\u060C ")}`);
  if (/^\s*\{\{\d+\}\}/.test(body)) problems.push("\u0645\u064A\u062A\u0627 \u0644\u0627 \u062A\u0642\u0628\u0644 \u0646\u0635\u0627\u064B \u064A\u0628\u062F\u0623 \u0628\u0645\u062A\u063A\u064A\u0631");
  if (/\{\{\d+\}\}\s*$/.test(body)) problems.push("\u0645\u064A\u062A\u0627 \u0644\u0627 \u062A\u0642\u0628\u0644 \u0646\u0635\u0627\u064B \u064A\u0646\u062A\u0647\u064A \u0628\u0645\u062A\u063A\u064A\u0631");
  if (/\{\{\d+\}\}\s*\{\{\d+\}\}/.test(body)) problems.push("\u0645\u064A\u062A\u0627 \u0644\u0627 \u062A\u0642\u0628\u0644 \u0645\u062A\u063A\u064A\u0631\u064A\u0646 \u0645\u062A\u062A\u0627\u0644\u064A\u064A\u0646 \u0628\u062F\u0648\u0646 \u0643\u0644\u0627\u0645 \u0628\u064A\u0646\u0647\u0645\u0627");
  if (body.length > 1024) problems.push("\u0627\u0644\u0646\u0635 \u0623\u0637\u0648\u0644 \u0645\u0646 1024 \u062D\u0631\u0641");
  return { body, variables: used, problems };
}
function paramsFor(text, vars) {
  const { used } = variablesOf(text);
  const missing = used.filter((v) => !vars[v]);
  const params = used.map((v) => String(vars[v] ?? "").replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim());
  return { params, missing };
}
const render = (text, vars) => text.replace(VAR_RE, (all, v) => vars[v] ? String(vars[v]) : all);
function waNumber(raw) {
  if (!raw) return null;
  const p = (0, import_phone.normalizePhone)(raw);
  if (/^07[789]\d{7}$/.test(p)) return `962${p.slice(1)}`;
  if (/^00\d{8,15}$/.test(p)) return p.slice(2);
  if (/^962(7[789]\d{7})$/.test(p)) return p;
  if (/^0/.test(p)) return null;
  return /^[1-9]\d{9,14}$/.test(p) ? p : null;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  VARIABLES,
  metaTemplate,
  paramsFor,
  render,
  variablesOf,
  waNumber
});
