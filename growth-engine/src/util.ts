import type { Env, Secrets, Snapshot } from './env';

const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export const now = () => Date.now();
export const uid = () => crypto.randomUUID();
export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

/** Comparison that takes the same time whatever the input (no guessing a secret byte by byte). */
export function safeEqual(a: string, b: string) {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function hmacHex(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

export async function sha256Hex(data: string) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(data)));
}

async function aesKey(env: Env) {
  const base = await crypto.subtle.importKey('raw', enc.encode(env.SYNC_SECRET), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('eplus-growth'), info: enc.encode('stored-keys') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export async function encrypt(env: Env, plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), enc.encode(plain));
  return `${b64(iv)}.${b64(data)}`;
}

export async function decrypt(env: Env, sealed: string): Promise<string | null> {
  try {
    const [iv, data] = sealed.split('.');
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(env), unb64(data));
    return new TextDecoder().decode(out);
  } catch {
    return null;
  }
}

// ───────────── key/value (snapshot, keys, health) ─────────────

export async function kvGet<T>(env: Env, key: string): Promise<T | null> {
  const row = await env.DB.prepare('SELECT value FROM kv WHERE key = ?').bind(key).first<{ value: string }>();
  return row ? (JSON.parse(row.value) as T) : null;
}

export async function kvSet(env: Env, key: string, value: unknown) {
  await env.DB.prepare('INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(key, JSON.stringify(value), now()).run();
}

export async function getSecrets(env: Env): Promise<Secrets> {
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key = 'secrets'").first<{ value: string }>();
  if (!row) return {};
  const plain = await decrypt(env, JSON.parse(row.value) as string);
  return plain ? (JSON.parse(plain) as Secrets) : {};
}

export async function setSecrets(env: Env, s: Secrets) {
  await kvSet(env, 'secrets', await encrypt(env, JSON.stringify(s)));
}

export const DEFAULT_CONFIG: Snapshot['config'] = {
  timezone: 'Asia/Amman',
  social: { enabled: false, model: 'claude-sonnet-5-5', dailyCapUsd: 5, whatsapp: true, messenger: true, instagram: true },
  voice: { enabled: false, model: 'claude-sonnet-5-5', dailyCapUsd: 10, costPerMinUsd: 0.1 },
  disclosure: 'أهلاً وسهلاً، معك المساعد الذكي للعيادة. كيف بقدر أساعدك؟',
  handoffMessage: 'رح أحوّلك هلّق لأحد زملائنا بالعيادة، لحظات من فضلك.',
  unknownAnswerMessage: 'سؤال مهم، خليني أتأكد من المعلومة وأرجعلك بأقرب وقت.',
  emergencyMessage: 'إذا الحالة طارئة لا تستنى: اتصل فوراً على 911 أو توجّه لأقرب قسم طوارئ.',
  emergencyKeywords: [],
  stopKeywords: ['stop', 'ايقاف', 'إيقاف', 'الغاء الاشتراك', 'إلغاء الاشتراك'],
  retentionDays: 30,
};

/** What the clinic pushed last; a safe empty snapshot (agents off) until the first push. */
export async function getSnapshot(env: Env): Promise<Snapshot> {
  const s = await kvGet<Snapshot>(env, 'snapshot');
  return s ?? { pushedAt: '', clinic: {}, currency: 'JOD', services: [], knowledge: [], availability: [], config: DEFAULT_CONFIG };
}

/** Arabic normalisation used for keyword checks (same rules as EmergencyPlus). */
export const norm = (s: string) =>
  s.replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase();

export const keywordHits = (text: string, keywords: string[]) => {
  const t = norm(text);
  return keywords.filter((k) => k.trim() && t.includes(norm(k)));
};

/** YYYY-MM-DD in the clinic's time zone (daily spending caps follow the clinic's day). */
export function dayIn(tz: string, at = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

export function localTime(tz: string, at = new Date()) {
  return new Intl.DateTimeFormat('ar-JO', { timeZone: tz, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
