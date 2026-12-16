import type { Env, Secrets, Snapshot } from './env';
import { type Incoming, SendError, download, send, transcribe } from './meta';
import { type AgentResult, runAgent, toMessages } from './agent';
import { type Conversation, addMessage, addUsage, convInfo, emit, getConversation, history, memoryOf, msgInfo, saveMemory, setMode, upsertConversation, usageToday } from './store';
import { dayIn, getSecrets, getSnapshot, keywordHits, kvSet, norm, now, sleep } from './util';

const b64 = (buf: ArrayBuffer) => {
  let s = '';
  const u = new Uint8Array(buf);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Images are given to the model for this answer only; they are never stored in the cloud. */
type Images = Map<string, { data: string; mime: string }>;

/** Handles one item of a Meta webhook. Safe to run twice for the same item (duplicates are ignored). */
export async function handleIncoming(env: Env, item: Incoming) {
  const secrets = await getSecrets(env);
  await kvSet(env, `last:${item.channel}`, now());

  if (item.kind === 'status') {
    const row = await env.DB.prepare('SELECT m.*, c.test FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.platform_id = ?').bind(item.platformId).first<{ id: string; conversation_id: string; test: number }>();
    if (!row) {
      // A message the clinic started (invoice thanks, campaign…): its status goes back under the clinic's ref.
      const n = await env.DB.prepare('SELECT ref FROM notifications WHERE platform_id = ?').bind(item.platformId).first<{ ref: string }>();
      if (!n) return;
      await env.DB.prepare('UPDATE notifications SET status = ? WHERE ref = ?').bind(item.status ?? null, n.ref).run();
      if (item.status === 'failed' || item.status === 'read' || item.status === 'delivered') {
        await emit(env, null, 'notify_status', { ref: n.ref, platformId: item.platformId, status: item.status, error: item.error ?? null, at: item.at }, `nst:${item.platformId}:${item.status}`);
      }
      return;
    }
    await env.DB.prepare('UPDATE messages SET status = ? WHERE id = ?').bind(item.status ?? null, row.id).run();
    if (item.status === 'failed' || item.status === 'read' || item.status === 'delivered') {
      await emit(env, { id: row.conversation_id, test: row.test }, 'status', { messageId: row.id, platformId: item.platformId, status: item.status, error: item.error ?? null }, `st:${item.platformId}:${item.status}`);
    }
    return;
  }

  const conv = await upsertConversation(env, item.channel, item.externalId, { displayName: item.displayName, phone: item.channel === 'WHATSAPP' ? item.externalId : null });

  if (item.kind === 'echo') {
    // Our own replies come back as echoes: already stored under the same id, or sent by our app.
    if (item.appId && secrets.metaAppId && item.appId === secrets.metaAppId) return;
    const m = await addMessage(env, { conversation_id: conv.id, platform_id: item.platformId, direction: 'OUT', author: 'STAFF', type: item.type === 'text' ? 'text' : 'other', body: item.text ?? null, meta: { via: 'app' }, created_at: item.at });
    if (!m) return;
    // A person answered from the WhatsApp Business app / page inbox: the agent stays quiet in this conversation.
    await setMode(env, conv.id, 'HUMAN');
    await emit(env, conv, 'message', { conversation: { ...convInfo(conv), mode: 'HUMAN' }, message: msgInfo(m) });
    return;
  }

  const images: Images = new Map();
  let body = item.text ?? null;
  let meta: Record<string, unknown> | undefined;
  let media: { bytes: ArrayBuffer; mime: string } | null = null;
  if (item.type === 'audio' || item.type === 'image') media = await download(env, secrets, item);
  if (item.type === 'audio') {
    const t = media ? await transcribe(env, secrets, media) : null;
    body = t;
    meta = { transcribed: Boolean(t) };
  }
  const m = await addMessage(env, { conversation_id: conv.id, platform_id: item.platformId, direction: 'IN', author: 'CUSTOMER', type: item.type, body, meta, created_at: item.at });
  if (!m) return; // duplicate webhook
  if (item.type === 'image' && media && media.bytes.byteLength < 4_500_000 && /^image\/(jpeg|png|gif|webp)$/.test(media.mime)) images.set(m.id, { data: b64(media.bytes), mime: media.mime });
  const fresh = (await getConversation(env, conv.id))!;
  await emit(env, fresh, 'message', { conversation: convInfo(fresh), message: msgInfo(m) });

  const wait = Number(env.DEBOUNCE_MS ?? 2500);
  if (wait > 0) {
    await sleep(wait);
    // Several quick messages → one answer, given after the last one.
    const last = await env.DB.prepare("SELECT id FROM messages WHERE conversation_id = ? AND direction = 'IN' ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(conv.id).first<{ id: string }>();
    if (last && last.id !== m.id) return;
  }
  await respond(env, secrets, await getSnapshot(env), conv.id, images);
}

export interface RespondOutcome { replies: string[]; actions: AgentResult['actions']; costUsd: number; mode: string; skipped?: string }

const channelOn = (s: Snapshot, c: Conversation) => {
  const cfg = s.config.social;
  if (c.channel === 'TEST') return true;
  if (!cfg.enabled) return false;
  return c.channel === 'WHATSAPP' ? cfg.whatsapp : c.channel === 'MESSENGER' ? cfg.messenger : c.channel === 'INSTAGRAM' ? cfg.instagram : false;
};

/** Sends (or, in a test chat, only stores) an outgoing message and reports it to the clinic. */
async function deliver(env: Env, secrets: Secrets, conv: Conversation, text: string, author: 'AGENT' | 'SYSTEM') {
  let ids: string[] = [];
  if (conv.channel !== 'TEST') ids = await send(env, secrets, conv.channel, conv.external_id, { text });
  const m = await addMessage(env, { conversation_id: conv.id, platform_id: ids[0] || null, direction: 'OUT', author, type: 'text', body: text, status: conv.channel === 'TEST' ? null : 'sent' });
  if (m) await emit(env, conv, 'message', { conversation: convInfo((await getConversation(env, conv.id))!), message: msgInfo(m) });
  return text;
}

async function alert(env: Env, conv: Conversation, kind: string, message: string) {
  await emit(env, conv, 'alert', { conversation: convInfo(conv), kind, message });
}

/**
 * Decides and sends the answer to the latest customer messages. Code-level safety comes first (emergency words,
 * stop words, spending cap, agent switched off, staff took over); only then is the AI asked.
 */
export async function respond(env: Env, secrets: Secrets, s: Snapshot, conversationId: string, images: Images = new Map()): Promise<RespondOutcome> {
  let conv = (await getConversation(env, conversationId))!;
  const out: RespondOutcome = { replies: [], actions: [], costUsd: 0, mode: conv.mode };
  if (!channelOn(s, conv)) return { ...out, skipped: 'agent_off' };
  if (conv.mode === 'HUMAN') return { ...out, skipped: 'human' };

  const hist = await history(env, conv.id, 30);
  const lastOut = [...hist].reverse().findIndex((m) => m.direction === 'OUT');
  const pending = (lastOut === -1 ? hist : hist.slice(hist.length - lastOut)).filter((m) => m.direction === 'IN');
  if (!pending.length) return { ...out, skipped: 'nothing_new' };
  const newText = pending.map((m) => m.body ?? '').join('\n');

  // 1. Emergency words: checked by code, never left to the AI.
  if (keywordHits(newText, s.config.emergencyKeywords).length) {
    await setMode(env, conv.id, 'HUMAN');
    conv = (await getConversation(env, conv.id))!;
    out.replies.push(await deliver(env, secrets, conv, s.config.emergencyMessage, 'SYSTEM'));
    await emit(env, conv, 'handoff', { conversation: convInfo(conv), reason: `كلمات طارئة: ${keywordHits(newText, s.config.emergencyKeywords).join('، ')}`, urgent: true });
    return { ...out, mode: 'HUMAN' };
  }

  // 2. "Stop" as the whole message: no more marketing, said once and respected.
  const last = norm(pending[pending.length - 1].body ?? '');
  if (last && s.config.stopKeywords.some((k) => norm(k) === last)) {
    await saveMemory(env, conv.id, { doNotContact: true });
    await emit(env, conv, 'dnc', { conversation: convInfo(conv) });
    out.replies.push(await deliver(env, secrets, conv, 'تم، ما رح نبعتلك رسائل تسويقية. إذا احتجت إشي احكينا بأي وقت.', 'SYSTEM'));
    return out;
  }

  // 3. Daily spending cap.
  const day = dayIn(s.config.timezone);
  const agentKey = conv.test ? 'social_test' : 'social';
  if (!conv.test && (await usageToday(env, day, 'social')) >= s.config.social.dailyCapUsd) {
    const mem = memoryOf(conv);
    await setMode(env, conv.id, 'HUMAN');
    if (mem.capNoticeDay !== day) {
      await saveMemory(env, conv.id, { capNoticeDay: day });
      out.replies.push(await deliver(env, secrets, conv, s.config.handoffMessage, 'SYSTEM'));
    }
    await emit(env, conv, 'alert', { conversation: convInfo(conv), kind: 'cap', message: 'وصل الوكيل لسقف الإنفاق اليومي وتحوّلت المحادثات للموظفين' }, `cap:${day}:${conv.id}`);
    return { ...out, mode: 'HUMAN', skipped: 'cap' };
  }

  // 4. The AI answer.
  let r: AgentResult;
  try {
    r = await runAgent(env, secrets, s, conv, s.config.social.model, toMessages(hist, images));
  } catch (e) {
    await setMode(env, conv.id, 'HUMAN');
    conv = (await getConversation(env, conv.id))!;
    out.replies.push(await deliver(env, secrets, conv, s.config.handoffMessage, 'SYSTEM').catch(() => s.config.handoffMessage));
    await alert(env, conv, 'agent_error', `تعذّر رد الوكيل: ${(e as Error).message}`.slice(0, 500));
    return { ...out, mode: 'HUMAN', skipped: 'error' };
  }
  await addUsage(env, day, agentKey, { cost: r.costUsd, input: r.usage.input, output: r.usage.output, cacheRead: r.usage.cacheRead });
  if (!conv.test) await emit(env, null, 'usage', { day, agent: 'social', costUsd: r.costUsd, input: r.usage.input, output: r.usage.output, cacheRead: r.usage.cacheRead, model: r.model });
  out.actions = r.actions;
  out.costUsd = r.costUsd;

  conv = (await getConversation(env, conv.id))!;
  let text = r.text;
  if (r.refused) {
    await setMode(env, conv.id, 'HUMAN');
    await emit(env, conv, 'handoff', { conversation: { ...convInfo(conv), mode: 'HUMAN' }, reason: 'رفض النموذج الإجابة (سياسة أمان)', urgent: false });
    conv = (await getConversation(env, conv.id))!;
    text = s.config.handoffMessage;
  }
  if (!text && conv.mode === 'HUMAN') text = s.config.handoffMessage;
  if (!text) return { ...out, mode: conv.mode, skipped: 'empty' };
  if (!conv.disclosed) {
    text = `${s.config.disclosure}\n\n${text}`;
    await env.DB.prepare('UPDATE conversations SET disclosed = 1 WHERE id = ?').bind(conv.id).run();
  }
  try {
    out.replies.push(await deliver(env, secrets, conv, text, 'AGENT'));
  } catch (e) {
    await alert(env, conv, 'send_failed', e instanceof SendError ? e.message : String(e));
  }
  return { ...out, mode: conv.mode };
}
