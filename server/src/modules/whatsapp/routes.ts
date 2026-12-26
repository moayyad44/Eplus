import { Router } from 'express';
import { z } from 'zod';
import { Prisma, WaMessageKind, WaMessageStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ah, pageQuery, paged, paginate } from '../../lib/http';
import { parse } from '../../lib/validate';
import { audit } from '../../lib/audit';
import { badRequest, notFound } from '../../lib/errors';
import { rangeFromQuery } from '../../lib/dates';
import { requireAnyPerm, requirePerm } from '../../middleware/auth';
import { loadConnections, secret } from '../growth/connections';
import { engineReady, engineStatus } from '../growth/engine';
import { loadWaConfig, saveWaConfig, waConfigSchema } from './config';
import { metaTemplate, paramsFor, render, VARIABLES, waNumber } from './template';
import { inSendWindow, sendClaimed, varsFor } from './service';

/** WhatsApp messages to patients. Settings and test messages: manager; log and resend: given explicitly. */
export const whatsappRouter = Router();

/** The texts with what Meta needs to approve them (body with {{1}}…, an example for each variable, rule problems). */
function templatesView(cfg: Awaited<ReturnType<typeof loadWaConfig>>) {
  const example = { patient_name: 'أحمد', clinic_name: 'EmergencyPlus', birthday: '15/03/1990', last_visit: '10/12/2026', invoice_number: 'INV-000123', review_link: cfg.reviewUrl };
  const t = metaTemplate(cfg.invoice.text);
  return [{
    key: 'invoice', name: cfg.invoice.templateName, language: cfg.invoice.language, category: 'UTILITY',
    metaBody: t.body, variables: t.variables, examples: t.variables.map((v) => example[v]), problems: t.problems, preview: render(cfg.invoice.text, example),
  }];
}

whatsappRouter.get('/settings', requirePerm('whatsapp.settings'), ah(async (_req, res) => {
  const cfg = await loadWaConfig();
  res.json({ settings: cfg, templates: templatesView(cfg), variables: VARIABLES });
}));

whatsappRouter.put('/settings', requirePerm('whatsapp.settings'), ah(async (req, res) => {
  const before = await loadWaConfig();
  const body = parse(waConfigSchema.deepPartial(), req.body) as Partial<typeof before>;
  const next = waConfigSchema.parse({ ...before, ...body, invoice: { ...before.invoice, ...(body.invoice ?? {}) } });
  const problems = metaTemplate(next.invoice.text).problems;
  if (problems.length) throw badRequest(`نص رسالة الفاتورة: ${problems.join(' — ')}`);
  await prisma.$transaction(async (tx) => {
    await saveWaConfig(tx, next, req.ctx.userId);
    await audit(tx, req.ctx, { action: 'whatsapp.settings', entityType: 'setting', entityId: 'whatsapp', summary: 'تعديل إعدادات واتساب', before, after: next });
  });
  res.json({ settings: next, templates: templatesView(next), variables: VARIABLES });
}));

/** Is WhatsApp ready to send? (engine connected, number keys entered, switched on, inside sending hours). */
whatsappRouter.get('/status', requireAnyPerm('whatsapp.settings', 'whatsapp.view'), ah(async (_req, res) => {
  const [cfg, c, counts] = await Promise.all([
    loadWaConfig(), loadConnections(),
    prisma.waMessage.groupBy({ by: ['status'], where: { createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, _count: true }),
  ]);
  const keys = Boolean(secret(c, 'waToken') && c.waPhoneNumberId);
  const engine = engineReady(c) ? await engineStatus() : { connected: false as const };
  res.json({
    enabled: cfg.enabled, engineConnected: engine.connected, keysEntered: keys, inWindow: inSendWindow(cfg),
    ready: cfg.enabled && engine.connected && keys,
    last30Days: Object.fromEntries(counts.map((x) => [x.status, x._count])),
  });
}));

/** A test message to any number, sent right away (outside the queue and the sending hours). */
whatsappRouter.post('/test', requirePerm('whatsapp.settings'), ah(async (req, res) => {
  const { phone } = parse(z.object({ phone: z.string().trim().min(7).max(20) }), req.body);
  const to = waNumber(phone);
  if (!to) throw badRequest('رقم الموبايل غير صالح (مثال 0791234567)');
  const cfg = await loadWaConfig();
  const vars = await varsFor(prisma, { fullName: req.ctx.userName, dateOfBirth: null, lastVisitAt: new Date() }, cfg, 'TEST-000001');
  const { params } = paramsFor(cfg.invoice.text, vars);
  const m = await prisma.waMessage.create({
    data: {
      dedupeKey: `test:${Date.now()}:${req.ctx.userId}`, kind: 'TEST', category: 'SERVICE', phone: to, templateName: cfg.invoice.templateName, templateLanguage: cfg.invoice.language,
      params, body: render(cfg.invoice.text, vars), status: 'SENDING', attempts: 1, createdById: req.ctx.userId,
    },
  });
  // A test reports at once: no automatic retry.
  const r = await sendClaimed({ ...m, attempts: 99 });
  await audit(prisma, req.ctx, { action: 'whatsapp.test', entityType: 'wa_message', entityId: m.id, summary: `رسالة واتساب تجريبية إلى ${to}: ${r.status === 'SENT' ? 'أُرسلت' : `فشلت (${r.error})`}` });
  res.json(r);
}));

const listQuery = pageQuery.extend({
  status: z.nativeEnum(WaMessageStatus).optional(),
  kind: z.nativeEnum(WaMessageKind).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  patientId: z.string().uuid().optional(),
});

whatsappRouter.get('/messages', requirePerm('whatsapp.view'), ah(async (req, res) => {
  const q = parse(listQuery, req.query);
  const range = q.from || q.to ? rangeFromQuery(q.from, q.to) : null;
  const where: Prisma.WaMessageWhereInput = {
    ...(q.status && { status: q.status }),
    ...(q.kind && { kind: q.kind }),
    ...(q.patientId && { patientId: q.patientId }),
    ...(range && { createdAt: { gte: range.from, lte: range.to } }),
    ...(q.q && { OR: [{ phone: { contains: q.q.replace(/^0/, '') } }, { patient: { fullName: { contains: q.q, mode: 'insensitive' } } }, { invoice: { invoiceNumber: { contains: q.q, mode: 'insensitive' } } }] }),
  };
  const [items, total] = await Promise.all([
    prisma.waMessage.findMany({
      where, orderBy: { createdAt: 'desc' }, ...paginate(q),
      include: { patient: { select: { id: true, fullName: true, fileNumber: true } }, invoice: { select: { id: true, invoiceNumber: true } } },
    }),
    prisma.waMessage.count({ where }),
  ]);
  res.json(paged(items, total, q));
}));

/** A failed (or skipped) message back in the queue: sent at the next round inside the sending hours. */
whatsappRouter.post('/messages/:id/retry', requirePerm('whatsapp.send'), ah(async (req, res) => {
  const m = await prisma.waMessage.findUnique({ where: { id: req.params.id }, include: { patient: { select: { phone: true } } } });
  if (!m) throw notFound();
  if (m.status !== 'FAILED' && m.status !== 'SKIPPED') throw badRequest('إعادة الإرسال للرسائل الفاشلة أو المتخطاة فقط');
  if (m.kind === 'TEST') throw badRequest('أرسل رسالة تجريبية جديدة من الإعدادات');
  // The number may have been corrected in the patient's file since.
  const phone = m.patient ? waNumber(m.patient.phone) : m.phone;
  if (!phone) throw badRequest('لا يوجد رقم هاتف صالح لواتساب في ملف المريض');
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.waMessage.update({ where: { id: m.id }, data: { status: 'PENDING', phone, attempts: 0, nextAttemptAt: new Date(), error: null, failedAt: null } });
    await audit(tx, req.ctx, { action: 'whatsapp.retry', entityType: 'wa_message', entityId: m.id, summary: `إعادة إرسال رسالة واتساب إلى ${phone}` });
    return u;
  });
  res.json(updated);
}));

whatsappRouter.post('/messages/:id/cancel', requirePerm('whatsapp.send'), ah(async (req, res) => {
  const r = await prisma.$transaction(async (tx) => {
    const u = await tx.waMessage.updateMany({ where: { id: req.params.id, status: 'PENDING' }, data: { status: 'CANCELLED', error: `ألغاها ${req.ctx.userName}` } });
    if (!u.count) throw badRequest('الرسالة ليست بانتظار الإرسال');
    await audit(tx, req.ctx, { action: 'whatsapp.cancel', entityType: 'wa_message', entityId: req.params.id, summary: 'إلغاء رسالة واتساب قبل إرسالها' });
    return u;
  });
  res.json({ ok: r.count === 1 });
}));
