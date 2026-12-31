import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../../lib/prisma';
import { prisma } from '../../lib/prisma';
import { seal, unseal, type Sealed } from '../../lib/secrets';
import { isProd } from '../../config/env';

/**
 * Connection settings of the AI Growth system (key "growth.connections"). Every key is entered by the clinic in
 * this screen, stored encrypted (same protection as the national e-invoicing keys) and never sent back to a browser.
 */
const KEY = 'growth.connections';
const sealed = z.object({ v: z.literal(1), iv: z.string(), tag: z.string(), data: z.string() });

/** Secret values (encrypted at rest). */
export const SECRET_FIELDS = ['syncSecret', 'anthropicKey', 'metaAppSecret', 'metaVerifyToken', 'waToken', 'pageToken', 'elevenlabsKey', 'voiceToolSecret', 'voiceWebhookSecret'] as const;
export type SecretField = (typeof SECRET_FIELDS)[number];

/** Plain identifiers (not secret). */
const stored = z.object({
  engineUrl: z.string().default(''),
  metaAppId: z.string().default(''),
  waPhoneNumberId: z.string().default(''),
  pageId: z.string().default(''),
  igAccountId: z.string().default(''),
  graphVersion: z.string().default('v24.0'),
  secrets: z.record(z.string(), sealed).default({}),
  /** Last 4 characters of each key, to recognise which one is stored. */
  hints: z.record(z.string(), z.string()).default({}),
  updatedAt: z.string().nullable().default(null),
  /** Fingerprint of the keys last pushed to the engine (to push again only after a change). */
  pushedHash: z.string().nullable().default(null),
});
export type Connections = z.infer<typeof stored>;

export async function loadConnections(db: Db = prisma): Promise<Connections> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const p = stored.safeParse(row?.value ?? {});
  return p.success ? p.data : stored.parse({});
}

export async function saveConnections(db: Db, value: Connections, userId: string | null) {
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedBy: userId }, update: { value, updatedBy: userId } });
}

export function secret(c: Connections, f: SecretField): string | null {
  return unseal(c.secrets[f] as Sealed | undefined);
}

export function setSecret(c: Connections, f: SecretField, value: string | null) {
  if (value) {
    c.secrets[f] = seal(value);
    c.hints[f] = value.length > 8 ? `…${value.slice(-4)}` : '••••';
  } else {
    delete c.secrets[f];
    delete c.hints[f];
  }
}

/** Keys the engine needs to answer customers 24h a day (everything except the sync secret itself). */
export function engineSecrets(c: Connections) {
  return {
    anthropicKey: secret(c, 'anthropicKey'), metaAppSecret: secret(c, 'metaAppSecret'), metaVerifyToken: secret(c, 'metaVerifyToken'),
    metaAppId: c.metaAppId || null, waToken: secret(c, 'waToken'), waPhoneNumberId: c.waPhoneNumberId || null, pageId: c.pageId || null,
    pageToken: secret(c, 'pageToken'), igAccountId: c.igAccountId || null, elevenlabsKey: secret(c, 'elevenlabsKey'),
    voiceToolSecret: secret(c, 'voiceToolSecret'), voiceWebhookSecret: secret(c, 'voiceWebhookSecret'), graphVersion: c.graphVersion || null,
  };
}

/** A random key generated here (voice tools key), so the clinic does not have to invent one. */
export const randomKey = () => randomBytes(24).toString('base64url');

/** The engine must be reached over HTTPS (keys travel to it). Plain http only for local tests. */
export function validEngineUrl(u: string) {
  try {
    const url = new URL(u);
    if (url.protocol === 'https:') return true;
    return !isProd && url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  } catch {
    return false;
  }
}

/** Safe view for the screen: identifiers, and for each key only whether it is stored (+ its last 4 characters). */
export function publicConnections(c: Connections) {
  return {
    engineUrl: c.engineUrl, metaAppId: c.metaAppId, waPhoneNumberId: c.waPhoneNumberId, pageId: c.pageId, igAccountId: c.igAccountId, graphVersion: c.graphVersion,
    keys: Object.fromEntries(SECRET_FIELDS.map((f) => [f, { set: Boolean(c.secrets[f]), hint: c.hints[f] ?? null, readable: c.secrets[f] ? secret(c, f) !== null : null }])),
    updatedAt: c.updatedAt,
  };
}
