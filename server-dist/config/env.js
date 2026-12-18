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
var env_exports = {};
__export(env_exports, {
  env: () => env,
  isProd: () => isProd,
  isSecureRequest: () => isSecureRequest
});
module.exports = __toCommonJS(env_exports);
var import_config = require("dotenv/config");
var import_zod = require("zod");
const schema = import_zod.z.object({
  NODE_ENV: import_zod.z.enum(["development", "production", "test"]).default("development"),
  PORT: import_zod.z.coerce.number().default(4e3),
  DATABASE_URL: import_zod.z.string().min(1),
  JWT_SECRET: import_zod.z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_TTL_MIN: import_zod.z.coerce.number().default(15),
  REFRESH_TOKEN_TTL_DAYS: import_zod.z.coerce.number().default(7),
  UPLOAD_DIR: import_zod.z.string().default("./uploads"),
  /** Folder shared with the backup container (docker-compose). Unset → backups are not managed by the app. */
  BACKUP_DIR: import_zod.z.string().optional(),
  MAX_UPLOAD_MB: import_zod.z.coerce.number().default(15),
  CORS_ORIGIN: import_zod.z.string().optional(),
  TZ: import_zod.z.string().default("Asia/Amman"),
  WEB_DIST: import_zod.z.string().optional(),
  /**
   * Which reverse proxy to trust for X-Forwarded-* headers: 0 = none, a hop count, or (safest) the proxy's own
   * address, e.g. the Caddy container's fixed IP — so a device calling the app directly cannot spoof them.
   */
  TRUST_PROXY: import_zod.z.string().default("0").transform((v) => /^\d+$/.test(v.trim()) ? Number(v) : v.trim()),
  /**
   * HTTPS-only cookies + HSTS. "auto" (default) decides per request: on for HTTPS through the proxy (the domain),
   * off for plain http on the clinic network (IP address), so both ways of reaching the app keep working.
   */
  SECURE_COOKIES: import_zod.z.enum(["true", "false", "auto"]).default("auto"),
  /**
   * Key that encrypts stored credentials (JoFotara Client ID / Secret Key). Unset → derived from JWT_SECRET.
   * Changing it (or JWT_SECRET when unset) means the credentials must be entered again in Settings.
   */
  SECRETS_KEY: import_zod.z.string().min(32).optional(),
  /**
   * JoFotara endpoint override, for a local mock only. The official endpoint is used only in production:
   * development and tests must point here, so no test invoice can ever reach the real national system.
   */
  JOFOTARA_API_URL: import_zod.z.string().url().optional(),
  /** Claude API override for a local mock (tests only; ignored in production, where the official API is used). */
  ANTHROPIC_BASE_URL: import_zod.z.string().url().optional(),
  DISABLE_JOBS: import_zod.z.enum(["true", "false", "1", "0"]).default("false").transform((v) => v === "true" || v === "1")
});
const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
if (parsed.data.NODE_ENV === "production" && parsed.data.JWT_SECRET.startsWith("dev-only")) {
  console.error("Refusing to start in production with the development JWT_SECRET.");
  process.exit(1);
}
process.env.TZ = parsed.data.TZ;
const env = parsed.data;
const isProd = env.NODE_ENV === "production";
const isSecureRequest = (req) => env.SECURE_COOKIES === "auto" ? req.secure : env.SECURE_COOKIES === "true";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  env,
  isProd,
  isSecureRequest
});
