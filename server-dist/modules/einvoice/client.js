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
var client_exports = {};
__export(client_exports, {
  classify: () => classify,
  postInvoice: () => postInvoice
});
module.exports = __toCommonJS(client_exports);
const str = (v) => typeof v === "string" && v.trim() ? v.trim() : null;
function classify(httpStatus, body, networkError, durationMs) {
  const b = body && typeof body === "object" ? body : {};
  const einvStatus = str(b.EINV_STATUS)?.toUpperCase() ?? null;
  const base = {
    httpStatus,
    einvStatus,
    durationMs,
    qr: str(b.EINV_QR),
    signedInvoice: str(b.EINV_SINGED_INVOICE),
    einvNum: str(b.EINV_NUM),
    einvUuid: str(b.EINV_INV_UUID),
    errors: b.EINV_RESULTS ? { status: b.EINV_RESULTS.status ?? null, errors: b.EINV_RESULTS.ERRORS ?? [], warnings: b.EINV_RESULTS.WARNINGS ?? [] } : null
  };
  if (networkError) return { ...base, outcome: "UNKNOWN", message: `\u062A\u0639\u0630\u0631 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 (${networkError}). \u0633\u062A\u064F\u0639\u0627\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0628\u0646\u0641\u0633 \u0631\u0642\u0645 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629` };
  if (einvStatus === "SUBMITTED" || einvStatus === "ALREADY_SUBMITTED") {
    if (base.qr) return { ...base, outcome: "SUBMITTED", message: null };
    return { ...base, outcome: "UNKNOWN", message: "\u0631\u062F \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0644\u0627 \u064A\u062D\u062A\u0648\u064A \u0631\u0645\u0632 QR. \u0633\u062A\u064F\u0639\u0627\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0628\u0646\u0641\u0633 \u0631\u0642\u0645 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0644\u0627\u0633\u062A\u0631\u062C\u0627\u0639\u0647" };
  }
  const errs = (b.EINV_RESULTS?.ERRORS ?? []).map((e) => str(e?.EINV_MESSAGE) ?? str(e?.EINV_CODE)).filter(Boolean);
  if (einvStatus === "NOT_SUBMITTED" || httpStatus === 400) {
    return { ...base, outcome: "REJECTED", message: `\u0631\u0641\u0636 \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629${errs.length ? `: ${errs.join(" \u2014 ")}` : ""}` };
  }
  if (httpStatus === 403) return { ...base, outcome: "FAILED", message: "\u0631\u0642\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 (Client ID) \u0623\u0648 \u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0633\u0631\u064A (Secret Key) \u063A\u064A\u0631 \u0635\u062D\u064A\u062D" };
  if (httpStatus === 500) {
    return { ...base, outcome: "FAILED", message: "\u0631\u0641\u0636 \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0637\u0644\u0628 (500): \u063A\u0627\u0644\u0628\u0627\u064B \u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0636\u0631\u064A\u0628\u064A \u0623\u0648 \u062A\u0633\u0644\u0633\u0644 \u0645\u0635\u062F\u0631 \u0627\u0644\u062F\u062E\u0644\u060C \u0648\u0623\u062D\u064A\u0627\u0646\u0627\u064B \u0641\u064A \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0631\u0628\u0637 \u0623\u0648 \u0646\u0633\u0628\u0629 \u0627\u0644\u0636\u0631\u064A\u0628\u0629" };
  }
  if (httpStatus === 504 || httpStatus === 502 || httpStatus === 503) {
    return { ...base, outcome: "UNKNOWN", message: `\u0644\u0645 \u064A\u0635\u0644 \u0631\u062F \u0645\u0646 \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 (${httpStatus}). \u0633\u062A\u064F\u0639\u0627\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0628\u0646\u0641\u0633 \u0631\u0642\u0645 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629` };
  }
  if (httpStatus === 200) return { ...base, outcome: "UNKNOWN", message: "\u0631\u062F \u063A\u064A\u0631 \u0645\u0641\u0647\u0648\u0645 \u0645\u0646 \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629. \u0633\u062A\u064F\u0639\u0627\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0628\u0646\u0641\u0633 \u0631\u0642\u0645 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629" };
  if (httpStatus && httpStatus >= 400 && httpStatus < 500) return { ...base, outcome: "FAILED", message: `\u0631\u0641\u0636 \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 \u0627\u0644\u0637\u0644\u0628 (${httpStatus})${errs.length ? `: ${errs.join(" \u2014 ")}` : ""}` };
  return { ...base, outcome: "UNKNOWN", message: `\u0631\u062F \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639 \u0645\u0646 \u0646\u0638\u0627\u0645 \u0627\u0644\u0641\u0648\u062A\u0631\u0629 (${httpStatus ?? "\u2014"}). \u0633\u062A\u064F\u0639\u0627\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0628\u0646\u0641\u0633 \u0631\u0642\u0645 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629` };
}
async function postInvoice(url, creds, xml, timeoutMs) {
  const started = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Client-Id": creds.clientId, "Secret-Key": creds.secretKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ invoice: Buffer.from(xml, "utf8").toString("base64") }),
      signal: ctl.signal
    });
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return classify(res.status, body, null, Date.now() - started);
  } catch (e) {
    const name = e?.name;
    return classify(null, null, name === "AbortError" ? "\u0627\u0646\u062A\u0647\u062A \u0645\u0647\u0644\u0629 \u0627\u0644\u0627\u0646\u062A\u0638\u0627\u0631" : "\u0627\u0646\u0642\u0637\u0627\u0639 \u0627\u0644\u0627\u062A\u0635\u0627\u0644", Date.now() - started);
  } finally {
    clearTimeout(timer);
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  classify,
  postInvoice
});
