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
var routes_exports = {};
__export(routes_exports, {
  authRouter: () => authRouter,
  loadMe: () => loadMe,
  passwordSchema: () => passwordSchema
});
module.exports = __toCommonJS(routes_exports);
var import_express = require("express");
var import_bcryptjs = __toESM(require("bcryptjs"));
var import_express_rate_limit = __toESM(require("express-rate-limit"));
var import_zod = require("zod");
var import_prisma = require("../../lib/prisma");
var import_http = require("../../lib/http");
var import_validate = require("../../lib/validate");
var import_errors = require("../../lib/errors");
var import_audit = require("../../lib/audit");
var import_env = require("../../config/env");
var import_tokens = require("../../auth/tokens");
var import_access = require("../../auth/access");
var import_auth = require("../../middleware/auth");
var import_settings = require("../../lib/settings");
const passwordSchema = import_zod.z.string().min(8, "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 8 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644").max(128).regex(/[A-Za-z]/, "\u064A\u062C\u0628 \u0623\u0646 \u062A\u062D\u062A\u0648\u064A \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u0639\u0644\u0649 \u062D\u0631\u0641").regex(/[0-9]/, "\u064A\u062C\u0628 \u0623\u0646 \u062A\u062D\u062A\u0648\u064A \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u0639\u0644\u0649 \u0631\u0642\u0645");
const MAX_FAILED = 5;
const DUMMY_HASH = import_bcryptjs.default.hashSync("timing-equalisation", 12);
const LOCK_MINUTES = 15;
const cookieBase = (res) => ({ httpOnly: true, secure: (0, import_env.isSecureRequest)(res.req), sameSite: "strict" });
function setAuthCookies(res, access, refresh) {
  res.cookie(import_auth.ACCESS_COOKIE, access, { ...cookieBase(res), path: "/api", maxAge: import_env.env.ACCESS_TOKEN_TTL_MIN * 6e4 });
  res.cookie(import_auth.REFRESH_COOKIE, refresh, { ...cookieBase(res), path: "/api/auth", maxAge: import_env.env.REFRESH_TOKEN_TTL_DAYS * 864e5 });
}
function clearAuthCookies(res) {
  res.clearCookie(import_auth.ACCESS_COOKIE, { ...cookieBase(res), path: "/api" });
  res.clearCookie(import_auth.REFRESH_COOKIE, { ...cookieBase(res), path: "/api/auth" });
}
async function loadMe(userId) {
  const user = await import_prisma.prisma.user.findUnique({
    where: { id: userId },
    include: { role: { include: { permissions: true } }, permissionOverrides: true }
  });
  if (!user) throw (0, import_errors.notFound)();
  const [clinic, financial] = await Promise.all([(0, import_settings.getSetting)("clinic"), (0, import_settings.getSetting)("financial")]);
  return {
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      phone: user.phone,
      email: user.email,
      staffType: user.staffType,
      specialty: user.specialty,
      role: { id: user.role.id, key: user.role.key, name: user.role.name },
      mustChangePassword: user.mustChangePassword,
      lastLoginAt: user.lastLoginAt
    },
    permissions: [...(0, import_access.effectivePermissions)(user.role, user.permissionOverrides)],
    clinic: { name: clinic.name, nameEn: clinic.nameEn, logoKey: clinic.logoKey, phone: clinic.phone, address: clinic.address },
    currency: { code: financial.currency, symbol: financial.currencySymbol, decimals: financial.decimals },
    dateFormat: financial.dateFormat
  };
}
const loginLimiter = (0, import_express_rate_limit.default)({
  windowMs: 15 * 6e4,
  limit: import_env.env.NODE_ENV === "test" ? 1e3 : 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMIT", message: "\u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0643\u062B\u064A\u0631\u0629\u060C \u064A\u0631\u062C\u0649 \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629 \u0644\u0627\u062D\u0642\u0627\u064B" } }
});
const authRouter = (0, import_express.Router)();
authRouter.post(
  "/login",
  loginLimiter,
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ username: import_zod.z.string().trim().min(1).max(60), password: import_zod.z.string().min(1).max(200) }), req.body);
    const info = (0, import_auth.clientInfo)(req);
    const user = await import_prisma.prisma.user.findUnique({ where: { username: body.username.toLowerCase() } });
    const invalid = new import_errors.AppError(401, "INVALID_CREDENTIALS", "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629");
    if (!user || user.deletedAt) {
      await import_bcryptjs.default.compare(body.password, DUMMY_HASH);
      throw invalid;
    }
    if (user.lockedUntil && user.lockedUntil > /* @__PURE__ */ new Date()) {
      throw new import_errors.AppError(423, "LOCKED", "\u062A\u0645 \u0642\u0641\u0644 \u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0624\u0642\u062A\u0627\u064B \u0628\u0633\u0628\u0628 \u0645\u062D\u0627\u0648\u0644\u0627\u062A \u062F\u062E\u0648\u0644 \u0641\u0627\u0634\u0644\u0629\u060C \u062D\u0627\u0648\u0644 \u0644\u0627\u062D\u0642\u0627\u064B");
    }
    const ok = await import_bcryptjs.default.compare(body.password, user.passwordHash);
    if (!ok) {
      const failed = user.failedLoginCount + 1;
      await import_prisma.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failed >= MAX_FAILED ? 0 : failed,
          lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 6e4) : null
        }
      });
      await (0, import_audit.audit)(import_prisma.prisma, { userId: user.id, userName: user.fullName, ...info }, { action: "auth.login_failed", entityType: "user", entityId: user.id });
      throw invalid;
    }
    if (!user.isActive || !user.loginEnabled) throw new import_errors.AppError(403, "INACTIVE", "\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0641\u0639\u0644\u060C \u0631\u0627\u062C\u0639 \u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645");
    const refresh = (0, import_tokens.newRefreshToken)();
    const session = await import_prisma.prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: (0, import_tokens.hashToken)(refresh),
        ip: info.ip,
        userAgent: info.userAgent,
        expiresAt: new Date(Date.now() + import_env.env.REFRESH_TOKEN_TTL_DAYS * 864e5)
      }
    });
    await import_prisma.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: /* @__PURE__ */ new Date(), failedLoginCount: 0, lockedUntil: null } });
    await (0, import_audit.audit)(import_prisma.prisma, { userId: user.id, userName: user.fullName, ...info }, { action: "auth.login", entityType: "user", entityId: user.id });
    const access = (0, import_tokens.signAccessToken)({ sub: user.id, sid: session.id });
    setAuthCookies(res, access, refresh);
    res.json({ ...await loadMe(user.id), ...req.body?.tokenInBody ? { accessToken: access, refreshToken: refresh } : {} });
  })
);
authRouter.post(
  "/refresh",
  (0, import_http.ah)(async (req, res) => {
    const token = req.cookies?.[import_auth.REFRESH_COOKIE] ?? req.body?.refreshToken;
    if (!token) throw (0, import_errors.unauthorized)();
    const session = await import_prisma.prisma.session.findUnique({ where: { refreshTokenHash: (0, import_tokens.hashToken)(token) }, include: { user: true } });
    if (!session || session.revokedAt || session.expiresAt < /* @__PURE__ */ new Date()) {
      clearAuthCookies(res);
      throw (0, import_errors.unauthorized)("\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u062C\u0644\u0633\u0629");
    }
    if (!session.user.isActive || !session.user.loginEnabled || session.user.deletedAt) {
      await import_prisma.prisma.session.update({ where: { id: session.id }, data: { revokedAt: /* @__PURE__ */ new Date() } });
      clearAuthCookies(res);
      throw (0, import_errors.unauthorized)("\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0641\u0639\u0644");
    }
    const refresh = (0, import_tokens.newRefreshToken)();
    await import_prisma.prisma.session.update({
      where: { id: session.id },
      data: { refreshTokenHash: (0, import_tokens.hashToken)(refresh), lastUsedAt: /* @__PURE__ */ new Date() }
    });
    const access = (0, import_tokens.signAccessToken)({ sub: session.userId, sid: session.id });
    setAuthCookies(res, access, refresh);
    res.json({ ok: true, ...req.body?.refreshToken ? { accessToken: access, refreshToken: refresh } : {} });
  })
);
authRouter.post(
  "/logout",
  (0, import_http.ah)(async (req, res) => {
    const token = req.cookies?.[import_auth.REFRESH_COOKIE];
    if (token) {
      await import_prisma.prisma.session.updateMany({ where: { refreshTokenHash: (0, import_tokens.hashToken)(token), revokedAt: null }, data: { revokedAt: /* @__PURE__ */ new Date() } });
    }
    clearAuthCookies(res);
    res.json({ ok: true });
  })
);
authRouter.get("/session", (req, res, next) => {
  const hasAccess = !!req.cookies?.[import_auth.ACCESS_COOKIE] || req.headers.authorization?.startsWith("Bearer ");
  if (!hasAccess) return res.json(req.cookies?.[import_auth.REFRESH_COOKIE] ? { needsRefresh: true } : null);
  (0, import_auth.authenticate)(req, res, (err) => {
    if (err) return next(err);
    loadMe(req.ctx.userId).then((me) => res.json(me), next);
  });
});
authRouter.get(
  "/me",
  import_auth.authenticate,
  (0, import_http.ah)(async (req, res) => {
    res.json(await loadMe(req.ctx.userId));
  })
);
const prefKey = import_zod.z.string().regex(/^[a-z0-9.-]{1,40}$/);
authRouter.get(
  "/prefs/:key",
  import_auth.authenticate,
  (0, import_http.ah)(async (req, res) => {
    const key = (0, import_validate.parse)(prefKey, req.params.key);
    const u = await import_prisma.prisma.user.findUniqueOrThrow({ where: { id: req.ctx.userId }, select: { uiPrefs: true } });
    res.json({ value: u.uiPrefs[key] ?? null });
  })
);
authRouter.put(
  "/prefs/:key",
  import_auth.authenticate,
  (0, import_http.ah)(async (req, res) => {
    const key = (0, import_validate.parse)(prefKey, req.params.key);
    const { value } = (0, import_validate.parse)(import_zod.z.object({ value: import_zod.z.unknown() }), req.body);
    if (JSON.stringify(value ?? null).length > 5e3) throw (0, import_errors.badRequest)("\u0627\u0644\u0642\u064A\u0645\u0629 \u0643\u0628\u064A\u0631\u0629");
    await import_prisma.prisma.$transaction(async (tx) => {
      const u = await tx.user.findUniqueOrThrow({ where: { id: req.ctx.userId }, select: { uiPrefs: true } });
      const prefs = { ...u.uiPrefs };
      if (value === null || value === void 0) delete prefs[key];
      else prefs[key] = value;
      await tx.user.update({ where: { id: req.ctx.userId }, data: { uiPrefs: prefs } });
    });
    res.json({ value: value ?? null });
  })
);
authRouter.post(
  "/change-password",
  import_auth.authenticate,
  (0, import_http.ah)(async (req, res) => {
    const body = (0, import_validate.parse)(import_zod.z.object({ currentPassword: import_zod.z.string().min(1), newPassword: passwordSchema }), req.body);
    const user = await import_prisma.prisma.user.findUniqueOrThrow({ where: { id: req.ctx.userId } });
    if (!await import_bcryptjs.default.compare(body.currentPassword, user.passwordHash)) throw (0, import_errors.badRequest)("\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629");
    await import_prisma.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: await import_bcryptjs.default.hash(body.newPassword, 12), mustChangePassword: false } });
      await tx.session.updateMany({ where: { userId: user.id, id: { not: req.ctx.sessionId }, revokedAt: null }, data: { revokedAt: /* @__PURE__ */ new Date() } });
      await (0, import_audit.audit)(tx, req.ctx, { action: "auth.password_changed", entityType: "user", entityId: user.id });
    });
    res.json({ ok: true });
  })
);
authRouter.get(
  "/sessions",
  import_auth.authenticate,
  (0, import_http.ah)(async (req, res) => {
    const sessions = await import_prisma.prisma.session.findMany({
      where: { userId: req.ctx.userId, revokedAt: null, expiresAt: { gt: /* @__PURE__ */ new Date() } },
      select: { id: true, ip: true, userAgent: true, createdAt: true, lastUsedAt: true },
      orderBy: { lastUsedAt: "desc" }
    });
    res.json(sessions.map((s) => ({ ...s, current: s.id === req.ctx.sessionId })));
  })
);
authRouter.delete(
  "/sessions/:id",
  import_auth.authenticate,
  (0, import_http.ah)(async (req, res) => {
    await import_prisma.prisma.session.updateMany({ where: { id: req.params.id, userId: req.ctx.userId }, data: { revokedAt: /* @__PURE__ */ new Date() } });
    res.json({ ok: true });
  })
);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  authRouter,
  loadMe,
  passwordSchema
});
