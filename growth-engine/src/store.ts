import type { Channel, Env, Mode } from './env';
import { now, uid } from './util';

export interface Conversation {
  id: string;
  channel: Channel;
  external_id: string;
  display_name: string | null;
  phone: string | null;
  mode: Mode;
  memory: string;
  disclosed: number;
  test: number;
  last_inbound_at: number | null;
  last_message_at: number;
  created_at: number;
}

export interface Memory {
  name?: string;
  phone?: string;
  serviceId?: string;
  serviceName?: string;
  interest?: number;
  notes?: string;
  booking?: { serviceId?: string; preferredTime?: string; note?: string; at: number };
  doNotContact?: boolean;
  consent?: boolean;
  capNoticeDay?: string;
}

export interface StoredMessage {
  id: string;
  conversation_id: string;
  platform_id: string | null;
  direction: 'IN' | 'OUT';
  author: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';
  type: string;
  body: string | null;
  meta: string | null;
  status: string | null;
  created_at: number;
}

export const memoryOf = (c: Conversation): Memory => {
  try {
    return JSON.parse(c.memory || '{}') as Memory;
  } catch {
    return {};
  }
};

export async function getConversation(env: Env, id: string) {
  return env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(id).first<Conversation>();
}

/** One conversation per person per channel (INSERT … ON CONFLICT: two webhooks at once never make two). */
export async function upsertConversation(env: Env, channel: Channel, externalId: string, extra: { displayName?: string | null; phone?: string | null; test?: boolean } = {}) {
  const t = now();
  await env.DB.prepare(
    `INSERT INTO conversations (id, channel, external_id, display_name, phone, test, last_message_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(channel, external_id) DO UPDATE SET
       display_name = COALESCE(conversations.display_name, excluded.display_name),
       phone = COALESCE(conversations.phone, excluded.phone)`,
  ).bind(uid(), channel, externalId, extra.displayName ?? null, extra.phone ?? null, extra.test ? 1 : 0, t, t).run();
  return (await env.DB.prepare('SELECT * FROM conversations WHERE channel = ? AND external_id = ?').bind(channel, externalId).first<Conversation>())!;
}

export async function setMode(env: Env, id: string, mode: Mode) {
  await env.DB.prepare('UPDATE conversations SET mode = ? WHERE id = ?').bind(mode, id).run();
}

export async function saveMemory(env: Env, id: string, patch: Partial<Memory>) {
  const c = await getConversation(env, id);
  if (!c) return {};
  const m = { ...memoryOf(c), ...patch };
  await env.DB.prepare('UPDATE conversations SET memory = ? WHERE id = ?').bind(JSON.stringify(m), id).run();
  return m;
}

/** Stores a message; returns null when the same platform message was already stored (duplicate webhook). */
export async function addMessage(env: Env, m: Omit<StoredMessage, 'id' | 'created_at' | 'status' | 'meta'> & { meta?: unknown; status?: string | null; created_at?: number }) {
  const id = uid();
  const t = m.created_at ?? now();
  const r = await env.DB.prepare(
    `INSERT INTO messages (id, conversation_id, platform_id, direction, author, type, body, meta, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(platform_id) DO NOTHING`,
  ).bind(id, m.conversation_id, m.platform_id, m.direction, m.author, m.type, m.body, m.meta === undefined ? null : JSON.stringify(m.meta), m.status ?? null, t).run();
  if (!r.meta.changes) return null;
  await env.DB.prepare(`UPDATE conversations SET last_message_at = ?${m.direction === 'IN' ? ', last_inbound_at = ?' : ''} WHERE id = ?`)
    .bind(...(m.direction === 'IN' ? [t, t, m.conversation_id] : [t, m.conversation_id])).run();
  return (await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(id).first<StoredMessage>())!;
}

export async function history(env: Env, conversationId: string, limit = 30) {
  const r = await env.DB.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?').bind(conversationId, limit).all<StoredMessage>();
  return r.results.reverse();
}

/** Puts an event in the outbox read by EmergencyPlus. A stable id makes retries harmless. Test chats emit nothing. */
export async function emit(env: Env, conv: Pick<Conversation, 'id' | 'test'> | null, type: string, payload: object, id?: string) {
  if (conv?.test) return;
  await env.DB.prepare('INSERT INTO events (id, type, conversation_id, payload, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
    .bind(id ?? uid(), type, conv?.id ?? null, JSON.stringify(payload), now()).run();
}

/** Conversation summary sent with every event so the clinic can file it without asking back. */
export const convInfo = (c: Conversation) => ({
  id: c.id, channel: c.channel, externalId: c.external_id, displayName: c.display_name, phone: c.phone, mode: c.mode, lastInboundAt: c.last_inbound_at,
});

export const msgInfo = (m: StoredMessage) => ({
  id: m.id, platformId: m.platform_id, direction: m.direction, author: m.author, type: m.type, body: m.body, meta: m.meta ? JSON.parse(m.meta) : null, status: m.status, at: m.created_at,
});

export async function addUsage(env: Env, day: string, agent: string, u: { cost: number; input: number; output: number; cacheRead: number }) {
  await env.DB.prepare(
    `INSERT INTO usage (day, agent, cost_usd, input_tokens, output_tokens, cache_read, calls) VALUES (?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(day, agent) DO UPDATE SET cost_usd = cost_usd + excluded.cost_usd, input_tokens = input_tokens + excluded.input_tokens,
       output_tokens = output_tokens + excluded.output_tokens, cache_read = cache_read + excluded.cache_read, calls = calls + 1`,
  ).bind(day, agent, u.cost, u.input, u.output, u.cacheRead).run();
}

export async function usageToday(env: Env, day: string, agent: string) {
  const r = await env.DB.prepare('SELECT cost_usd FROM usage WHERE day = ? AND agent = ?').bind(day, agent).first<{ cost_usd: number }>();
  return r?.cost_usd ?? 0;
}
