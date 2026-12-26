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
var connections_exports = {};
__export(connections_exports, {
  SECRET_FIELDS: () => SECRET_FIELDS,
  engineSecrets: () => engineSecrets,
  loadConnections: () => loadConnections,
  publicConnections: () => publicConnections,
  randomKey: () => randomKey,
  saveConnections: () => saveConnections,
  secret: () => secret,
  setSecret: () => setSecret,
  validEngineUrl: () => validEngineUrl
});
module.exports = __toCommonJS(connections_exports);
var import_node_crypto = require("node:crypto");
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_secrets = require("../../lib/secrets");
var import_env = require("../../config/env");
const KEY = "growth.connections";
const sealed = import_zod.z.object({ v: import_zod.z.literal(1), iv: import_zod.z.string(), tag: import_zod.z.string(), data: import_zod.z.string() });
const SECRET_FIELDS = ["syncSecret", "anthropicKey", "metaAppSecret", "metaVerifyToken", "waToken", "pageToken", "elevenlabsKey", "voiceToolSecret", "voiceWebhookSecret"];
const stored = import_zod.z.object({
  engineUrl: import_zod.z.string().default(""),
  metaAppId: import_zod.z.string().default(""),
  waPhoneNumberId: import_zod.z.string().default(""),
  pageId: import_zod.z.string().default(""),
  igAccountId: import_zod.z.string().default(""),
  graphVersion: import_zod.z.string().default("v24.0"),
  secrets: import_zod.z.record(import_zod.z.string(), sealed).default({}),
  /** Last 4 characters of each key, to recognise which one is stored. */
  hints: import_zod.z.record(import_zod.z.string(), import_zod.z.string()).default({}),
  updatedAt: import_zod.z.string().nullable().default(null),
  /** Fingerprint of the keys last pushed to the engine (to push again only after a change). */
  pushedHash: import_zod.z.string().nullable().default(null)
});
async function loadConnections(db = import_prisma.prisma) {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const p = stored.safeParse(row?.value ?? {});
  return p.success ? p.data : stored.parse({});
}
async function saveConnections(db, value, userId) {
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedBy: userId }, update: { value, updatedBy: userId } });
}
function secret(c, f) {
  return (0, import_secrets.unseal)(c.secrets[f]);
}
function setSecret(c, f, value) {
  if (value) {
    c.secrets[f] = (0, import_secrets.seal)(value);
    c.hints[f] = value.length > 8 ? `\u2026${value.slice(-4)}` : "\u2022\u2022\u2022\u2022";
  } else {
    delete c.secrets[f];
    delete c.hints[f];
  }
}
function engineSecrets(c) {
  return {
    anthropicKey: secret(c, "anthropicKey"),
    metaAppSecret: secret(c, "metaAppSecret"),
    metaVerifyToken: secret(c, "metaVerifyToken"),
    metaAppId: c.metaAppId || null,
    waToken: secret(c, "waToken"),
    waPhoneNumberId: c.waPhoneNumberId || null,
    pageId: c.pageId || null,
    pageToken: secret(c, "pageToken"),
    igAccountId: c.igAccountId || null,
    elevenlabsKey: secret(c, "elevenlabsKey"),
    voiceToolSecret: secret(c, "voiceToolSecret"),
    voiceWebhookSecret: secret(c, "voiceWebhookSecret"),
    graphVersion: c.graphVersion || null
  };
}
const randomKey = () => (0, import_node_crypto.randomBytes)(24).toString("base64url");
function validEngineUrl(u) {
  try {
    const url = new URL(u);
    if (url.protocol === "https:") return true;
    return !import_env.isProd && url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
  } catch {
    return false;
  }
}
function publicConnections(c) {
  return {
    engineUrl: c.engineUrl,
    metaAppId: c.metaAppId,
    waPhoneNumberId: c.waPhoneNumberId,
    pageId: c.pageId,
    igAccountId: c.igAccountId,
    graphVersion: c.graphVersion,
    keys: Object.fromEntries(SECRET_FIELDS.map((f) => [f, { set: Boolean(c.secrets[f]), hint: c.hints[f] ?? null, readable: c.secrets[f] ? secret(c, f) !== null : null }])),
    updatedAt: c.updatedAt
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SECRET_FIELDS,
  engineSecrets,
  loadConnections,
  publicConnections,
  randomKey,
  saveConnections,
  secret,
  setSecret,
  validEngineUrl
});
