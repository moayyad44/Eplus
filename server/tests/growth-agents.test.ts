import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { prisma } from '../src/lib/prisma';
import { applyEvent, buildSnapshot, runGrowthSync } from '../src/modules/growth/sync';
import { inQuietHours, runFollowUps, syncLeadsWithAppointments } from '../src/modules/growth/followup';
import { computeMetrics } from '../src/modules/growth/metrics';
import { generateReport, mask } from '../src/modules/growth/cmo';
import { loadGrowthConfig, saveGrowthConfig } from '../src/modules/growth/config';
import { freeSlots } from '../src/modules/growth/availability';
import { login, type Client } from './helpers';

/**
 * AI Growth stages 2–7 at the clinic: connection screen, sync with the engine (a local stand-in here), inbox,
 * booking, follow-up, metrics and the AI CMO (a local stand-in for Claude). No account, key or cost involved.
 */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const SYNC = 'sync-secret-for-tests-0123456789abcdef';

// ── stand-in engine ──
const engine = { secrets: {} as Any, snapshot: null as Any, events: [] as Any[], sends: [] as Any[], modes: [] as Any[], closedWindow: new Set<string>(), auth: [] as string[] };
let engineUrl = '';
const engineSrv = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    engine.auth.push(req.headers.authorization ?? '');
    const send = (s: number, d: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (req.headers.authorization !== `Bearer ${SYNC}`) return send(401, { error: 'unauthorized' });
    const body = raw ? JSON.parse(raw) : {};
    const url = new URL(req.url!, 'http://x');
    if (url.pathname === '/sync/secrets') { Object.assign(engine.secrets, body); return send(200, { ok: true }); }
    if (url.pathname === '/sync/snapshot') { engine.snapshot = body; return send(200, { ok: true }); }
    if (url.pathname === '/sync/status') return send(200, { ok: true, keys: Object.fromEntries(Object.entries(engine.secrets).map(([k, v]) => [k, Boolean(v)])), lastWebhook: {}, usageToday: [], snapshotAt: engine.snapshot?.pushedAt ?? null, pendingEvents: engine.events.length });
    if (url.pathname === '/sync/pull') {
      const after = Number(url.searchParams.get('after'));
      engine.events = engine.events.filter((e) => e.seq > after);
      return send(200, { events: engine.events.slice(0, 200), more: false });
    }
    if (url.pathname === '/sync/mode') { engine.modes.push(body); return send(200, { ok: true, conversation: { id: body.conversationId, mode: body.mode } }); }
    if (url.pathname === '/sync/send') {
      if (engine.closedWindow.has(body.conversationId) && !body.template) return send(409, { error: 'مرّ أكثر من 24 ساعة', code: 'WINDOW_CLOSED' });
      engine.sends.push(body);
      return send(200, { ok: true, message: { id: `eng-out-${engine.sends.length}`, direction: 'OUT', author: body.author, type: body.template ? 'template' : 'text', body: body.text ?? `[قالب: ${body.template.name}]`, status: 'sent', at: Date.now() } });
    }
    if (url.pathname === '/sync/simulate') return send(200, { replies: ['أهلاً، معك المساعد الذكي'], actions: [], costUsd: 0.001, mode: 'AGENT', messages: [] });
    if (url.pathname === '/sync/voice-setup') return send(200, { systemPrompt: 'x', firstMessage: 'y', tools: [] });
    send(404, { error: 'nf' });
  });
});

// ── stand-in Claude (CMO) on the port set in vitest.config ──
const claude = { requests: [] as Any[], mode: 'report' as 'report' | 'chat' };
const claudeSrv = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const body = JSON.parse(raw);
    claude.requests.push(body);
    const usage = { input_tokens: 5000, output_tokens: 800, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    res.writeHead(200, { 'content-type': 'application/json' });
    if (body.output_config?.format) {
      const out = { summary: 'عدد العملاء الجدد 3 والتحويل 33.3%.', insights: [{ title: 'واتساب أفضل قناة', detail: '2 من 3 عملاء' }], proposals: [{ type: 'OBJECTION', title: 'رد على اعتراض السعر', rationale: 'تكرر', expectedImpact: '+10% حجوزات', content: 'بنفهم إنه السعر مهم، والتقييم الأول بيحدد إذا بتحتاج جلسات أصلاً.' }] };
      return res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: 'end_turn', usage }));
    }
    const last = body.messages[body.messages.length - 1];
    if (Array.isArray(last.content) && last.content[0]?.type === 'tool_result') {
      const figures = JSON.parse(last.content[0].content);
      return res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: `عدد العملاء: ${figures.leads.total}` }], stop_reason: 'end_turn', usage }));
    }
    res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 'tu1', name: 'get_metrics', input: { from: '2020-01-01', to: '2030-01-01' } }], stop_reason: 'tool_use', usage }));
  });
});

let admin: Client, reception: Client;
let seq = 0;
const ev = (type: string, payload: Any) => ({ id: `ev-${++seq}`, seq, type, at: Date.now(), ...payload });
const conv = (id: string, externalId: string, extra: Any = {}) => ({ id, channel: 'WHATSAPP', externalId, displayName: 'خالد', phone: externalId, mode: 'AGENT', lastInboundAt: Date.now(), ...extra });
let serviceId: string;
let originalConfig: Any;

beforeAll(async () => {
  await new Promise<void>((r) => engineSrv.listen(0, '127.0.0.1', r));
  await new Promise<void>((r) => claudeSrv.listen(47998, '127.0.0.1', r));
  engineUrl = `http://127.0.0.1:${(engineSrv.address() as AddressInfo).port}`;
  originalConfig = await loadGrowthConfig();
  [admin, reception] = await Promise.all([login('admin'), login('reception')]);
  const svc = await admin.post('/api/growth/services', { name: 'علاج طبيعي (اختبار الوكلاء)' });
  serviceId = svc.body.id;
});

afterAll(async () => {
  await saveGrowthConfig(prisma, originalConfig, null); // other test files expect the defaults
  await prisma.setting.deleteMany({ where: { key: { in: ['growth.connections', 'growth.sync'] } } });
  engineSrv.close();
  claudeSrv.close();
});

describe('connections screen', () => {
  it('only managers; keys stored encrypted, never returned, not in the audit log', async () => {
    expect((await reception.get('/api/growth/connections')).status).toBe(403);
    const bad = await admin.put('/api/growth/connections', { engineUrl: 'ftp://x' });
    expect(bad.status).toBe(400);
    expect((await admin.put('/api/growth/connections', { keys: { syncSecret: 'short' } })).status).toBe(400);
    const r = await admin.put('/api/growth/connections', { engineUrl, waPhoneNumberId: 'PNID', keys: { syncSecret: SYNC, anthropicKey: 'sk-ant-test-key-123456', waToken: 'EAAG-wa-token-987654', metaAppSecret: 'app-secret-xyz' } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('sk-ant-test-key-123456');
    expect(r.body.keys.anthropicKey).toEqual({ set: true, hint: '…3456', readable: true });
    expect(r.body.keys.voiceToolSecret.set).toBe(true); // generated automatically
    expect(r.body.engine.connected).toBe(true);
    expect(r.body.webhooks.meta).toBe(`${engineUrl}/webhooks/meta`);
    const row = await prisma.setting.findUnique({ where: { key: 'growth.connections' } });
    expect(JSON.stringify(row?.value)).not.toContain('EAAG-wa-token-987654');
    const logs = await prisma.auditLog.findMany({ where: { action: 'growth.connections.update' } });
    expect(JSON.stringify(logs)).not.toContain('sk-ant-test-key-123456');
  });

  it('"new key" replaces the voice tools key and the engine gets the new one', async () => {
    const before = (await admin.post('/api/growth/connections/reveal-voice-key')).body.key;
    const r = await admin.put('/api/growth/connections', { keys: { voiceToolSecret: null } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.keys.voiceToolSecret.set).toBe(true);
    const after = (await admin.post('/api/growth/connections/reveal-voice-key')).body.key;
    expect(after).toBeTruthy();
    expect(after).not.toBe(before);
    expect(engine.secrets.voiceToolSecret).toBe(after);
  });

  it('keys and the knowledge snapshot reach the engine (approved knowledge, publishable prices only)', async () => {
    expect(engine.secrets.anthropicKey).toBe('sk-ant-test-key-123456');
    expect(engine.secrets.waPhoneNumberId).toBe('PNID');
    expect(engine.snapshot.services.some((s: Any) => s.id === serviceId)).toBe(true);
    expect(engine.snapshot.config.timezone).toBe('Asia/Amman');
    const snap = await buildSnapshot();
    expect(snap.knowledge.every((k) => k.id)).toBe(true);
  });
});

describe('engine events → CRM and inbox', () => {
  it('a first WhatsApp message creates one conversation and one lead; the same events again change nothing', async () => {
    const cfg = await loadGrowthConfig();
    const e1 = ev('message', { conversation: conv('eng-c1', '962795550001'), message: { id: 'eng-m1', direction: 'IN', author: 'CUSTOMER', type: 'text', body: 'مرحبا بدي استفسر عن العلاج الطبيعي', status: null, at: Date.now() } });
    const e2 = ev('message', { conversation: conv('eng-c1', '962795550001'), message: { id: 'eng-m2', direction: 'OUT', author: 'AGENT', type: 'text', body: 'أهلاً، معك المساعد الذكي', status: 'sent', at: Date.now() + 1000 } });
    for (const e of [e1, e2, e1, e2]) await applyEvent(e as Any, cfg);
    const c = await prisma.growthConversation.findUniqueOrThrow({ where: { engineId: 'eng-c1' }, include: { messages: true, lead: true } });
    expect(c.messages).toHaveLength(2);
    expect(c.lead?.phone).toBe('0795550001');
    expect(c.lead?.source).toBe('WHATSAPP');
    expect(c.unread).toBe(1);
    expect(await prisma.growthLead.count({ where: { phone: '0795550001' } })).toBe(1);
  });

  it('sync pulls from the engine and applies lead info, booking request, question, handoff, usage and a call', async () => {
    engine.events.push(
      ev('lead_info', { conversation: conv('eng-c1', '962795550001'), name: 'خالد العمري', serviceId, interest: 4, notes: 'ألم ظهر من شهر' }),
      ev('booking_request', { conversation: conv('eng-c1', '962795550001'), name: 'خالد العمري', phone: '0795550001', serviceId, serviceName: 'علاج طبيعي', preferredTime: 'الخميس 5 المسا', note: null }),
      ev('question', { conversation: conv('eng-c1', '962795550001'), question: 'هل تقبلون تأمين النقابة؟' }),
      ev('handoff', { conversation: conv('eng-c2', '962795550002'), reason: 'كلمات طارئة: ضيق نفس', urgent: true }),
      ev('usage', { day: new Date().toISOString().slice(0, 10), agent: 'social', costUsd: 0.0123, input: 1000, output: 100, cacheRead: 500 }),
      ev('call', { conversation: { id: 'eng-p1', channel: 'PHONE', externalId: '+962795550001', phone: '+962795550001', mode: 'AGENT' }, callId: 'call-1', startedAt: Date.now() - 60000, durationSec: 95, summary: 'سأل عن مواعيد الخميس', successful: 'success', transcript: [{ role: 'user', text: 'مرحبا' }], estimatedCostUsd: 0.16 }),
    );
    const r = await runGrowthSync();
    expect(r).toMatchObject({ applied: 6 });
    const lead = await prisma.growthLead.findFirstOrThrow({ where: { phone: '0795550001' }, include: { calls: true, questions: true } });
    expect(lead.fullName).toBe('خالد العمري');
    expect(lead.interest).toBe(4);
    expect(lead.status).toBe('APPOINTMENT_REQUESTED');
    expect(lead.growthServiceId).toBe(serviceId);
    expect(lead.calls).toHaveLength(1); // the phone call joined the same person (same number)
    expect(lead.questions[0].question).toContain('تأمين');
    const urgent = await prisma.growthConversation.findUniqueOrThrow({ where: { engineId: 'eng-c2' }, include: { lead: true } });
    expect(urgent).toMatchObject({ mode: 'HUMAN', needsAttention: true, urgent: true });
    expect(urgent.lead?.status).toBe('HUMAN_SUPPORT');
    expect(await prisma.notification.count({ where: { title: { contains: 'طارئة' } } })).toBeGreaterThan(0);
    expect(Number((await prisma.growthUsage.findFirstOrThrow({ where: { agent: 'social' } })).costUsd)).toBeCloseTo(0.0123, 5);
    // The cursor moved: the next pull tells the engine the events are stored.
    expect(engine.events).toHaveLength(6);
    await runGrowthSync();
    expect(engine.events).toHaveLength(0);
  });
});

describe('inbox', () => {
  it('lists conversations needing attention first; reply takes the chat over and goes through the engine', async () => {
    const list = await reception.get('/api/growth/inbox');
    expect(list.status).toBe(200);
    expect(list.body.items[0].engineId).toBe('eng-c2');
    const c1 = list.body.items.find((c: Any) => c.engineId === 'eng-c1');
    const d = await reception.get(`/api/growth/inbox/${c1.id}`);
    expect(d.body.messages).toHaveLength(2);
    expect(d.body.unread).toBe(0);
    const r = await reception.post(`/api/growth/inbox/${c1.id}/reply`, { text: 'أهلين خالد، معك ريم من الاستقبال' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(engine.modes.at(-1)).toEqual({ conversationId: 'eng-c1', mode: 'HUMAN' });
    expect(engine.sends.at(-1)).toMatchObject({ conversationId: 'eng-c1', text: 'أهلين خالد، معك ريم من الاستقبال', author: 'STAFF' });
    const after = await prisma.growthConversation.findUniqueOrThrow({ where: { id: c1.id } });
    expect(after.mode).toBe('HUMAN');
    const back = await reception.post(`/api/growth/inbox/${c1.id}/mode`, { mode: 'AGENT' });
    expect(back.body.mode).toBe('AGENT');
  });

  it('a manager who sees all leads sees every conversation and call', async () => {
    const list = await admin.get('/api/growth/inbox');
    expect(list.body.items.map((c: Any) => c.engineId)).toEqual(expect.arrayContaining(['eng-c1', 'eng-c2']));
    expect((await admin.get(`/api/growth/inbox/${list.body.items[0].id}`)).status).toBe(200);
    expect((await admin.get('/api/growth/calls')).body).toHaveLength(1);
  });

  it("Meta's 24h rule is reported clearly", async () => {
    engine.closedWindow.add('eng-c2');
    const c2 = await prisma.growthConversation.findUniqueOrThrow({ where: { engineId: 'eng-c2' } });
    const r = await reception.post(`/api/growth/inbox/${c2.id}/reply`, { text: 'مرحبا' });
    expect(r.status).toBe(409);
    expect(JSON.stringify(r.body)).toContain('24');
  });

  it('a doctor without growth access cannot read the inbox', async () => {
    const doctor = await login('dr.ahmad');
    expect((await doctor.get('/api/growth/inbox')).status).toBe(403);
  });
});

describe('booking: free times and confirming the appointment', () => {
  let doctorId: string;
  it('free times = weekly hours minus existing appointments', async () => {
    doctorId = (await prisma.user.findUniqueOrThrow({ where: { username: 'dr.lina' } })).id;
    const all = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ doctorId, weekday, startTime: '16:00', endTime: '18:00', slotMinutes: 30 }));
    expect((await reception.put(`/api/growth/services/${serviceId}/availability`, all)).status).toBe(403);
    const r = await admin.put(`/api/growth/services/${serviceId}/availability`, all);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const from = new Date();
    from.setDate(from.getDate() + 2);
    from.setHours(0, 0, 0, 0);
    const sameDay = async () => (await freeSlots(prisma, { growthServiceId: serviceId, from, days: 1 }))[0].slots.filter((s) => s.at.getDate() === from.getDate());
    const before = await sameDay();
    expect(before).toHaveLength(4);
    const patient = await prisma.patient.findFirstOrThrow({ where: { deletedAt: null } });
    const at = new Date(from);
    at.setHours(16, 30);
    const a = await admin.post('/api/appointments', { patientId: patient.id, doctorId, startAt: at.toISOString(), durationMin: 30 });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const after = await sameDay();
    expect(after.map((s) => s.at.getTime())).not.toContain(at.getTime());
    expect(after).toHaveLength(3);
  });

  it('appointment made with the normal appointment API is linked to the lead → confirmed, then visited after check-in', async () => {
    const lead = await prisma.growthLead.findFirstOrThrow({ where: { phone: '0795550001' } });
    const patient = await admin.post('/api/patients', { fullName: 'خالد العمري', phone: '0795550001', gender: 'MALE' });
    expect(patient.status, JSON.stringify(patient.body)).toBe(201);
    const at = new Date(Date.now() + 3 * 86_400_000);
    at.setHours(10, 0, 0, 0);
    const appt = await admin.post('/api/appointments', { patientId: patient.body.id, doctorId, startAt: at.toISOString(), durationMin: 30 });
    const r = await reception.post(`/api/growth/leads/${lead.id}/appointment`, { appointmentId: appt.body.id, notify: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.lead.status).toBe('APPOINTMENT_CONFIRMED');
    expect(r.body.lead.patientId).toBe(patient.body.id);
    expect(r.body.notified.ok).toBe(true);
    expect(engine.sends.at(-1).text).toContain('تم تأكيد موعدك');
    const checkin = await admin.post(`/api/appointments/${appt.body.id}/check-in`, {});
    expect(checkin.status, JSON.stringify(checkin.body)).toBe(201);
    expect(await syncLeadsWithAppointments()).toBe(1);
    const visited = await prisma.growthLead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(visited.status).toBe('VISITED');
    expect(visited.visitedAt).not.toBeNull();
  });
});

describe('automatic follow-up', () => {
  it('quiet hours wrap past midnight', () => {
    const at = (h: number) => new Date(2026, 0, 1, h, 0);
    expect(inQuietHours(at(23), '21:00', '09:00')).toBe(true);
    expect(inQuietHours(at(3), '21:00', '09:00')).toBe(true);
    expect(inQuietHours(at(12), '21:00', '09:00')).toBe(false);
  });

  it('sends to due, consenting leads within the 24h window; skips do-not-contact; hands closed windows to staff', async () => {
    const cfg = await loadGrowthConfig();
    cfg.followUp = { ...cfg.followUp, enabled: true, requireConsent: true, maxAttempts: 2, quietStart: '23:59', quietEnd: '00:00', waTemplate: { name: '', language: 'ar' } };
    await saveGrowthConfig(prisma, cfg, null);
    const mk = async (engineId: string, phone: string, data: Any, closed = false) => {
      await applyEvent(ev('message', { conversation: conv(engineId, phone, { displayName: 'سلمى أحمد' }), message: { id: `${engineId}-m`, direction: 'IN', author: 'CUSTOMER', type: 'text', body: 'مرحبا', status: null, at: Date.now() } }) as Any, cfg);
      const c = await prisma.growthConversation.findUniqueOrThrow({ where: { engineId } });
      await prisma.growthLead.update({ where: { id: c.leadId! }, data: { status: 'INTERESTED', nextFollowUpAt: new Date(Date.now() - 60_000), fullName: 'سلمى أحمد', ...data } });
      if (closed) engine.closedWindow.add(engineId);
      return c.leadId!;
    };
    const ok = await mk('eng-f1', '962796660001', { marketingConsent: true });
    const noConsent = await mk('eng-f2', '962796660002', { marketingConsent: false });
    const dnc = await mk('eng-f3', '962796660003', { marketingConsent: true, doNotContact: true });
    const closed = await mk('eng-f4', '962796660004', { marketingConsent: true }, true);
    await prisma.growthConversation.update({ where: { engineId: 'eng-f4' }, data: { lastInboundAt: new Date(Date.now() - 30 * 3_600_000) } });
    const before = engine.sends.length;
    const r = await runFollowUps(new Date());
    expect(r.sent).toBe(1);
    const sent = engine.sends.slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ conversationId: 'eng-f1', author: 'SYSTEM' });
    expect(sent[0].text).toContain('سلمى');
    const a = await prisma.growthLead.findUniqueOrThrow({ where: { id: ok } });
    expect(a.followUpAttempts).toBe(1);
    expect(a.status).toBe('FOLLOW_UP');
    expect(a.nextFollowUpAt!.getTime()).toBeGreaterThan(Date.now());
    expect((await prisma.growthLead.findUniqueOrThrow({ where: { id: noConsent } })).followUpAttempts).toBe(0);
    expect((await prisma.growthLead.findUniqueOrThrow({ where: { id: dnc } })).followUpAttempts).toBe(0);
    const c = await prisma.growthLead.findUniqueOrThrow({ where: { id: closed }, include: { activities: true } });
    expect(c.status).toBe('FOLLOW_UP');
    expect(c.nextFollowUpAt).toBeNull();
    expect(c.activities.some((x) => x.type === 'follow_up_manual')).toBe(true);
    // Run again: nothing new is due.
    expect((await runFollowUps(new Date())).sent).toBe(0);
    cfg.followUp.enabled = false;
    await saveGrowthConfig(prisma, cfg, null);
  });
});

describe('metrics (computed by code) and the AI CMO', () => {
  it('figures match the data exactly', async () => {
    const from = new Date(Date.now() - 86_400_000);
    const to = new Date(Date.now() + 60_000);
    const today = new Date().toISOString().slice(0, 10);
    expect((await admin.post('/api/growth/ad-spend', { date: today, channel: 'WHATSAPP', platform: 'Meta', amount: 30 })).status).toBe(201);
    const m = await computeMetrics(from, to);
    const leads = await prisma.growthLead.findMany({ where: { mergedIntoId: null, firstContactAt: { gte: from, lte: to } } });
    expect(m.leads.total).toBe(leads.length);
    expect(m.leads.visited).toBe(leads.filter((l) => l.visitedAt).length);
    const wa = m.byChannel.find((c) => c.channel === 'WHATSAPP')!;
    const waLeads = leads.filter((l) => l.source === 'WHATSAPP').length;
    expect(wa.leads).toBe(waLeads);
    expect(wa.adSpend).toBe(30);
    expect(wa.costPerLead).toBeCloseTo(30 / waLeads, 3);
    expect(m.calls).toMatchObject({ count: 1, minutes: 1.6, successful: 1 });
    expect(m.money.aiCostUsd.social).toBeCloseTo(0.0123, 4);
    expect(m.conversations.medianFirstResponseSec).not.toBeNull();
  });

  it('personal data is removed before analysis', () => {
    expect(mask('أنا خالد العمري ورقمي 0795550001 وإيميلي k@x.com', ['خالد العمري'])).toBe('أنا [اسم] [اسم] ورقمي [رقم] وإيميلي [بريد]');
  });

  it('CMO switched off → figures only; switched on → analysis + proposals waiting for approval', async () => {
    const from = new Date(Date.now() - 86_400_000);
    const off = await generateReport('MANUAL', from, new Date());
    expect(off.status).toBe('METRICS_ONLY');
    expect(claude.requests).toHaveLength(0);
    const cfg = await loadGrowthConfig();
    cfg.agents.cmo.enabled = true;
    await saveGrowthConfig(prisma, cfg, null);
    const r = await admin.post('/api/growth/reports', { from: from.toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.status).toBe('READY');
    const sent = JSON.stringify(claude.requests[0]);
    expect(sent).not.toContain('0795550001'); // no phone numbers sent for analysis
    expect(claude.requests[0].model).toBe('claude-opus-5-5');
    const props = await admin.get('/api/growth/proposals');
    expect(props.body).toHaveLength(1);
    expect((await reception.post(`/api/growth/proposals/${props.body[0].id}/approve`, {})).status).toBe(403);
    const ap = await admin.post(`/api/growth/proposals/${props.body[0].id}/approve`, { note: 'تمام' });
    expect(ap.body.status).toBe('APPROVED');
    const k = await prisma.growthKnowledge.findUniqueOrThrow({ where: { id: ap.body.knowledgeId } });
    expect(k).toMatchObject({ status: 'DRAFT', category: 'OBJECTION' }); // still needs approval before agents use it
    expect(Number((await prisma.growthUsage.findFirstOrThrow({ where: { agent: 'cmo' } })).costUsd)).toBeGreaterThan(0);
  });

  it('chat answers from real figures through a read-only tool', async () => {
    const r = await admin.post('/api/growth/cmo/chat', { message: 'كم عميل جديد عندنا؟' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const total = await prisma.growthLead.count({ where: { mergedIntoId: null, firstContactAt: { gte: new Date('2020-01-01'), lte: new Date('2030-01-01T23:59:59') } } });
    expect(r.body.content).toBe(`عدد العملاء: ${total}`);
    expect((await admin.get('/api/growth/cmo/chat')).body).toHaveLength(2);
  });

  it('daily ceiling stops the CMO', async () => {
    const cfg = await loadGrowthConfig();
    cfg.agents.cmo.dailyCapUsd = 0;
    await saveGrowthConfig(prisma, cfg, null);
    const r = await admin.post('/api/growth/cmo/chat', { message: 'مرحبا' });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain('سقف');
  });
});
