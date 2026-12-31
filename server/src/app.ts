import path from 'node:path';
import fs from 'node:fs';
import compression from 'compression';
import express, { Router } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env, isSecureRequest } from './config/env';
import { authenticate } from './middleware/auth';
import { errorHandler } from './middleware/error';
import { prisma } from './lib/prisma';
import { getSetting } from './lib/settings';
import { storage } from './lib/storage';
import { authRouter } from './modules/auth/routes';
import { usersRouter } from './modules/users/routes';
import { rolesRouter } from './modules/roles/routes';
import { settingsRouter } from './modules/settings/routes';
import { patientsRouter } from './modules/patients/routes';
import { visitsRouter } from './modules/visits/routes';
import { clinicalRouter } from './modules/clinical/routes';
import { labRouter } from './modules/lab/routes';
import { appointmentsRouter } from './modules/appointments/routes';
import { attachmentsRouter } from './modules/attachments/routes';
import { billingRouter } from './modules/billing/routes';
import { cashierRouter } from './modules/billing/cashier';
import { accountingRouter } from './modules/accounting/routes';
import { growthRouter } from './modules/growth/routes';
import { whatsappRouter } from './modules/whatsapp/routes';
import { expensesRouter } from './modules/expenses/routes';
import { inventoryRouter } from './modules/inventory/routes';
import { warehousesRouter } from './modules/inventory/warehouses';
import { purchasesRouter, suppliersRouter } from './modules/inventory/suppliers';
import { staffRouter } from './modules/staff/routes';
import { dashboardRouter } from './modules/dashboard/routes';
import { reportsRouter } from './modules/reports/routes';
import { auditRouter, notificationsRouter, searchRouter } from './modules/system/routes';
import { backupsRouter } from './modules/system/backups';
import { insuranceRouter } from './modules/insurance/routes';
import { einvoiceRouter } from './modules/einvoice/routes';
import { ecoinRouter } from './modules/ecoin/routes';
import { shiftsRouter } from './modules/shiftx/routes';
import { claimsRouter, insurancePaymentsRouter, insuranceReportsRouter } from './modules/insurance/claimRoutes';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);

  // Security headers per request: HTTPS (the domain, via the proxy) gets HSTS and upgrade-insecure-requests;
  // plain http on the clinic network (IP address) must not, or browsers would refuse to load the app there.
  const securityHeaders = (https: boolean) =>
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          scriptSrc: ["'self'"],
          connectSrc: ["'self'"],
          frameSrc: ["'self'", 'blob:'],
          objectSrc: ["'self'", 'blob:'],
          upgradeInsecureRequests: https ? [] : null,
        },
      },
      // Only the domain itself: an IP address or other host names on the network are unaffected.
      hsts: https ? { maxAge: 31_536_000, includeSubDomains: false } : false,
      // Browsers ignore (and warn about) these on plain-http origins such as a clinic LAN.
      crossOriginOpenerPolicy: https ? undefined : false,
      originAgentCluster: https,
    });
  const httpsHeaders = securityHeaders(true);
  const httpHeaders = securityHeaders(false);
  app.use((req, res, next) => (isSecureRequest(req) ? httpsHeaders : httpHeaders)(req, res, next));
  if (env.CORS_ORIGIN) app.use(cors({ origin: env.CORS_ORIGIN.split(','), credentials: true }));
  // gzip: pages and lists reach other devices (Wi-Fi, Tailscale) several times smaller.
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', rateLimit({ windowMs: 60_000, limit: env.NODE_ENV === 'test' ? 100_000 : 600, standardHeaders: 'draft-7', legacyHeaders: false }));

  const api = Router();
  api.get('/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, time: new Date().toISOString() });
  });
  // Public: clinic name & logo for the login page.
  api.get('/public/clinic', async (_req, res, next) => {
    try {
      const c = await getSetting('clinic');
      res.json({ name: c.name, nameEn: c.nameEn, hasLogo: !!c.logoKey });
    } catch (e) { next(e); }
  });
  api.get('/public/logo', async (_req, res, next) => {
    try {
      const c = await getSetting('clinic');
      if (!c.logoKey) return res.status(404).end();
      const att = await prisma.attachment.findUnique({ where: { storageKey: c.logoKey } });
      if (!att || !(await storage.exists(att.storageKey))) return res.status(404).end();
      res.setHeader('Content-Type', att.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=300');
      storage.stream(att.storageKey).pipe(res);
    } catch (e) { next(e); }
  });

  api.use('/auth', authRouter);
  api.use(authenticate); // everything below requires a valid session
  api.use('/users', usersRouter);
  api.use('/roles', rolesRouter);
  api.use('/settings', settingsRouter);
  api.use('/patients', patientsRouter);
  api.use('/whatsapp', whatsappRouter);
  api.use('/visits', visitsRouter);
  api.use('/', clinicalRouter);
  api.use('/lab', labRouter);
  api.use('/appointments', appointmentsRouter);
  api.use('/attachments', attachmentsRouter);
  api.use('/billing', billingRouter);
  api.use('/einvoice', einvoiceRouter);
  api.use('/ecoin', ecoinRouter);
  api.use('/shifts', shiftsRouter);
  api.use('/cashier', cashierRouter);
  api.use('/accounting', accountingRouter);
  api.use('/growth', growthRouter);
  api.use('/expenses', expensesRouter);
  api.use('/inventory', warehousesRouter);
  api.use('/inventory', inventoryRouter);
  api.use('/suppliers', suppliersRouter);
  api.use('/purchases', purchasesRouter);
  api.use('/staff', staffRouter);
  api.use('/dashboard', dashboardRouter);
  api.use('/reports', reportsRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/audit-logs', auditRouter);
  api.use('/search', searchRouter);
  api.use('/backups', backupsRouter);
  api.use('/insurance/claims', claimsRouter);
  api.use('/insurance/payments', insurancePaymentsRouter);
  api.use('/insurance/reports', insuranceReportsRouter);
  api.use('/insurance', insuranceRouter);
  api.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'المسار غير موجود' } }));

  app.use('/api', api);

  // Production: serve the built SPA from the same origin (keeps cookies SameSite=strict).
  const webDist = path.resolve(env.WEB_DIST ?? path.join(__dirname, '../../web/dist'));
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    // Built files carry a content hash in their name, so a device keeps them until an update changes them.
    app.use(express.static(webDist, {
      index: false, maxAge: '7d',
      setHeaders: (res, p) => {
        if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
        else if (p.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }));
    app.get('*', (_req, res) => res.sendFile(path.join(webDist, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }));
  }

  app.use(errorHandler);
  return app;
}
