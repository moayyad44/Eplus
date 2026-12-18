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
var app_exports = {};
__export(app_exports, {
  createApp: () => createApp
});
module.exports = __toCommonJS(app_exports);
var import_node_path = __toESM(require("node:path"));
var import_node_fs = __toESM(require("node:fs"));
var import_compression = __toESM(require("compression"));
var import_express = __toESM(require("express"));
var import_helmet = __toESM(require("helmet"));
var import_cors = __toESM(require("cors"));
var import_cookie_parser = __toESM(require("cookie-parser"));
var import_express_rate_limit = __toESM(require("express-rate-limit"));
var import_env = require("./config/env");
var import_auth = require("./middleware/auth");
var import_error = require("./middleware/error");
var import_prisma = require("./lib/prisma");
var import_settings = require("./lib/settings");
var import_storage = require("./lib/storage");
var import_routes = require("./modules/auth/routes");
var import_routes2 = require("./modules/users/routes");
var import_routes3 = require("./modules/roles/routes");
var import_routes4 = require("./modules/settings/routes");
var import_routes5 = require("./modules/patients/routes");
var import_routes6 = require("./modules/visits/routes");
var import_routes7 = require("./modules/clinical/routes");
var import_routes8 = require("./modules/lab/routes");
var import_routes9 = require("./modules/appointments/routes");
var import_routes10 = require("./modules/attachments/routes");
var import_routes11 = require("./modules/billing/routes");
var import_cashier = require("./modules/billing/cashier");
var import_routes12 = require("./modules/accounting/routes");
var import_routes13 = require("./modules/growth/routes");
var import_routes14 = require("./modules/whatsapp/routes");
var import_routes15 = require("./modules/expenses/routes");
var import_routes16 = require("./modules/inventory/routes");
var import_warehouses = require("./modules/inventory/warehouses");
var import_suppliers = require("./modules/inventory/suppliers");
var import_routes17 = require("./modules/staff/routes");
var import_routes18 = require("./modules/dashboard/routes");
var import_routes19 = require("./modules/reports/routes");
var import_routes20 = require("./modules/system/routes");
var import_backups = require("./modules/system/backups");
var import_routes21 = require("./modules/insurance/routes");
var import_routes22 = require("./modules/einvoice/routes");
var import_routes23 = require("./modules/ecoin/routes");
var import_routes24 = require("./modules/shiftx/routes");
var import_claimRoutes = require("./modules/insurance/claimRoutes");
function createApp() {
  const app = (0, import_express.default)();
  app.disable("x-powered-by");
  if (import_env.env.TRUST_PROXY) app.set("trust proxy", import_env.env.TRUST_PROXY);
  const securityHeaders = (https) => (0, import_helmet.default)({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameSrc: ["'self'", "blob:"],
        objectSrc: ["'self'", "blob:"],
        upgradeInsecureRequests: https ? [] : null
      }
    },
    // Only the domain itself: an IP address or other host names on the network are unaffected.
    hsts: https ? { maxAge: 31536e3, includeSubDomains: false } : false,
    // Browsers ignore (and warn about) these on plain-http origins such as a clinic LAN.
    crossOriginOpenerPolicy: https ? void 0 : false,
    originAgentCluster: https
  });
  const httpsHeaders = securityHeaders(true);
  const httpHeaders = securityHeaders(false);
  app.use((req, res, next) => ((0, import_env.isSecureRequest)(req) ? httpsHeaders : httpHeaders)(req, res, next));
  if (import_env.env.CORS_ORIGIN) app.use((0, import_cors.default)({ origin: import_env.env.CORS_ORIGIN.split(","), credentials: true }));
  app.use((0, import_compression.default)());
  app.use(import_express.default.json({ limit: "1mb" }));
  app.use((0, import_cookie_parser.default)());
  app.use("/api", (0, import_express_rate_limit.default)({ windowMs: 6e4, limit: import_env.env.NODE_ENV === "test" ? 1e5 : 600, standardHeaders: "draft-7", legacyHeaders: false }));
  const api = (0, import_express.Router)();
  api.get("/health", async (_req, res) => {
    await import_prisma.prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, time: (/* @__PURE__ */ new Date()).toISOString() });
  });
  api.get("/public/clinic", async (_req, res, next) => {
    try {
      const c = await (0, import_settings.getSetting)("clinic");
      res.json({ name: c.name, nameEn: c.nameEn, hasLogo: !!c.logoKey });
    } catch (e) {
      next(e);
    }
  });
  api.get("/public/logo", async (_req, res, next) => {
    try {
      const c = await (0, import_settings.getSetting)("clinic");
      if (!c.logoKey) return res.status(404).end();
      const att = await import_prisma.prisma.attachment.findUnique({ where: { storageKey: c.logoKey } });
      if (!att || !await import_storage.storage.exists(att.storageKey)) return res.status(404).end();
      res.setHeader("Content-Type", att.mimeType);
      res.setHeader("Cache-Control", "public, max-age=300");
      import_storage.storage.stream(att.storageKey).pipe(res);
    } catch (e) {
      next(e);
    }
  });
  api.use("/auth", import_routes.authRouter);
  api.use(import_auth.authenticate);
  api.use("/users", import_routes2.usersRouter);
  api.use("/roles", import_routes3.rolesRouter);
  api.use("/settings", import_routes4.settingsRouter);
  api.use("/patients", import_routes5.patientsRouter);
  api.use("/whatsapp", import_routes14.whatsappRouter);
  api.use("/visits", import_routes6.visitsRouter);
  api.use("/", import_routes7.clinicalRouter);
  api.use("/lab", import_routes8.labRouter);
  api.use("/appointments", import_routes9.appointmentsRouter);
  api.use("/attachments", import_routes10.attachmentsRouter);
  api.use("/billing", import_routes11.billingRouter);
  api.use("/einvoice", import_routes22.einvoiceRouter);
  api.use("/ecoin", import_routes23.ecoinRouter);
  api.use("/shifts", import_routes24.shiftsRouter);
  api.use("/cashier", import_cashier.cashierRouter);
  api.use("/accounting", import_routes12.accountingRouter);
  api.use("/growth", import_routes13.growthRouter);
  api.use("/expenses", import_routes15.expensesRouter);
  api.use("/inventory", import_warehouses.warehousesRouter);
  api.use("/inventory", import_routes16.inventoryRouter);
  api.use("/suppliers", import_suppliers.suppliersRouter);
  api.use("/purchases", import_suppliers.purchasesRouter);
  api.use("/staff", import_routes17.staffRouter);
  api.use("/dashboard", import_routes18.dashboardRouter);
  api.use("/reports", import_routes19.reportsRouter);
  api.use("/notifications", import_routes20.notificationsRouter);
  api.use("/audit-logs", import_routes20.auditRouter);
  api.use("/search", import_routes20.searchRouter);
  api.use("/backups", import_backups.backupsRouter);
  api.use("/insurance/claims", import_claimRoutes.claimsRouter);
  api.use("/insurance/payments", import_claimRoutes.insurancePaymentsRouter);
  api.use("/insurance/reports", import_claimRoutes.insuranceReportsRouter);
  api.use("/insurance", import_routes21.insuranceRouter);
  api.use((_req, res) => res.status(404).json({ error: { code: "NOT_FOUND", message: "\u0627\u0644\u0645\u0633\u0627\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" } }));
  app.use("/api", api);
  const webDist = import_node_path.default.resolve(import_env.env.WEB_DIST ?? import_node_path.default.join(__dirname, "../../web/dist"));
  if (import_node_fs.default.existsSync(import_node_path.default.join(webDist, "index.html"))) {
    app.use(import_express.default.static(webDist, {
      index: false,
      maxAge: "7d",
      setHeaders: (res, p) => {
        if (p.endsWith(".html")) res.setHeader("Cache-Control", "no-cache");
        else if (p.includes(`${import_node_path.default.sep}assets${import_node_path.default.sep}`)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    }));
    app.get("*", (_req, res) => res.sendFile(import_node_path.default.join(webDist, "index.html"), { headers: { "Cache-Control": "no-cache" } }));
  }
  app.use(import_error.errorHandler);
  return app;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  createApp
});
