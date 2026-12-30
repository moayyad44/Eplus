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
var engine_exports = {};
__export(engine_exports, {
  EngineError: () => EngineError,
  engineCall: () => engineCall,
  engineReady: () => engineReady,
  engineStatus: () => engineStatus,
  pushSecrets: () => pushSecrets,
  snapshotHash: () => snapshotHash
});
module.exports = __toCommonJS(engine_exports);
var import_node_crypto = require("node:crypto");
var import_connections = require("./connections");
class EngineError extends Error {
  constructor(message, status = 502, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
  status;
  code;
}
function engineReady(c) {
  return Boolean(c.engineUrl && (0, import_connections.validEngineUrl)(c.engineUrl) && (0, import_connections.secret)(c, "syncSecret"));
}
async function engineCall(c, method, path, body, timeoutMs = 2e4) {
  const sync = (0, import_connections.secret)(c, "syncSecret");
  if (!c.engineUrl || !sync) throw new EngineError("\u0627\u0644\u0645\u062D\u0631\u0651\u0643 \u0627\u0644\u0633\u062D\u0627\u0628\u064A \u063A\u064A\u0631 \u0645\u0631\u0628\u0648\u0637 \u0628\u0639\u062F (\u0634\u0627\u0634\u0629 \u0627\u0644\u0627\u062A\u0635\u0627\u0644\u0627\u062A)", 400, "NOT_CONNECTED");
  if (!(0, import_connections.validEngineUrl)(c.engineUrl)) throw new EngineError("\u0631\u0627\u0628\u0637 \u0627\u0644\u0645\u062D\u0631\u0651\u0643 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0628\u062F\u0623 \u0628\u0640 https://", 400, "BAD_URL");
  let r;
  try {
    r = await fetch(`${c.engineUrl.replace(/\/+$/, "")}${path}`, {
      method,
      headers: { authorization: `Bearer ${sync}`, "content-type": "application/json" },
      body: body === void 0 ? void 0 : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (e) {
    throw new EngineError(`\u062A\u0639\u0630\u0651\u0631 \u0627\u0644\u0648\u0635\u0648\u0644 \u0644\u0644\u0645\u062D\u0631\u0651\u0643 \u0627\u0644\u0633\u062D\u0627\u0628\u064A: ${e.message}`, 502, "UNREACHABLE");
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) throw new EngineError("\u0627\u0644\u0645\u062D\u0631\u0651\u0643 \u0631\u0641\u0636 \u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0645\u0632\u0627\u0645\u0646\u0629 \u2014 \u062A\u0623\u0643\u062F \u0645\u0646 \u0646\u0633\u062E\u0647 \u0643\u0645\u0627 \u0647\u0648", 502, "BAD_SECRET");
  if (!r.ok) throw new EngineError(data.error ?? `\u062E\u0637\u0623 \u0645\u0646 \u0627\u0644\u0645\u062D\u0631\u0651\u0643 (${r.status})`, r.status === 409 ? 409 : 502, data.code);
  return data;
}
const hash = (v) => (0, import_node_crypto.createHash)("sha256").update(JSON.stringify(v)).digest("hex");
async function pushSecrets(c, force = false) {
  const s = (0, import_connections.engineSecrets)(c);
  const h = hash(s);
  if (!force && c.pushedHash === h) return null;
  await engineCall(c, "PUT", "/sync/secrets", s);
  return h;
}
async function engineStatus() {
  const c = await (0, import_connections.loadConnections)();
  if (!engineReady(c)) return { connected: false, reason: "NOT_CONFIGURED" };
  try {
    const s = await engineCall(c, "GET", "/sync/status", void 0, 1e4);
    return { connected: true, ...s };
  } catch (e) {
    return { connected: false, reason: e.code ?? "ERROR", error: e.message };
  }
}
const snapshotHash = hash;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  EngineError,
  engineCall,
  engineReady,
  engineStatus,
  pushSecrets,
  snapshotHash
});
