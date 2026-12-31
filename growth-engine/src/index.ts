import type { Env } from './env';
import { parseWebhook, verifySignature } from './meta';
import { handleIncoming } from './inbound';
import { cleanup, handleSync, syncAuthorized } from './sync';
import { voiceInitiation, voicePostCall, voiceTool } from './voice';
import { getSecrets, json, safeEqual } from './util';

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      // Meta webhook verification (once, when the URL is saved in the Meta app).
      if (req.method === 'GET' && path === '/webhooks/meta') {
        const s = await getSecrets(env);
        const ok = url.searchParams.get('hub.mode') === 'subscribe' && s.metaVerifyToken && safeEqual(url.searchParams.get('hub.verify_token') ?? '', s.metaVerifyToken);
        return ok ? new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 }) : new Response('forbidden', { status: 403 });
      }
      // Messages from WhatsApp / Messenger / Instagram. Signed by Meta; answered right away, worked on after.
      if (req.method === 'POST' && path === '/webhooks/meta') {
        const raw = await req.text();
        const s = await getSecrets(env);
        if (!s.metaAppSecret) return new Response('not configured', { status: 503 });
        if (!(await verifySignature(s.metaAppSecret, raw, req.headers.get('x-hub-signature-256')))) return new Response('bad signature', { status: 401 });
        const items = parseWebhook(JSON.parse(raw), s);
        ctx.waitUntil(Promise.all(items.map((i) => handleIncoming(env, i).catch((e) => console.error('[incoming]', (e as Error).message)))));
        return new Response('ok', { status: 200 });
      }
      if (req.method === 'POST' && path.startsWith('/voice/tools/')) return voiceTool(env, req, path.slice('/voice/tools/'.length));
      if (req.method === 'POST' && path === '/voice/initiation') return voiceInitiation(env, req);
      if (req.method === 'POST' && path === '/voice/post-call') return voicePostCall(env, req);
      if (path.startsWith('/sync/')) {
        if (!syncAuthorized(env, req)) return json({ error: 'unauthorized' }, 401);
        return await handleSync(env, req, path, ctx);
      }
      if (path === '/') return json({ ok: true, service: 'EmergencyPlus AI Growth engine' });
      return json({ error: 'not found' }, 404);
    } catch (e) {
      console.error('[engine]', (e as Error).message);
      return json({ error: 'engine error' }, 500);
    }
  },

  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(cleanup(env).then(() => undefined));
  },
} satisfies ExportedHandler<Env>;


