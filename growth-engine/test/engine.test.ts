import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Mock, startMock } from './mock';

/**
 * End-to-end test of the engine running in the real Workers runtime (wrangler dev, local D1) against local
 * stand-ins for Meta and Claude. No account, key or paid service is involved.
 */
const SYNC = 'test-sync-secret-0123456789-abcdefghijkl';
const APP_SECRET = 'meta-app-secret';
const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
const SERVICE_ID = '11111111-2222-3333-4444-555555555555';
let mock: Mock;
let dev: ChildProcess;
let state: string;

const sync = (p: string, init: RequestInit = {}) =>
  fetch(`${BASE}${p}`, { ...init, headers: { authorization: `Bearer ${SYNC}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });
const put = (p: string, body: unknown) => sync(p, { method: 'PUT', body: JSON.stringify(body) });
const post = (p: string, body: unknown) => sync(p, { method: 'POST', body: JSON.stringify(body) });

async function webhook(body: object, secret = APP_SECRET) {
  const raw = JSON.stringify(body);
  const sig = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
  return fetch(`${BASE}/webhooks/meta`, { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig } });
}

const wa = (from: string, id: string, msg: object, name = 'Khaled') => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: 'PNID' }, contacts: [{ wa_id: from, profile: { name } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), ...msg }] } }] }],
});

let cursor = 0;
async function pull() {
  const r = await (await sync(`/sync/pull?after=${cursor}`)).json() as { events: { seq: number; type: string; [k: string]: any }[] }; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (r.events.length) cursor = r.events[r.events.length - 1].seq;
  return r.events;
}

/** The engine answers after the webhook returns (waitUntil): wait until a condition holds. */
async function until<T>(fn: () => Promise<T | undefined | false>, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 150));
  }
}

const snapshot = (over: Record<string, unknown> = {}) => ({
  pushedAt: new Date().toISOString(),
  clinic: { name: 'عيادة الاختبار', address: 'عمّان - خلدا', phone: '065000000', workingHours: '9 صباحاً - 9 مساءً' },
  currency: 'د.أ',
  services: [{ id: SERVICE_ID, name: 'العلاج الطبيعي', description: 'جلسات بعد تقييم', offerings: [{ name: 'جلسة علاج طبيعي', price: 20, note: null }, { name: 'تقييم', price: null }] }],
  knowledge: [{ id: 'k1', category: 'HOURS', title: 'الدوام', content: 'يومياً من 9 للـ 9' }],
  availability: [{ serviceId: SERVICE_ID, serviceName: 'العلاج الطبيعي', slots: ['2026-12-10T14:00:00.000Z'] }],
  config: {
    timezone: 'Asia/Amman',
    social: { enabled: true, model: 'claude-sonnet-5-5', dailyCapUsd: 5, whatsapp: true, messenger: true, instagram: false },
    voice: { enabled: true, model: 'claude-sonnet-5-5', dailyCapUsd: 10, costPerMinUsd: 0.1 },
    disclosure: 'أهلاً، معك المساعد الذكي للعيادة.', handoffMessage: 'رح أحوّلك لزميل.', unknownAnswerMessage: 'خليني أتأكد وأرجعلك.',
    emergencyMessage: 'اتصل فوراً على 911.', emergencyKeywords: ['ضيق نفس', 'ألم بالصدر'], stopKeywords: ['stop', 'ايقاف'], retentionDays: 30,
    ...over,
  },
});

beforeAll(async () => {
  mock = await startMock();
  state = mkdtempSync(path.join(tmpdir(), 'engine-'));
  const cwd = path.resolve(__dirname, '..');
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state], { cwd, stdio: 'pipe', env: { ...process.env, CI: '1' } });
  dev = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', state, '--show-interactive-dev-session=false',
    '--var', `SYNC_SECRET:${SYNC}`, '--var', `GRAPH_BASE:${mock.url}`, '--var', `ANTHROPIC_BASE:${mock.url}`, '--var', `ELEVEN_BASE:${mock.url}`, '--var', 'DEBOUNCE_MS:0'], { cwd, stdio: 'pipe', env: { ...process.env, CI: '1', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' } });
  let log = '';
  dev.stdout?.on('data', (d) => { log += d; });
  dev.stderr?.on('data', (d) => { log += d; });
  await until(async () => fetch(`${BASE}/`).then((r) => r.ok).catch(() => false), 60_000).catch(() => { throw new Error(`wrangler dev did not start:\n${log}`); });
}, 90_000);

afterAll(async () => {
  dev?.kill('SIGTERM');
  await mock?.close();
  rmSync(state, { recursive: true, force: true });
});

describe('security', () => {
  it('sync API refuses a missing or wrong secret', async () => {
    expect((await fetch(`${BASE}/sync/status`)).status).toBe(401);
    expect((await fetch(`${BASE}/sync/status`, { headers: { authorization: 'Bearer wrong-secret-wrong-secret-wrong-secret' } })).status).toBe(401);
    expect((await sync('/sync/status')).status).toBe(200);
  });

  it('webhooks are refused until keys are entered, then only when signed by Meta', async () => {
    expect((await webhook(wa('962790000001', 'wamid.x', { type: 'text', text: { body: 'hi' } }))).status).toBe(503);
    const r = await put('/sync/secrets', { anthropicKey: 'sk-test', metaAppSecret: APP_SECRET, metaVerifyToken: 'verify-me', metaAppId: 'APP1', waToken: 'wa-token', waPhoneNumberId: 'PNID', pageToken: 'page-token', pageId: 'PAGE1', igAccountId: 'IG1', voiceToolSecret: 'voice-key', voiceWebhookSecret: 'el-secret' });
    expect(r.status).toBe(200);
    expect((await r.json()).keys.waToken).toBe(true);
    expect((await webhook(wa('962790000001', 'wamid.x', { type: 'text', text: { body: 'hi' } }), 'other-secret')).status).toBe(401);
    // Meta's one-time verification of the URL.
    expect(await (await fetch(`${BASE}/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=123`)).text()).toBe('123');
    expect((await fetch(`${BASE}/webhooks/meta?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=123`)).status).toBe(403);
  });

  it('keys are never returned, only whether each one is set', async () => {
    const s = await (await sync('/sync/status')).json();
    expect(JSON.stringify(s)).not.toContain('wa-token');
    expect(s.keys.anthropicKey).toBe(true);
    expect(s.keys.elevenlabsKey).toBe(false);
  });
});

describe('WhatsApp conversation', () => {
  it('nothing answers while the clinic has not pushed its knowledge (agent off by default)', async () => {
    mock.sends.length = 0;
    expect((await webhook(wa('962790000001', 'wamid.a0', { type: 'text', text: { body: 'مرحبا' } }))).status).toBe(200);
    const ev = await until(async () => (await pull()).find((e) => e.type === 'message'));
    expect(ev.message.body).toBe('مرحبا');
    await new Promise((r) => setTimeout(r, 500));
    expect(mock.sends.length).toBe(0);
  });

  it('answers with the disclosure first, using approved knowledge only, and reports everything to the clinic', async () => {
    expect((await put('/sync/snapshot', snapshot())).status).toBe(200);
    mock.ai.length = 0;
    await webhook(wa('962790000001', 'wamid.a1', { type: 'text', text: { body: 'شو عندكم؟' } }));
    const sent = await until(async () => mock.sends.find((s) => s.body.to === '962790000001'));
    expect(sent.body.text.body.startsWith('أهلاً، معك المساعد الذكي للعيادة.')).toBe(true);
    const req = mock.ai[0].body;
    const system = req.system.map((b: { text: string }) => b.text).join('\n');
    expect(system).toContain('السعر 20 د.أ'); // publishable price
    expect(system).toContain('تقييم: السعر يُعطى بالعيادة'); // not publishable → never a number
    expect(req.system[1].cache_control).toEqual({ type: 'ephemeral' }); // knowledge is cached
    expect(req.fallbacks).toBe('default');
    expect(req.model).toBe('claude-sonnet-5-5');
    const events = await until(async () => { const e = await pull(); return e.some((x) => x.type === 'message' && x.message.direction === 'OUT') && e; });
    expect(events.find((e) => e.type === 'usage').costUsd).toBeGreaterThan(0);
  });

  it('the same webhook delivered twice is handled once', async () => {
    mock.sends.length = 0;
    await webhook(wa('962790000001', 'wamid.a1', { type: 'text', text: { body: 'شو عندكم؟' } }));
    await new Promise((r) => setTimeout(r, 800));
    expect(mock.sends.length).toBe(0);
  });

  it('a booking request goes to the clinic as an event (the agent never confirms by itself)', async () => {
    await webhook(wa('962790000001', 'wamid.a2', { type: 'text', text: { body: 'بدي احجز جلسة' } }));
    const b = await until(async () => (await pull()).find((e) => e.type === 'booking_request'));
    expect(b).toMatchObject({ name: 'أبو خالد', serviceId: SERVICE_ID, preferredTime: 'الخميس الساعة 5', phone: '0791230000' });
    expect(b.conversation.channel).toBe('WHATSAPP');
  });

  it('unknown question → logged for the manager, customer told it will be checked', async () => {
    await webhook(wa('962790000001', 'wamid.a3', { type: 'text', text: { body: 'بتقبلوا تأمين؟' } }));
    const q = await until(async () => (await pull()).find((e) => e.type === 'question'));
    expect(q.question).toContain('تأمين');
  });

  it('emergency words: fixed emergency message by code, no AI, conversation passed to staff', async () => {
    mock.ai.length = 0;
    mock.sends.length = 0;
    await webhook(wa('962790000002', 'wamid.e1', { type: 'text', text: { body: 'عندي ضيق نفس قوي' } }));
    const sent = await until(async () => mock.sends.find((s) => s.body.to === '962790000002'));
    expect(sent.body.text.body).toBe('اتصل فوراً على 911.');
    expect(mock.ai.length).toBe(0);
    const h = await until(async () => (await pull()).find((e) => e.type === 'handoff'));
    expect(h.urgent).toBe(true);
    expect(h.conversation.mode).toBe('HUMAN');
    // While staff handle it, the agent stays quiet.
    mock.sends.length = 0;
    await webhook(wa('962790000002', 'wamid.e2', { type: 'text', text: { body: 'مرحبا؟' } }));
    await new Promise((r) => setTimeout(r, 600));
    expect(mock.sends.length).toBe(0);
  });

  it('"stop" → do-not-contact recorded and confirmed once', async () => {
    await webhook(wa('962790000003', 'wamid.s1', { type: 'text', text: { body: 'STOP' } }));
    const d = await until(async () => (await pull()).find((e) => e.type === 'dnc'));
    expect(d.conversation.externalId).toBe('962790000003');
  });

  it('a voice note is transcribed (ElevenLabs) and answered like text', async () => {
    await put('/sync/secrets', { elevenlabsKey: 'el-key' });
    await webhook(wa('962790000004', 'wamid.v1', { type: 'audio', audio: { id: 'media-1', mime_type: 'audio/ogg' } }));
    const m = await until(async () => (await pull()).find((e) => e.type === 'message' && e.message.type === 'audio'));
    expect(m.message.body).toContain('بدي أحجز');
    expect(mock.stt).toBe(1);
  });

  it('a staff reply from the WhatsApp Business app (coexistence) silences the agent for that chat', async () => {
    await webhook({ object: 'whatsapp_business_account', entry: [{ id: 'waba', changes: [{ field: 'smb_message_echoes', value: { message_echoes: [{ from: 'PNID', to: '962790000001', id: 'wamid.echo1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'أهلين، معك ريم من العيادة' } }] } }] }] });
    const m = await until(async () => (await pull()).find((e) => e.type === 'message' && e.message.author === 'STAFF'));
    expect(m.conversation.mode).toBe('HUMAN');
  });

  it('when the AI fails the customer gets the handoff message and the clinic an alert', async () => {
    mock.failAi = true;
    mock.sends.length = 0;
    await webhook(wa('962790000005', 'wamid.f1', { type: 'text', text: { body: 'مرحبا' } }));
    const sent = await until(async () => mock.sends.find((s) => s.body.to === '962790000005'), 15000);
    expect(sent.body.text.body).toBe('رح أحوّلك لزميل.');
    const a = await until(async () => (await pull()).find((e) => e.type === 'alert'));
    expect(a.kind).toBe('agent_error');
    mock.failAi = false;
  }, 20000);
});

describe('staff actions from EmergencyPlus', () => {
  let convId: string;
  it('sends a staff reply within 24h and takes back / returns the chat', async () => {
    const st = await (await sync('/sync/status')).json();
    expect(st.ok).toBe(true);
    // Find the WhatsApp conversation id through a pulled event.
    await webhook(wa('962790000006', 'wamid.t1', { type: 'text', text: { body: 'مرحبا' } }));
    const ev = await until(async () => (await pull()).find((e) => e.type === 'message' && e.conversation.externalId === '962790000006'));
    convId = ev.conversation.id;
    const mode = await (await post('/sync/mode', { conversationId: convId, mode: 'HUMAN' })).json();
    expect(mode.conversation.mode).toBe('HUMAN');
    mock.sends.length = 0;
    const r = await post('/sync/send', { conversationId: convId, text: 'أهلين، أنا سارة من الاستقبال', staffName: 'سارة' });
    expect(r.status).toBe(200);
    expect(mock.sends[0].body.text.body).toBe('أهلين، أنا سارة من الاستقبال');
  });

  it('Meta refusal is reported, not hidden', async () => {
    await webhook(wa('962700000000', 'wamid.t2', { type: 'text', text: { body: 'hello' } }));
    const ev = await until(async () => (await pull()).find((e) => e.type === 'message' && e.conversation.externalId === '962700000000'));
    await post('/sync/mode', { conversationId: ev.conversation.id, mode: 'HUMAN' });
    const r = await post('/sync/send', { conversationId: ev.conversation.id, text: 'test' });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toContain('Recipient not allowed');
  });
});

describe('clinic-started messages (invoice thanks, campaigns)', () => {
  const statusHook = (id: string, status: string, errors?: object[]) => ({
    object: 'whatsapp_business_account',
    entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: 'PNID' }, statuses: [{ id, status, recipient_id: '962791112222', timestamp: String(Math.floor(Date.now() / 1000)), ...(errors && { errors }) }] } }] }],
  });

  it('sends an approved template to a number, once per ref, and reports delivery / read back to the clinic', async () => {
    mock.sends.length = 0;
    const body = { ref: 'wa:inv-1', to: '962791112222', template: { name: 'invoice_thanks', language: 'ar', params: ['سامي', 'https://maps.app.goo.gl/x'] } };
    const r = await (await post('/sync/notify', body)).json();
    expect(r.ok).toBe(true);
    expect(r.platformId).toMatch(/^wamid\.out/);
    expect(mock.sends).toHaveLength(1);
    expect(mock.sends[0].body.type).toBe('template');
    expect(mock.sends[0].body.template.name).toBe('invoice_thanks');
    expect(mock.sends[0].body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(['سامي', 'https://maps.app.goo.gl/x']);
    // Asked again (lost answer, server restart): nothing more is sent.
    const again = await (await post('/sync/notify', body)).json();
    expect(again.duplicate).toBe(true);
    expect(again.platformId).toBe(r.platformId);
    expect(mock.sends).toHaveLength(1);

    await webhook(statusHook(r.platformId, 'delivered'));
    await webhook(statusHook(r.platformId, 'read'));
    const evs: { [k: string]: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    await until(async () => { evs.push(...(await pull()).filter((x) => x.type === 'notify_status')); return evs.length >= 2; });
    expect(evs.map((e) => e.status).sort()).toEqual(['delivered', 'read']);
    expect(evs.every((e) => e.ref === 'wa:inv-1')).toBe(true);
  });

  it('a failure reported by Meta later comes back with its reason; refusals and bad input are clear', async () => {
    const r = await (await post('/sync/notify', { ref: 'wa:inv-2', to: '962791112222', template: { name: 'invoice_thanks', language: 'ar' } })).json();
    await webhook(statusHook(r.platformId, 'failed', [{ code: 131026, title: 'Message undeliverable' }]));
    const ev = await until(async () => (await pull()).find((e) => e.type === 'notify_status' && e.ref === 'wa:inv-2'));
    expect(ev.status).toBe('failed');
    expect(ev.error).toContain('131026');

    const refused = await post('/sync/notify', { ref: 'wa:inv-3', to: '962700000000', template: { name: 'x', language: 'ar' } });
    expect(refused.status).toBe(502);
    expect((await refused.json()).error).toContain('Recipient not allowed');
    // Not recorded as sent: the clinic may try again later.
    const retry = await post('/sync/notify', { ref: 'wa:inv-3', to: '962700000000', template: { name: 'x', language: 'ar' } });
    expect(retry.status).toBe(502);
    expect((await post('/sync/notify', { ref: 'wa:inv-4', to: '12', template: { name: 'x', language: 'ar' } })).status).toBe(400);
    expect((await post('/sync/notify', { ref: 'wa:inv-5', to: '962791112222' })).status).toBe(400);
  });
});

describe('Messenger / Instagram', () => {
  it('Messenger message answered on the page; Instagram switched off in settings stays unanswered', async () => {
    mock.sends.length = 0;
    await webhook({ object: 'page', entry: [{ id: 'PAGE1', messaging: [{ sender: { id: 'PSID1' }, recipient: { id: 'PAGE1' }, timestamp: Date.now(), message: { mid: 'mid.1', text: 'مرحبا' } }] }] });
    const s = await until(async () => mock.sends.find((x) => x.body.recipient?.id === 'PSID1'));
    expect(s.path).toContain('/me/messages');
    expect(s.body.messaging_type).toBe('RESPONSE');
    await webhook({ object: 'instagram', entry: [{ id: 'IG1', messaging: [{ sender: { id: 'IGSID1' }, recipient: { id: 'IG1' }, timestamp: Date.now(), message: { mid: 'igmid.1', text: 'hi' } }] }] });
    await until(async () => (await pull()).find((e) => e.type === 'message' && e.conversation.channel === 'INSTAGRAM'));
    await new Promise((r) => setTimeout(r, 500));
    expect(mock.sends.some((x) => x.body.recipient?.id === 'IGSID1')).toBe(false);
  });

  it('our own message echoes are ignored; a reply typed in the page inbox hands the chat to staff', async () => {
    await webhook({ object: 'page', entry: [{ id: 'PAGE1', messaging: [{ sender: { id: 'PAGE1' }, recipient: { id: 'PSID1' }, timestamp: Date.now(), message: { mid: 'mid.ours', is_echo: true, app_id: 'APP1', text: 'x' } }] }] });
    await webhook({ object: 'page', entry: [{ id: 'PAGE1', messaging: [{ sender: { id: 'PAGE1' }, recipient: { id: 'PSID1' }, timestamp: Date.now(), message: { mid: 'mid.staff', is_echo: true, app_id: '999', text: 'رد من الموظف' } }] }] });
    const e = await until(async () => (await pull()).find((x) => x.type === 'message' && x.message.author === 'STAFF' && x.conversation.channel === 'MESSENGER'));
    expect(e.message.body).toBe('رد من الموظف');
    expect(e.conversation.mode).toBe('HUMAN');
  });
});

describe('test chat (simulator)', () => {
  it('runs the real agent without sending anything or creating leads', async () => {
    mock.sends.length = 0;
    const before = cursor;
    const r = await (await post('/sync/simulate', { sessionId: 'sim-1', text: 'مرحبا اسمي سامي', reset: true })).json();
    expect(r.replies[0]).toContain('المساعد الذكي');
    expect(r.actions[0].tool).toBe('save_lead_info');
    expect(r.conversation.memory.name).toBe('سامي');
    const r2 = await (await post('/sync/simulate', { sessionId: 'sim-1', text: 'بدي احجز' })).json();
    expect(r2.actions[0].tool).toBe('request_booking');
    expect(mock.sends.length).toBe(0);
    const evs = await pull();
    expect(evs.filter((e) => e.type === 'booking_request' || e.type === 'lead_info')).toHaveLength(0);
    expect(cursor).toBeGreaterThanOrEqual(before);
  });
});

describe('voice agent endpoints', () => {
  it('tools need the voice key and act like the chat tools', async () => {
    expect((await fetch(`${BASE}/voice/tools/search_knowledge`, { method: 'POST', body: '{}' })).status).toBe(401);
    const r = await fetch(`${BASE}/voice/tools/search_knowledge`, { method: 'POST', headers: { 'x-eplus-key': 'voice-key', 'content-type': 'application/json' }, body: JSON.stringify({ query: 'دوام العيادة', caller_id: '+962791110000' }) });
    expect((await r.json()).result).toContain('9');
    const b = await fetch(`${BASE}/voice/tools/request_booking`, { method: 'POST', headers: { 'x-eplus-key': 'voice-key', 'content-type': 'application/json' }, body: JSON.stringify({ full_name: 'منى', service_id: SERVICE_ID, preferred_time: 'السبت', caller_id: '+962791110000' }) });
    expect((await b.json()).result).toContain('تم تسجيل');
    const ev = await until(async () => (await pull()).find((e) => e.type === 'booking_request' && e.conversation.channel === 'PHONE'));
    expect(ev.phone).toBe('+962791110000');
  });

  it('caller details at call start (switch on/off honoured)', async () => {
    const r = await (await fetch(`${BASE}/voice/initiation?key=voice-key`, { method: 'POST', body: JSON.stringify({ caller_id: '+962791110000' }) })).json();
    expect(r.dynamic_variables).toEqual({ customer_name: 'منى', agent_mode: 'normal' });
  });

  it('post-call webhook: signed by ElevenLabs, stored once, reported to the clinic', async () => {
    const payload = JSON.stringify({ type: 'post_call_transcription', event_timestamp: Math.floor(Date.now() / 1000), data: {
      agent_id: 'a1', conversation_id: 'conv_123', status: 'done',
      transcript: [{ role: 'agent', message: 'أهلاً، معك المساعد الذكي', time_in_call_secs: 0 }, { role: 'user', message: 'بدي موعد', time_in_call_secs: 4 }],
      metadata: { start_time_unix_secs: Math.floor(Date.now() / 1000) - 120, call_duration_secs: 120 },
      analysis: { transcript_summary: 'طلب موعد علاج طبيعي', call_successful: 'success' },
      conversation_initiation_client_data: { dynamic_variables: { system__caller_id: '+962791110000' } },
    } });
    const t = Math.floor(Date.now() / 1000);
    const sig = `t=${t},v0=${createHmac('sha256', 'el-secret').update(`${t}.${payload}`).digest('hex')}`;
    expect((await fetch(`${BASE}/voice/post-call`, { method: 'POST', body: payload, headers: { 'elevenlabs-signature': `t=${t},v0=bad` } })).status).toBe(401);
    expect((await fetch(`${BASE}/voice/post-call`, { method: 'POST', body: payload, headers: { 'elevenlabs-signature': sig } })).status).toBe(200);
    expect((await fetch(`${BASE}/voice/post-call`, { method: 'POST', body: payload, headers: { 'elevenlabs-signature': sig } })).status).toBe(200);
    const evs = await until(async () => { const e = await pull(); return e.some((x) => x.type === 'call') && e; });
    expect(evs.filter((e) => e.type === 'call')).toHaveLength(1);
    const call = evs.find((e) => e.type === 'call');
    expect(call.summary).toBe('طلب موعد علاج طبيعي');
    expect(call.durationSec).toBe(120);
    expect(evs.filter((e) => e.type === 'usage' && e.agent === 'voice')).toHaveLength(1);
  });

  it('setup page data: prompt, first message, tools with URLs', async () => {
    const r = await (await sync('/sync/voice-setup')).json();
    expect(r.firstMessage).toBe('أهلاً، معك المساعد الذكي للعيادة.');
    expect(r.tools.map((t: { name: string }) => t.name)).toContain('search_knowledge');
    expect(r.tools[0].url).toBe(`${BASE}/voice/tools/save_lead_info`);
    expect(r.systemPrompt).toContain(SERVICE_ID);
  });
});

describe('spending cap', () => {
  it('when the daily cap is reached the agent stops, the customer gets the handoff message, the clinic an alert', async () => {
    await put('/sync/snapshot', snapshot({ social: { enabled: true, model: 'claude-sonnet-5-5', dailyCapUsd: 0, whatsapp: true, messenger: true, instagram: true } }));
    mock.ai.length = 0;
    mock.sends.length = 0;
    await webhook(wa('962790000009', 'wamid.c1', { type: 'text', text: { body: 'مرحبا' } }));
    const s = await until(async () => mock.sends.find((x) => x.body.to === '962790000009'));
    expect(s.body.text.body).toBe('رح أحوّلك لزميل.');
    expect(mock.ai.length).toBe(0);
    const a = await until(async () => (await pull()).find((e) => e.type === 'alert' && e.kind === 'cap'));
    expect(a).toBeTruthy();
  });
});
