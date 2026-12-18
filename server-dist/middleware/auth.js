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
var auth_exports = {};
__export(auth_exports, {
  ACCESS_COOKIE: () => ACCESS_COOKIE,
  REFRESH_COOKIE: () => REFRESH_COOKIE,
  authenticate: () => authenticate,
  clientInfo: () => clientInfo,
  requireAnyPerm: () => requireAnyPerm,
  requirePerm: () => requirePerm,
  requireStaff: () => requireStaff
});
module.exports = __toCommonJS(auth_exports);
var import_prisma = require("../lib/prisma");
var import_errors = require("../lib/errors");
var import_tokens = require("../auth/tokens");
var import_access = require("../auth/access");
const ACCESS_COOKIE = "ep_at";
const REFRESH_COOKIE = "ep_rt";
const clientInfo = (req) => ({
  ip: (req.ip || req.socket.remoteAddress || "").replace("::ffff:", ""),
  userAgent: (req.headers["user-agent"] || "").slice(0, 300)
});
async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization;
    const bearer = header?.startsWith("Bearer ") ? header.slice(7) : void 0;
    const token = bearer ?? req.cookies?.[ACCESS_COOKIE];
    if (!token) throw (0, import_errors.unauthorized)();
    if (!bearer && !["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers["x-requested-with"] !== "EmergencyPlus") {
      throw (0, import_errors.forbidden)("\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
    }
    let claims;
    try {
      claims = (0, import_tokens.verifyAccessToken)(token);
    } catch {
      throw (0, import_errors.unauthorized)("\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u062C\u0644\u0633\u0629");
    }
    const session = await import_prisma.prisma.session.findUnique({
      where: { id: claims.sid },
      include: {
        user: { include: { role: { include: { permissions: true } }, permissionOverrides: true } }
      }
    });
    const user = session?.user;
    if (!session || session.revokedAt || session.expiresAt < /* @__PURE__ */ new Date() || !user || user.id !== claims.sub) {
      throw (0, import_errors.unauthorized)("\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u062C\u0644\u0633\u0629");
    }
    if (!user.isActive || !user.loginEnabled || user.deletedAt) throw (0, import_errors.unauthorized)("\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0641\u0639\u0644");
    const { ip, userAgent } = clientInfo(req);
    req.ctx = {
      userId: user.id,
      userName: user.fullName,
      username: user.username,
      roleKey: user.role.key,
      staffType: user.staffType,
      branchId: user.branchId,
      sessionId: session.id,
      perms: (0, import_access.effectivePermissions)(user.role, user.permissionOverrides),
      ip,
      userAgent
    };
    if (Date.now() - session.lastUsedAt.getTime() > 5 * 6e4) {
      import_prisma.prisma.session.update({ where: { id: session.id }, data: { lastUsedAt: /* @__PURE__ */ new Date() } }).catch(() => void 0);
    }
    next();
  } catch (e) {
    next(e);
  }
}
const requirePerm = (...perms) => (req, _res, next) => {
  if (!req.ctx) return next((0, import_errors.unauthorized)());
  for (const p of perms) if (!req.ctx.perms.has(p)) return next((0, import_errors.forbidden)());
  next();
};
const requireStaff = (req, _res, next) => {
  if (!req.ctx) return next((0, import_errors.unauthorized)());
  if (!req.ctx.perms.size) return next((0, import_errors.forbidden)());
  next();
};
const requireAnyPerm = (...perms) => (req, _res, next) => {
  if (!req.ctx) return next((0, import_errors.unauthorized)());
  if (!perms.some((p) => req.ctx.perms.has(p))) return next((0, import_errors.forbidden)());
  next();
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  authenticate,
  clientInfo,
  requireAnyPerm,
  requirePerm,
  requireStaff
});
