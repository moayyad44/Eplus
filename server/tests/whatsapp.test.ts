import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { loadConnections, saveConnections, setSecret } from '../src/modules/growth/connections';
import { applyEvent } from '../src/modules/growth/sync';
import { loadGrowthConfig } from '../src/modules/growth/config';
import { processWaQueue, queueInvoiceThanks } from '../src/modules/whatsapp/service';
import { metaTemplate, waNumber } from '../src/modules/whatsapp/template';
import { login, type Client } from './helpers';

/**
 * WhatsApp messages to patients, stage 1: settings, consent, thanks + review request after each invoice, the
 * background queue (once only, sending hours, retries), Meta's delivery / read statuses and «stop».
 * The cloud engine is a local stand-in that records what it was asked to send.
 */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const SYNC = 'sync-secret-for-whatsapp-tests-0123456789';
const engine = { sends: [] as Any[], done: new Map<string, string>(), failFor: new Set<string>() };
const engineSrv = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const send = (s: number, d: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (req.headers.authorization !== `Bearer ${SYNC}`) return send(401, { error: 'no' });
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/sync/status') return send(200, { ok: true, keys: { waToken: true }, lastWebhook: {}, usageToday: [], snapshotAt: null, pendingEvents: 0 });
    if (url.pathname === '/sync/notify') {
      const b = JSON.parse(raw);
      if (engine.done.has(b.ref)) return send(200, { ok: true, platformId: engine.done.get(b.ref), duplicate: true });
      if (engine.failFor.has(b.to)) return send(502, { error: 'رفضت ميتا الإرسال: Recipient not allowed', code: 'SEND_FAILED' });
      engine.sends.push(b);
      const id = `wamid.${engine.sends.length}`;
      engine.done.set(b.ref, id);
      return send(200, { ok: true, platformId: id, status: 'sent' });
    }
    send(404, { error: 'not found' });
  });
});

let admin: Client, reception: Client;
let templateId: string, serviceId: string;
const later = (min: number) => new Date(Date.now() + min * 60_000);
const newPatient = async (name: string, phone: string) => (await reception.post('/api/patients', { fullName: name, phone, gender: 'MALE', force: true })).body;
const issue = async (patientId: string) => {
  const r = await reception.post('/api/billing/invoices', { patientId, templateId, items: [{ serviceId, quantity: 1 }], issue: true });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
};
const msgFor = (invoiceId: string) => prisma.waMessage.findUniqueOrThrow({ where: { dedupeKey: `invoice:${invoiceId}` } });
const connect = async () => {
  const c = await loadConnections();
  c.engineUrl = `http://127.0.0.1:${(engineSrv.address() as AddressInfo).port}`;
  c.waPhoneNumberId = 'PNID';
  setSecret(c, 'syncSecret', SYNC);
  setSecret(c, 'waToken', 'EAAG-test-token');
  await saveConnections(prisma, c, null);
};

beforeAll(async () => {
  await new Promise<void>((r) => engineSrv.listen(0, '127.0.0.1', r));
  [admin, reception] = await Promise.all([login('admin'), login('reception')]);
  templateId = (await prisma.invoiceTemplate.findFirstOrThrow({ where: { isDefault: false } })).id;
  serviceId = (await prisma.service.findFirstOrThrow({ where: { code: 'SRV-ECG' } })).id;
});

afterAll(async () => {
  await prisma.setting.deleteMany({ where: { key: { in: ['whatsapp', 'growth.connections', 'growth.sync'] } } });
  engineSrv.close();
});

describe('texts and numbers', () => {
  it('named variables become the numbered body Meta approves; Meta rules are checked', () => {
    const t = metaTemplate('مرحبا {patient_name}، رابط التقييم: {review_link} شكراً {patient_name}.');
    expect(t.body).toBe('مرحبا {{1}}، رابط التقييم: {{2}} شكراً {{1}}.');
    expect(t.variables).toEqual(['patient_name', 'review_link']);
    expect(t.problems).toEqual([]);
    expect(metaTemplate('{patient_name} أهلاً').problems[0]).toContain('يبدأ بمتغير');
    expect(metaTemplate('أهلاً {foo} بك').problems[0]).toContain('{foo}');
  });

  it('Jordanian mobiles become international; landlines have no WhatsApp', () => {
    expect(waNumber('0791234567')).toBe('962791234567');
    expect(waNumber('+962 79 123 4567')).toBe('962791234567');
    expect(waNumber('065000000')).toBeNull();
    expect(waNumber('')).toBeNull();
  });
});

describe('settings', () => {
  it('manager only; off by default; the invoice text with the review link and its Meta body', async () => {
    expect((await reception.get('/api/whatsapp/settings')).status).toBe(403);
    expect((await reception.get('/api/whatsapp/messages')).status).toBe(403);
    const r = await admin.get('/api/whatsapp/settings');
    expect(r.status).toBe(200);
    expect(r.body.settings.enabled).toBe(false);
    expect(r.body.settings.reviewUrl).toBe('https://maps.app.goo.gl/h5gvH51g3rKWc7zL9');
    expect(r.body.templates[0].metaBody).toContain('{{1}}');
    expect(r.body.templates[0].preview).toContain('https://maps.app.goo.gl/h5gvH51g3rKWc7zL9');
    expect((await admin.put('/api/whatsapp/settings', { invoice: { text: '{patient_name} شكراً لزيارتك' } })).status).toBe(400);
    expect((await admin.put('/api/whatsapp/settings', { invoice: { templateName: 'Bad Name' } })).status).toBe(400);
  });

  it('while switched off, an invoice queues nothing', async () => {
    const p = await newPatient('مراجع واتساب مطفأ', '0791110001');
    const inv = await issue(p.id);
    expect(await prisma.waMessage.count({ where: { invoiceId: inv.id } })).toBe(0);
    const on = await admin.put('/api/whatsapp/settings', { enabled: true, sendFrom: '00:00', sendTo: '23:59' });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.body.settings.invoice.enabled).toBe(true);
  });
});

describe('thanks after an invoice', () => {
  it('one message per invoice, to the patient\'s number, with the review link; never a second one', async () => {
    const p = await newPatient('سامي الواتساب', '0791110002');
    const inv = await issue(p.id);
    const m = await msgFor(inv.id);
    expect(m).toMatchObject({ kind: 'INVOICE_THANKS', category: 'SERVICE', status: 'PENDING', phone: '962791110002', templateName: 'invoice_thanks' });
    expect(m.body).toContain('https://maps.app.goo.gl/h5gvH51g3rKWc7zL9');
    expect(m.params).toEqual(['https://maps.app.goo.gl/h5gvH51g3rKWc7zL9']);
    expect(m.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 8 * 60_000); // waits 10 minutes by default
    // Asked again (edit, print, a repeated event): still one.
    await prisma.$transaction((tx) => queueInvoiceThanks(tx, inv.id, null));
    await reception.get(`/api/billing/invoices/${inv.id}`);
    expect(await prisma.waMessage.count({ where: { invoiceId: inv.id } })).toBe(1);
  });

  it('no usable number, or no service consent → recorded as skipped with the reason', async () => {
    const land = await newPatient('مراجع هاتف أرضي', '065000111');
    expect((await msgFor((await issue(land.id)).id))).toMatchObject({ status: 'SKIPPED', error: 'لا يوجد رقم هاتف صالح لواتساب' });
    const p = await newPatient('مراجع غير موافق', '0791110003');
    const u = await reception.put(`/api/patients/${p.id}`, { waServiceConsent: false });
    expect(u.body).toMatchObject({ waServiceConsent: false, waMarketingConsent: true });
    expect(u.body.waServiceRevokedAt).toBeTruthy();
    expect(u.body.waConsentSource).toContain('الموظف');
    expect((await msgFor((await issue(p.id)).id))).toMatchObject({ status: 'SKIPPED', error: 'المريض غير موافق على رسائل الخدمة' });
  });

  it('new patients agree by default (both kinds)', async () => {
    const p = await newPatient('مريض جديد موافق', '0791110004');
    expect(p).toMatchObject({ waServiceConsent: true, waMarketingConsent: true, waConsentSource: 'تلقائي عند التسجيل' });
  });

  it('an invoice cancelled before sending sends nothing', async () => {
    const p = await newPatient('مراجع فاتورة ملغاة', '0791110005');
    const inv = await issue(p.id);
    expect((await admin.post(`/api/billing/invoices/${inv.id}/cancel`, { reason: 'خطأ في الإدخال' })).status).toBe(200);
    expect((await msgFor(inv.id)).status).toBe('CANCELLED');
  });
});

describe('background queue', () => {
  it('waits while WhatsApp is not connected and outside the sending hours; then sends once', async () => {
    await prisma.waMessage.updateMany({ where: { status: 'PENDING' }, data: { status: 'CANCELLED' } });
    const p = await newPatient('مراجع الطابور', '0791110006');
    const inv = await issue(p.id);
    expect((await processWaQueue(later(11))).skipped).toBe('not_connected');
    expect((await msgFor(inv.id)).status).toBe('PENDING');
    await connect();
    await admin.put('/api/whatsapp/settings', { sendFrom: '09:00', sendTo: '21:00' });
    const night = new Date(later(11)); night.setHours(3, 0, 0, 0);
    expect((await processWaQueue(night)).skipped).toBe('window');
    await admin.put('/api/whatsapp/settings', { sendFrom: '00:00', sendTo: '23:59' });
    expect((await processWaQueue(new Date())).sent).toBe(0); // not due yet (10 minutes)
    expect((await processWaQueue(later(11))).sent).toBe(1);
    const m = await msgFor(inv.id);
    expect(m).toMatchObject({ status: 'SENT', platformId: expect.stringMatching(/^wamid\./), attempts: 1 });
    expect(engine.sends.at(-1)).toMatchObject({ ref: `wa:${m.id}`, to: '962791110006', template: { name: 'invoice_thanks', language: 'ar' } });
    const n = engine.sends.length;
    expect((await processWaQueue(later(20))).sent).toBe(0);
    expect(engine.sends.length).toBe(n);
  });

  it('a send cut off by a restart is resumed without messaging the patient twice', async () => {
    const p = await newPatient('مراجع إعادة التشغيل', '0791110007');
    const inv = await issue(p.id);
    await processWaQueue(later(11));
    const m = await msgFor(inv.id);
    const n = engine.sends.length;
    // As if the server stopped after the engine sent it but before the answer was saved.
    await prisma.$executeRaw`UPDATE wa_messages SET status = 'SENDING', "platformId" = NULL, "updatedAt" = now() - interval '20 minutes' WHERE id = ${m.id}`;
    await processWaQueue(later(12));
    expect(engine.sends.length).toBe(n); // the engine knew this ref: nothing sent again
    expect((await msgFor(inv.id))).toMatchObject({ status: 'SENT', platformId: m.platformId });
  });

  it('failures are retried (5 then 30 minutes), then marked failed with the reason; managers are told; resend works', async () => {
    engine.failFor.add('962791110008');
    const p = await newPatient('مراجع رقم مرفوض', '0791110008');
    const inv = await issue(p.id);
    await processWaQueue(later(11));
    let m = await msgFor(inv.id);
    expect(m).toMatchObject({ status: 'PENDING', attempts: 1 });
    expect(m.error).toContain('Recipient not allowed');
    await processWaQueue(later(17));
    m = await msgFor(inv.id);
    expect(m.attempts).toBe(2);
    await processWaQueue(later(50));
    m = await msgFor(inv.id);
    expect(m).toMatchObject({ status: 'FAILED', attempts: 3 });
    const adminUser = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    expect(await prisma.notification.count({ where: { userId: adminUser.id, title: 'فشل إرسال رسالة واتساب' } })).toBeGreaterThan(0);

    expect((await reception.post(`/api/whatsapp/messages/${m.id}/retry`)).status).toBe(403);
    engine.failFor.delete('962791110008');
    expect((await admin.post(`/api/whatsapp/messages/${m.id}/retry`)).status).toBe(200);
    await processWaQueue(later(60));
    expect((await msgFor(inv.id)).status).toBe('SENT');
    const log = await admin.get(`/api/whatsapp/messages?q=${encodeURIComponent('مراجع رقم مرفوض')}`);
    expect(log.body.items[0]).toMatchObject({ status: 'SENT', patient: { fullName: 'مراجع رقم مرفوض' }, invoice: { invoiceNumber: inv.invoiceNumber } });
  });

  it('a test message goes out at once and is reported', async () => {
    const r = await admin.post('/api/whatsapp/test', { phone: '0791110099' });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('SENT');
    expect(engine.sends.at(-1).to).toBe('962791110099');
    expect((await admin.post('/api/whatsapp/test', { phone: '065' })).status).toBe(400);
    const st = await admin.get('/api/whatsapp/status');
    expect(st.body).toMatchObject({ enabled: true, engineConnected: true, keysEntered: true, ready: true });
  });
});

describe('statuses from Meta and «stop»', () => {
  it('delivered then read are recorded (never back from read to delivered); a later failure keeps Meta\'s reason', async () => {
    const p = await newPatient('مراجع الحالات', '0791110010');
    const inv = await issue(p.id);
    await processWaQueue(later(11));
    const m = await msgFor(inv.id);
    const cfg = await loadGrowthConfig();
    await applyEvent({ id: `nst-r-${m.id}`, type: 'notify_status', ref: `wa:${m.id}`, status: 'read', at: Date.now() } as Any, cfg);
    await applyEvent({ id: `nst-d-${m.id}`, type: 'notify_status', ref: `wa:${m.id}`, status: 'delivered', at: Date.now() - 1000 } as Any, cfg);
    const after = await msgFor(inv.id);
    expect(after.status).toBe('READ');
    expect(after.deliveredAt && after.readAt).toBeTruthy();

    const p2 = await newPatient('مراجع فشل لاحق', '0791110011');
    const inv2 = await issue(p2.id);
    await processWaQueue(later(11));
    const m2 = await msgFor(inv2.id);
    await applyEvent({ id: `nst-f-${m2.id}`, type: 'notify_status', ref: `wa:${m2.id}`, status: 'failed', error: '131026: Message undeliverable' } as Any, cfg);
    expect((await msgFor(inv2.id))).toMatchObject({ status: 'FAILED', error: 'ميتا: 131026: Message undeliverable' });
  });

  it('a patient who writes «stop» on WhatsApp stops getting marketing (service messages stay)', async () => {
    const p = await newPatient('مراجع طلب الإيقاف', '0791110012');
    const cfg = await loadGrowthConfig();
    await applyEvent({ id: 'dnc-wa-1', type: 'dnc', conversation: { id: 'eng-conv-stop', channel: 'WHATSAPP', externalId: '962791110012', displayName: 'x', phone: '962791110012', mode: 'AGENT', lastInboundAt: Date.now() } } as Any, cfg);
    const after = await prisma.patient.findUniqueOrThrow({ where: { id: p.id } });
    expect(after).toMatchObject({ waMarketingConsent: false, waServiceConsent: true, waConsentSource: 'المريض طلب الإيقاف عبر واتساب' });
    expect(after.waMarketingRevokedAt).toBeTruthy();
  });
});
