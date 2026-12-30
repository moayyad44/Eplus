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
var config_exports = {};
__export(config_exports, {
  OFFICIAL_URL: () => OFFICIAL_URL,
  credentials: () => credentials,
  endpoint: () => endpoint,
  loadStored: () => loadStored,
  missing: () => missing,
  publicView: () => publicView,
  saveStored: () => saveStored,
  sealValue: () => sealValue
});
module.exports = __toCommonJS(config_exports);
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_env = require("../../config/env");
var import_secrets = require("../../lib/secrets");
const OFFICIAL_URL = "https://backend.jofotara.gov.jo/core/invoices/";
const KEY = "jofotara";
const sealed = import_zod.z.object({ v: import_zod.z.literal(1), iv: import_zod.z.string(), tag: import_zod.z.string(), data: import_zod.z.string() });
const stored = import_zod.z.object({
  enabled: import_zod.z.boolean().default(false),
  /** Seller tax number (الرقم الضريبي). */
  taxNumber: import_zod.z.string().default(""),
  /** Seller name exactly as registered at the Income and Sales Tax Department. */
  sellerName: import_zod.z.string().default(""),
  /** Income source sequence (تسلسل مصدر الدخل) chosen when linking the device. */
  incomeSourceSeq: import_zod.z.string().default(""),
  /**
   * Invoice form required by the registration of this income source at the national system: INCOME (not registered
   * in general sales tax → «فاتورة دخل» 011/021) or SALES (registered → «فاتورة مبيعات عامة» 012/022). A mismatch is
   * refused with "This user is not authorized to submit this type of invoice" (guide p. 101).
   */
  scheme: import_zod.z.enum(["INCOME", "SALES"]).default("SALES"),
  /** Category for 0% lines: Z = exempt (معفى), O = zero-rated (خاضع لنسبة الصفر). */
  zeroCategory: import_zod.z.enum(["Z", "O"]).default("Z"),
  timeoutSec: import_zod.z.number().int().min(5).max(120).default(30),
  clientIdEnc: sealed.nullable().default(null),
  secretKeyEnc: sealed.nullable().default(null),
  clientIdHint: import_zod.z.string().default(""),
  credentialsUpdatedAt: import_zod.z.string().nullable().default(null)
});
async function loadStored(db = import_prisma.prisma) {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const p = stored.safeParse(row?.value ?? {});
  return p.success ? p.data : stored.parse({});
}
async function saveStored(db, value, userId) {
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedBy: userId }, update: { value, updatedBy: userId } });
}
function endpoint() {
  if (import_env.env.JOFOTARA_API_URL) {
    const host = new URL(import_env.env.JOFOTARA_API_URL).hostname.toLowerCase();
    if (!import_env.isProd && (host === "jofotara.gov.jo" || host.endsWith(".jofotara.gov.jo"))) return null;
    return import_env.env.JOFOTARA_API_URL;
  }
  return import_env.isProd ? OFFICIAL_URL : null;
}
function missing(c) {
  const m = [];
  if (!/^\d{5,15}$/.test(c.taxNumber)) m.push("\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0636\u0631\u064A\u0628\u064A \u0644\u0644\u0639\u064A\u0627\u062F\u0629");
  if (!c.sellerName.trim()) m.push("\u0627\u0633\u0645 \u0627\u0644\u0628\u0627\u0626\u0639 \u0643\u0645\u0627 \u0647\u0648 \u0645\u0633\u062C\u0644 \u0641\u064A \u0627\u0644\u0636\u0631\u064A\u0628\u0629");
  if (!/^\d{1,20}$/.test(c.incomeSourceSeq)) m.push("\u062A\u0633\u0644\u0633\u0644 \u0645\u0635\u062F\u0631 \u0627\u0644\u062F\u062E\u0644");
  if (!c.clientIdEnc) m.push("\u0631\u0642\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 (Client ID)");
  if (!c.secretKeyEnc) m.push("\u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0633\u0631\u064A (Secret Key)");
  return m;
}
function credentials(c) {
  const clientId = (0, import_secrets.unseal)(c.clientIdEnc);
  const secretKey = (0, import_secrets.unseal)(c.secretKeyEnc);
  return clientId && secretKey ? { clientId, secretKey } : null;
}
const sealValue = import_secrets.seal;
function publicView(c) {
  const creds = credentials(c);
  return {
    enabled: c.enabled,
    taxNumber: c.taxNumber,
    sellerName: c.sellerName,
    incomeSourceSeq: c.incomeSourceSeq,
    scheme: c.scheme,
    zeroCategory: c.zeroCategory,
    timeoutSec: c.timeoutSec,
    hasClientId: !!c.clientIdEnc,
    hasSecretKey: !!c.secretKeyEnc,
    clientIdHint: c.clientIdHint,
    credentialsReadable: !c.clientIdEnc || !c.secretKeyEnc || !!creds,
    credentialsUpdatedAt: c.credentialsUpdatedAt,
    endpoint: endpoint(),
    official: endpoint() === OFFICIAL_URL,
    missing: missing(c)
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  OFFICIAL_URL,
  credentials,
  endpoint,
  loadStored,
  missing,
  publicView,
  saveStored,
  sealValue
});
