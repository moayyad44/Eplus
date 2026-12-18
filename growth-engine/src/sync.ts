import type { Env, Secrets, Snapshot } from './env';
import { SendError, send } from './meta';
import { respond } from './inbound';
import { addMessage, convInfo, emit, getConversation, history, msgInfo, setMode, upsertConversation } from './store';
import { DEFAULT_CONFIG, dayIn, getSecrets, getSnapshot, json, kvGet, kvSet, safeEqual, setSecrets } from './util';
import { voiceSetup } from './voice';

/**
 * API used only by EmergencyPlus (it always calls out; nothing here can reach the clinic).
 * Every call carries the sync secret entered in EmergencyPlus's connection screen.
 */
export const syncAuthorized = (env: Env, req: Request) => {
  const h = req.headers.get('authorization') ?? '';
  return Boolean(env.SYNC_SECRET && env.SYNC_SECRET.length >= 32) && h.startsWith('Bearer ') && safeEqual(h.slice(7), env.SYNC_SECRET);
};

const DAY = 86_400_000;
const SECRET_KEYS: (keyof Secrets)[] = ['anthropicKey', 'metaAppSecret', 'metaVerifyToken', 'metaAppId', 'waToken', 'waPhoneNumberId', 'pageId', 'pageToken', 'igAccountId', 'elevenlabsKey', 'voiceToolSecret', 'voiceWebhookSecret', 'graphVersion'];

export async function handleSync(env: Env, req: Request, path: string, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const body = req.method === 'GET' ? {} : ((await req.json().catch(() => ({}))) as Record<string, any>); // eslint-disable-line @typescript-eslint/no-explicit-any

  switch (`${req.method} ${path}`) {
    case 'GET /sync/status': {
      const [secrets, snap] = await Promise.all([getSecrets(env), getSnapshot(env)]);
      const day = dayIn(snap.config.timezone);
      const usage = await env.DB.prepare('SELECT agent, cost_usd, calls FROM usage WHERE day = ?').bind(day).all<{ agent: string; cost_usd: number; calls: number }>();
      const last = Object.fromEntries(await Promise.all(['WHATSAPP', 'MESSENGER', 'INSTAGRAM', 'PHONE'].map(async (c) => [c, await kvGet<number>(env, `last:${c}`)])));
      const pending = await env.DB.prepare('SELECT COUNT(*) AS n FROM events').first<{ n: number }>();
      return json({
        ok: true, engine: 'eplus-growth-engine', time: Date.now(), snapshotAt: snap.pushedAt || null,
        keys: Object.fromEntries(SECRET_KEYS.map((k) => [k, Boolean(secrets[k])])),
        lastWebhook: last, usageToday: usage.results, pendingEvents: pending?.n ?? 0,
      });
    }
    case 'PUT /sync/snapshot': {
      const snap = body as Snapshot;
      if (!snap || !Array.isArray(snap.services) || !Array.isArray(snap.knowledge) || !snap.config) return json({ error: 'snapshot غير صالح' }, 400);
      snap.config = { ...DEFAULT_CONFIG, ...snap.config };
      await kvSet(env, 'snapshot', snap);
      return json({ ok: true });
    }
    case 'PUT /sync/secrets': {
      // Partial update: a key left out stays, null clears it. Values are never sent back.
      const cur = await getSecrets(env);
      for (const k of SECRET_KEYS) if (k in body) cur[k] = body[k] ? String(body[k]).trim() : null;
      await setSecrets(env, cur);
      return json({ ok: true, keys: Object.fromEntries(SECRET_KEYS.map((k) => [k, Boolean(cur[k])])) });
    }
    case 'GET /sync/pull': {
      // The clinic says up to where it has safely stored; those events are deleted here, the next ones returned.
      const after = Math.max(0, Number(url.searchParams.get('after') ?? 0) || 0);
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 200) || 200));
      if (after > 0) await env.DB.prepare('DELETE FROM events WHERE seq <= ?').bind(after).run();
      const r = await env.DB.prepare('SELECT seq, id, type, payload, created_at FROM events WHERE seq > ? ORDER BY seq LIMIT ?').bind(after, limit).all<{ seq: number; id: string; type: string; payload: string; created_at: number }>();
      return json({ events: r.results.map((e) => ({ seq: e.seq, id: e.id, type: e.type, at: e.created_at, ...JSON.parse(e.payload) })), more: r.results.length === limit });
    }
    case 'POST /sync/send': {
      const conv = body.conversationId ? await getConversation(env, String(body.conversationId)) : null;
      if (!conv || conv.test) return json({ error: 'المحادثة غير موجودة على المحرّك' }, 404);
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      const template = body.template as { name: string; language: string; params?: string[] } | undefined;
      if (!text && !template) return json({ error: 'الرسالة فارغة' }, 400);
      const age = conv.last_inbound_at ? Date.now() - conv.last_inbound_at : Infinity;
      const author = body.author === 'SYSTEM' ? 'SYSTEM' : 'STAFF';
      let humanAgentTag = false;
      if (conv.channel === 'PHONE') return json({ error: 'لا يمكن إرسال رسالة لمكالمة هاتفية' }, 400);
      if (!template && age > DAY) {
        // Meta rules: free text only within 24h of the customer's last message. Messenger/Instagram allow a human
        // reply up to 7 days with the HUMAN_AGENT tag; WhatsApp needs an approved template.
        if (conv.channel !== 'WHATSAPP' && author === 'STAFF' && age <= 7 * DAY) humanAgentTag = true;
        else return json({ error: conv.channel === 'WHATSAPP' ? 'مرّ أكثر من 24 ساعة على آخر رسالة من العميل: واتساب يسمح فقط برسالة قالب معتمد' : 'انتهت مهلة الرد المسموحة من ميتا لهذه المحادثة', code: 'WINDOW_CLOSED' }, 409);
      }
      if (template && conv.channel !== 'WHATSAPP') return json({ error: 'القوالب لواتساب فقط' }, 400);
      try {
        const secrets = await getSecrets(env);
        const ids = await send(env, secrets, conv.channel, conv.external_id, { text, template, humanAgentTag });
        const m = await addMessage(env, {
          conversation_id: conv.id, platform_id: ids[0] || null, direction: 'OUT', author, type: template ? 'template' : 'text',
          body: text || `[قالب: ${template!.name}]${template!.params?.length ? ` ${template!.params.join(' | ')}` : ''}`, meta: { by: body.staffName ?? null, ref: body.ref ?? null }, status: 'sent',
        });
        if (m) await emit(env, conv, 'message', { conversation: convInfo((await getConversation(env, conv.id))!), message: msgInfo(m) });
        return json({ ok: true, message: m ? msgInfo(m) : null });
      } catch (e) {
        return json({ error: e instanceof SendError ? `رفضت ميتا الإرسال: ${e.message}` : String(e), code: 'SEND_FAILED' }, 502);
      }
    }
    case 'POST /sync/notify': {
      // A message started by the clinic to a patient's number: always an approved template (Meta's rule for the first
      // message). Idempotent by ref: asking again for the same ref returns the first result without sending.
      const ref = typeof body.ref === 'string' ? body.ref.trim().slice(0, 120) : '';
      const to = typeof body.to === 'string' ? body.to.replace(/\D/g, '') : '';
      const template = body.template as { name?: string; language?: string; params?: unknown[] } | undefined;
      if (!ref) return json({ error: 'ref مطلوب' }, 400);
      if (!/^\d{8,15}$/.test(to)) return json({ error: 'رقم الهاتف غير صالح', code: 'BAD_NUMBER' }, 400);
      if (!template?.name || !template.language) return json({ error: 'اسم القالب ولغته مطلوبان', code: 'NO_TEMPLATE' }, 400);
      const done = await env.DB.prepare('SELECT platform_id, status FROM notifications WHERE ref = ?').bind(ref).first<{ platform_id: string | null; status: string | null }>();
      if (done) return json({ ok: true, platformId: done.platform_id, status: done.status, duplicate: true });
      try {
        const secrets = await getSecrets(env);
        const params = (template.params ?? []).map((p) => String(p ?? '').replace(/\s*\n\s*/g, ' ').trim() || '-');
        const ids = await send(env, secrets, 'WHATSAPP', to, { template: { name: template.name, language: template.language, params } });
        await env.DB.prepare('INSERT INTO notifications (ref, platform_id, to_number, status, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(ref) DO NOTHING')
          .bind(ref, ids[0] || null, to, 'sent', Date.now()).run();
        return json({ ok: true, platformId: ids[0] || null, status: 'sent' });
      } catch (e) {
        return json({ error: e instanceof SendError ? `رفضت ميتا الإرسال: ${e.message}` : String(e), code: 'SEND_FAILED' }, 502);
      }
    }
    case 'POST /sync/mode': {
      const conv = await getConversation(env, String(body.conversationId ?? ''));
      if (!conv) return json({ error: 'المحادثة غير موجودة على المحرّك' }, 404);
      const mode = body.mode === 'AGENT' ? 'AGENT' : 'HUMAN';
      await setMode(env, conv.id, mode);
      // Back to the agent: it answers whatever the customer wrote since the last reply.
      if (mode === 'AGENT') ctx.waitUntil(Promise.all([getSecrets(env), getSnapshot(env)]).then(([sec, snap]) => respond(env, sec, snap, conv.id)).catch(() => undefined));
      return json({ ok: true, conversation: convInfo((await getConversation(env, conv.id))!) });
    }
    case 'POST /sync/simulate': {
      // Test chat from EmergencyPlus: the real agent, real knowledge, real AI — nothing is sent to any customer
      // and nothing is recorded as a lead.
      const session = String(body.sessionId ?? '').slice(0, 80);
      if (!session) return json({ error: 'sessionId' }, 400);
      if (body.reset) {
        const old = await env.DB.prepare("SELECT id FROM conversations WHERE channel = 'TEST' AND external_id = ?").bind(session).first<{ id: string }>();
        if (old) {
          await env.DB.prepare('DELETE FROM messages WHERE conversation_id = ?').bind(old.id).run();
          await env.DB.prepare('DELETE FROM conversations WHERE id = ?').bind(old.id).run();
        }
        if (!body.text) return json({ ok: true });
      }
      const text = String(body.text ?? '').trim().slice(0, 2000);
      if (!text) return json({ error: 'اكتب رسالة' }, 400);
      const conv = await upsertConversation(env, 'TEST', session, { test: true, displayName: 'تجربة' });
      await addMessage(env, { conversation_id: conv.id, platform_id: null, direction: 'IN', author: 'CUSTOMER', type: 'text', body: text });
      const [secrets, snap] = await Promise.all([getSecrets(env), getSnapshot(env)]);
      const outcome = await respond(env, secrets, snap, conv.id);
      const fresh = (await getConversation(env, conv.id))!;
      return json({ ...outcome, conversation: { mode: fresh.mode, memory: JSON.parse(fresh.memory) }, messages: (await history(env, conv.id, 50)).map(msgInfo) });
    }
    case 'GET /sync/voice-setup':
      return json(await voiceSetup(env, url.origin));
    default:
      return json({ error: 'not found' }, 404);
  }
}

/** Every 15 minutes: privacy clean-up of finished conversations and old test chats. */
export async function cleanup(env: Env) {
  const snap = await getSnapshot(env);
  const cut = Date.now() - snap.config.retentionDays * DAY;
  const old = await env.DB.prepare('SELECT id FROM conversations WHERE (last_message_at < ?) OR (test = 1 AND last_message_at < ?) LIMIT 500').bind(cut, Date.now() - DAY).all<{ id: string }>();
  for (const c of old.results) {
    await env.DB.batch([env.DB.prepare('DELETE FROM messages WHERE conversation_id = ?').bind(c.id), env.DB.prepare('DELETE FROM conversations WHERE id = ?').bind(c.id)]);
  }
  // Delivery / read of a clinic message arrives within days; the clinic keeps the record itself.
  await env.DB.prepare('DELETE FROM notifications WHERE created_at < ?').bind(Date.now() - 45 * DAY).run();
  await env.DB.prepare('DELETE FROM usage WHERE day < ?').bind(dayIn(snap.config.timezone, new Date(Date.now() - 400 * DAY))).run();
  return old.results.length;
}
