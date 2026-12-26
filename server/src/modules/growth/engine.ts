import { createHash } from 'node:crypto';
import { type Connections, engineSecrets, loadConnections, secret, validEngineUrl } from './connections';

/**
 * Client of the cloud engine. The clinic always calls out (no port is opened at the clinic); every call carries
 * the sync secret. Errors are turned into clear Arabic messages for the screens.
 */
export class EngineError extends Error {
  constructor(message: string, public status = 502, public code?: string) { super(message); }
}

export function engineReady(c: Connections) {
  return Boolean(c.engineUrl && validEngineUrl(c.engineUrl) && secret(c, 'syncSecret'));
}

export async function engineCall<T = any>(c: Connections, method: string, path: string, body?: unknown, timeoutMs = 20_000): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const sync = secret(c, 'syncSecret');
  if (!c.engineUrl || !sync) throw new EngineError('المحرّك السحابي غير مربوط بعد (شاشة الاتصالات)', 400, 'NOT_CONNECTED');
  if (!validEngineUrl(c.engineUrl)) throw new EngineError('رابط المحرّك يجب أن يبدأ بـ https://', 400, 'BAD_URL');
  let r: Response;
  try {
    r = await fetch(`${c.engineUrl.replace(/\/+$/, '')}${path}`, {
      method, headers: { authorization: `Bearer ${sync}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new EngineError(`تعذّر الوصول للمحرّك السحابي: ${(e as Error).message}`, 502, 'UNREACHABLE');
  }
  const data = (await r.json().catch(() => ({}))) as { error?: string; code?: string };
  if (r.status === 401) throw new EngineError('المحرّك رفض مفتاح المزامنة — تأكد من نسخه كما هو', 502, 'BAD_SECRET');
  if (!r.ok) throw new EngineError(data.error ?? `خطأ من المحرّك (${r.status})`, r.status === 409 ? 409 : 502, data.code);
  return data as T;
}

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

/** Pushes the keys to the engine when they changed since the last push (or when forced). Returns the new hash. */
export async function pushSecrets(c: Connections, force = false) {
  const s = engineSecrets(c);
  const h = hash(s);
  if (!force && c.pushedHash === h) return null;
  await engineCall(c, 'PUT', '/sync/secrets', s);
  return h;
}

export async function engineStatus() {
  const c = await loadConnections();
  if (!engineReady(c)) return { connected: false as const, reason: 'NOT_CONFIGURED' };
  try {
    const s = await engineCall<{ keys: Record<string, boolean>; lastWebhook: Record<string, number | null>; usageToday: unknown[]; snapshotAt: string | null; pendingEvents: number }>(c, 'GET', '/sync/status', undefined, 10_000);
    return { connected: true as const, ...s };
  } catch (e) {
    return { connected: false as const, reason: (e as EngineError).code ?? 'ERROR', error: (e as Error).message };
  }
}

export const snapshotHash = hash;
