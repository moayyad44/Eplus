import type { Channel, Env, Secrets } from './env';
import { hmacHex, safeEqual } from './util';

/** Normalised incoming item from any Meta channel. */
export interface Incoming {
  kind: 'message' | 'echo' | 'status';
  channel: Exclude<Channel, 'PHONE' | 'TEST'>;
  /** The customer: wa_id / PSID / IGSID. */
  externalId: string;
  displayName?: string | null;
  platformId: string;
  at: number;
  type: 'text' | 'audio' | 'image' | 'other';
  text?: string;
  /** WhatsApp media id, or a direct URL for Messenger / Instagram attachments. */
  mediaId?: string;
  mediaUrl?: string;
  mime?: string;
  status?: string;
  error?: string;
  /** For echoes: the app that sent it (our own sends come back as echoes too). */
  appId?: string | null;
}

const graph = (env: Env, s: Secrets) => `${env.GRAPH_BASE ?? 'https://graph.facebook.com'}/${s.graphVersion || 'v24.0'}`;

/** Meta signs every webhook with the app secret (X-Hub-Signature-256). Anything else is refused. */
export async function verifySignature(secret: string, raw: string, header: string | null) {
  if (!header?.startsWith('sha256=')) return false;
  return safeEqual(header.slice(7), await hmacHex(secret, raw));
}

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function waMessage(m: Any, names: Map<string, string>): Incoming {
  const base = { kind: 'message' as const, channel: 'WHATSAPP' as const, externalId: String(m.from), displayName: names.get(String(m.from)) ?? null, platformId: String(m.id), at: Number(m.timestamp) * 1000 || Date.now() };
  switch (m.type) {
    case 'text': return { ...base, type: 'text', text: m.text?.body ?? '' };
    case 'button': return { ...base, type: 'text', text: m.button?.text ?? '' };
    case 'interactive': return { ...base, type: 'text', text: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '' };
    case 'audio': return { ...base, type: 'audio', mediaId: m.audio?.id, mime: m.audio?.mime_type };
    case 'image': return { ...base, type: 'image', mediaId: m.image?.id, mime: m.image?.mime_type, text: m.image?.caption ?? '' };
    default: return { ...base, type: 'other', text: `[${m.type}]` };
  }
}

function pageMessage(channel: 'MESSENGER' | 'INSTAGRAM', e: Any, businessIds: Set<string>): Incoming | null {
  const msg = e.message;
  if (!msg && e.postback) {
    return { kind: 'message', channel, externalId: String(e.sender.id), platformId: `pb:${e.sender.id}:${e.timestamp}`, at: Number(e.timestamp) || Date.now(), type: 'text', text: e.postback.title ?? '' };
  }
  if (!msg?.mid) return null;
  const echo = Boolean(msg.is_echo) || businessIds.has(String(e.sender?.id));
  const customer = String(echo ? e.recipient.id : e.sender.id);
  const att = (msg.attachments as Any[] | undefined)?.[0];
  const base = { kind: echo ? 'echo' as const : 'message' as const, channel, externalId: customer, platformId: String(msg.mid), at: Number(e.timestamp) || Date.now(), appId: msg.app_id ? String(msg.app_id) : null };
  if (msg.text) return { ...base, type: 'text', text: msg.text };
  if (att?.type === 'audio') return { ...base, type: 'audio', mediaUrl: att.payload?.url };
  if (att?.type === 'image') return { ...base, type: 'image', mediaUrl: att.payload?.url, text: '' };
  return { ...base, type: 'other', text: att ? `[${att.type}]` : '' };
}

/** Turns one webhook body into the items it carries (WhatsApp, Messenger or Instagram). */
export function parseWebhook(body: Any, s: Secrets): Incoming[] {
  const out: Incoming[] = [];
  if (body.object === 'whatsapp_business_account') {
    for (const entry of body.entry ?? []) {
      for (const ch of entry.changes ?? []) {
        const v = ch.value ?? {};
        if (ch.field === 'smb_message_echoes') {
          // Coexistence: a reply typed by staff in the WhatsApp Business app on the same number.
          for (const m of v.message_echoes ?? []) {
            out.push({ kind: 'echo', channel: 'WHATSAPP', externalId: String(m.to), platformId: String(m.id), at: Number(m.timestamp) * 1000 || Date.now(), type: m.type === 'text' ? 'text' : 'other', text: m.text?.body ?? `[${m.type}]` });
          }
          continue;
        }
        if (ch.field !== 'messages') continue;
        if (s.waPhoneNumberId && v.metadata?.phone_number_id && String(v.metadata.phone_number_id) !== s.waPhoneNumberId) continue;
        const names = new Map<string, string>((v.contacts ?? []).map((c: Any) => [String(c.wa_id), c.profile?.name ?? '']));
        for (const m of v.messages ?? []) out.push(waMessage(m, names));
        for (const st of v.statuses ?? []) {
          out.push({ kind: 'status', channel: 'WHATSAPP', externalId: String(st.recipient_id), platformId: String(st.id), at: Number(st.timestamp) * 1000 || Date.now(), type: 'other', status: st.status, error: st.errors?.[0] ? `${st.errors[0].code}: ${st.errors[0].title ?? st.errors[0].message ?? ''}` : undefined });
        }
      }
    }
  } else if (body.object === 'page' || body.object === 'instagram') {
    const channel = body.object === 'page' ? 'MESSENGER' : 'INSTAGRAM';
    const business = new Set([s.pageId, s.igAccountId].filter(Boolean).map(String));
    for (const entry of body.entry ?? []) {
      business.add(String(entry.id));
      for (const e of entry.messaging ?? []) {
        if (e.read || e.delivery || e.reaction) continue;
        const m = pageMessage(channel, e, business);
        if (m) out.push(m);
      }
    }
  }
  return out;
}

export class SendError extends Error {
  constructor(message: string, public code?: string | number) { super(message); }
}

async function post(url: string, token: string, body: unknown) {
  const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = (await r.json().catch(() => ({}))) as Any;
  if (!r.ok || data.error) throw new SendError(data.error?.message ?? `HTTP ${r.status}`, data.error?.code);
  return data;
}

/** Splits long replies at line breaks (Messenger allows 2000 characters, WhatsApp 4096). */
export function chunks(text: string, max: number) {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
    if (cut < max / 2) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export interface SendOptions { text?: string; template?: { name: string; language: string; params?: string[] }; humanAgentTag?: boolean }

/** Sends through the channel's official API. Returns the platform message ids. */
export async function send(env: Env, s: Secrets, channel: Channel, to: string, o: SendOptions): Promise<string[]> {
  if (channel === 'WHATSAPP') {
    if (!s.waToken || !s.waPhoneNumberId) throw new SendError('مفاتيح واتساب غير مُدخلة');
    const url = `${graph(env, s)}/${s.waPhoneNumberId}/messages`;
    if (o.template) {
      const t = o.template;
      const d = await post(url, s.waToken, {
        messaging_product: 'whatsapp', to, type: 'template',
        template: { name: t.name, language: { code: t.language }, ...(t.params?.length && { components: [{ type: 'body', parameters: t.params.map((p) => ({ type: 'text', text: p })) }] }) },
      });
      return [String(d.messages?.[0]?.id ?? '')];
    }
    const ids: string[] = [];
    for (const part of chunks(o.text ?? '', 4000)) {
      const d = await post(url, s.waToken, { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: part, preview_url: false } });
      ids.push(String(d.messages?.[0]?.id ?? ''));
    }
    return ids;
  }
  if (channel === 'MESSENGER' || channel === 'INSTAGRAM') {
    if (!s.pageToken) throw new SendError('مفتاح صفحة فيسبوك غير مُدخل');
    if (o.template) throw new SendError('القوالب متاحة لواتساب فقط');
    const ids: string[] = [];
    for (const part of chunks(o.text ?? '', 1900)) {
      const d = await post(`${graph(env, s)}/me/messages`, s.pageToken, {
        recipient: { id: to },
        ...(o.humanAgentTag ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' } : { messaging_type: 'RESPONSE' }),
        message: { text: part },
      });
      ids.push(String(d.message_id ?? ''));
    }
    return ids;
  }
  throw new SendError('قناة لا ترسل رسائل');
}

/** Downloads a customer's photo / voice note (WhatsApp media id or a Messenger/Instagram attachment URL). */
export async function download(env: Env, s: Secrets, m: Pick<Incoming, 'mediaId' | 'mediaUrl'>): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  try {
    let url = m.mediaUrl;
    let headers: Record<string, string> = {};
    if (m.mediaId) {
      if (!s.waToken) return null;
      headers = { authorization: `Bearer ${s.waToken}` };
      const meta = (await (await fetch(`${graph(env, s)}/${m.mediaId}`, { headers })).json()) as Any;
      url = meta.url;
    }
    if (!url) return null;
    const r = await fetch(url, { headers });
    if (!r.ok) return null;
    const len = Number(r.headers.get('content-length') ?? 0);
    if (len > 8_000_000) return null;
    return { bytes: await r.arrayBuffer(), mime: (r.headers.get('content-type') ?? 'application/octet-stream').split(';')[0] };
  } catch {
    return null;
  }
}

/** Voice note → text (ElevenLabs speech-to-text), only when the clinic entered an ElevenLabs key. */
export async function transcribe(env: Env, s: Secrets, audio: { bytes: ArrayBuffer; mime: string }): Promise<string | null> {
  if (!s.elevenlabsKey) return null;
  try {
    const form = new FormData();
    form.append('model_id', 'scribe_v1');
    form.append('language_code', 'ara');
    form.append('file', new Blob([audio.bytes], { type: audio.mime }), 'voice');
    const r = await fetch(`${env.ELEVEN_BASE ?? 'https://api.elevenlabs.io'}/v1/speech-to-text`, { method: 'POST', headers: { 'xi-api-key': s.elevenlabsKey }, body: form });
    if (!r.ok) return null;
    const d = (await r.json()) as Any;
    return typeof d.text === 'string' && d.text.trim() ? d.text.trim() : null;
  } catch {
    return null;
  }
}
