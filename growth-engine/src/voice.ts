import type { Env } from './env';
import { SEARCH_TOOL, TOOLS, rules, runTool } from './agent';
import { addMessage, addUsage, convInfo, emit, getConversation, memoryOf, upsertConversation, usageToday } from './store';
import { dayIn, getSecrets, getSnapshot, hmacHex, json, kvSet, safeEqual } from './util';

/**
 * Voice agent (ElevenLabs Agents): ElevenLabs runs the call (speech, voice, model); this engine gives it the same
 * tools and knowledge as the chat agent, and receives the call summary afterwards.
 */

const keyOk = async (env: Env, req: Request) => {
  const s = await getSecrets(env);
  const given = req.headers.get('x-eplus-key') ?? new URL(req.url).searchParams.get('key') ?? '';
  return Boolean(s.voiceToolSecret) && safeEqual(given, s.voiceToolSecret!);
};

const callerKey = (b: Record<string, unknown>) => {
  const raw = String(b.caller_id ?? b.caller ?? '').replace(/[^\d+]/g, '');
  return raw || String(b.call_id ?? b.conversation_id ?? 'unknown');
};

/** POST /voice/tools/:name — called by ElevenLabs during the call. */
export async function voiceTool(env: Env, req: Request, name: string) {
  if (!(await keyOk(env, req))) return json({ error: 'unauthorized' }, 401);
  if (![...TOOLS, SEARCH_TOOL].some((t) => t.name === name)) return json({ error: 'unknown tool' }, 404);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await getSnapshot(env);
  const key = callerKey(body);
  const conv = await upsertConversation(env, 'PHONE', key, { phone: /^\+?\d{7,15}$/.test(key) ? key : null });
  const result = await runTool(env, s, conv, name, body);
  return json({ result });
}

/** POST /voice/initiation — ElevenLabs asks, as a call starts, for details about the caller. */
export async function voiceInitiation(env: Env, req: Request) {
  if (!(await keyOk(env, req))) return json({ error: 'unauthorized' }, 401);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const s = await getSnapshot(env);
  const key = callerKey(body);
  const conv = await env.DB.prepare("SELECT * FROM conversations WHERE channel = 'PHONE' AND external_id = ?").bind(key).first();
  const name = conv ? (memoryOf(conv as never).name ?? '') : '';
  const capped = (await usageToday(env, dayIn(s.config.timezone), 'voice')) >= s.config.voice.dailyCapUsd;
  return json({
    type: 'conversation_initiation_client_data',
    dynamic_variables: { customer_name: name, agent_mode: s.config.voice.enabled && !capped ? 'normal' : 'handoff' },
  });
}

/** ElevenLabs signs post-call webhooks: header "t=<unix>,v0=<hmac-sha256(secret, t.body)>". */
async function verifyEleven(secret: string, raw: string, header: string | null) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  if (!parts.t || !parts.v0) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 30 * 60) return false;
  return safeEqual(parts.v0, await hmacHex(secret, `${parts.t}.${raw}`));
}

/** POST /voice/post-call — transcript, summary and duration after each call. */
export async function voicePostCall(env: Env, req: Request) {
  const raw = await req.text();
  const secrets = await getSecrets(env);
  if (!secrets.voiceWebhookSecret || !(await verifyEleven(secrets.voiceWebhookSecret, raw, req.headers.get('elevenlabs-signature')))) return json({ error: 'bad signature' }, 401);
  const body = JSON.parse(raw) as { type?: string; data?: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (body.type !== 'post_call_transcription' || !body.data) return json({ ok: true, ignored: body.type });
  const d = body.data;
  const s = await getSnapshot(env);
  await kvSet(env, 'last:PHONE', Date.now());
  const vars = d.conversation_initiation_client_data?.dynamic_variables ?? {};
  const caller = String(vars.system__caller_id ?? d.metadata?.phone_call?.external_number ?? '').replace(/[^\d+]/g, '') || String(d.conversation_id);
  const conv = await upsertConversation(env, 'PHONE', caller, { phone: /^\+?\d{7,15}$/.test(caller) ? caller : null });
  const start = Number(d.metadata?.start_time_unix_secs ?? 0) * 1000 || Date.now();
  const transcript = ((d.transcript ?? []) as { role: string; message?: string | null; time_in_call_secs?: number }[]).filter((t) => t.message);
  for (const [i, t] of transcript.entries()) {
    await addMessage(env, {
      conversation_id: conv.id, platform_id: `call:${d.conversation_id}:${i}`, direction: t.role === 'user' ? 'IN' : 'OUT', author: t.role === 'user' ? 'CUSTOMER' : 'AGENT',
      type: 'call', body: t.message ?? '', created_at: start + (t.time_in_call_secs ?? i) * 1000,
    });
  }
  const seconds = Number(d.metadata?.call_duration_secs ?? 0);
  const day = dayIn(s.config.timezone, new Date(start));
  const cost = (seconds / 60) * s.config.voice.costPerMinUsd;
  const fresh = (await getConversation(env, conv.id))!;
  const exists = await env.DB.prepare('SELECT 1 FROM events WHERE id = ?').bind(`call:${d.conversation_id}`).first();
  if (!exists) {
    await addUsage(env, day, 'voice', { cost, input: 0, output: 0, cacheRead: 0 });
    await emit(env, null, 'usage', { day, agent: 'voice', costUsd: cost, input: 0, output: 0, cacheRead: 0, seconds });
  }
  await emit(env, fresh, 'call', {
    conversation: convInfo(fresh), callId: String(d.conversation_id), startedAt: start, durationSec: seconds, status: d.status ?? null,
    summary: d.analysis?.transcript_summary ?? null, successful: d.analysis?.call_successful ?? null, collected: d.analysis?.data_collection_results ?? null,
    transcript: transcript.map((t) => ({ role: t.role, text: t.message, at: t.time_in_call_secs ?? null })), estimatedCostUsd: cost,
  }, `call:${d.conversation_id}`);
  return json({ ok: true });
}

/** What to paste into ElevenLabs (shown in EmergencyPlus → Voice agent): prompt, first message, tools and webhooks. */
export async function voiceSetup(env: Env, origin: string) {
  const s = await getSnapshot(env);
  const services = s.services.map((x) => `- ${x.name} (id: ${x.id})`).join('\n') || '(لا يوجد خدمات معتمدة بعد)';
  const systemPrompt = `${rules('voice')}

معلومات إضافية للمكالمات:
- اسم المتصل إذا معروف: {{customer_name}}
- إذا قيمة {{agent_mode}} هي handoff: اعتذر بلطف وحوّل المكالمة فوراً لموظف (أداة التحويل) أو سجّل طلب اتصال.
- أي معلومة عن العيادة أو الخدمات أو الأسعار أو الدوام: استخدم search_knowledge أولاً ولا تجاوب من عندك.
- عند الحاجة لموظف: استخدم handoff_to_human ثم أداة تحويل المكالمة (إذا مفعّلة)، وإذا ما في حدا متاح سجّل طلب حجز أو اتصال.

الخدمات المعتمدة (استخدم الـ id في الأدوات):
${services}`;
  const base = `${origin}/voice/tools`;
  const dyn = { caller_id: '{{system__caller_id}}', call_id: '{{system__conversation_id}}' };
  return {
    systemPrompt,
    firstMessage: s.config.disclosure,
    language: 'ar',
    tools: [...TOOLS, SEARCH_TOOL].map((t) => ({
      name: t.name, description: t.description, method: 'POST', url: `${base}/${t.name}`,
      headers: { 'x-eplus-key': '(مفتاح أدوات الصوت من شاشة الاتصالات)' },
      bodySchema: t.input_schema, dynamicVariables: dyn,
    })),
    postCallWebhookUrl: `${origin}/voice/post-call`,
    initiationWebhookUrl: `${origin}/voice/initiation`,
  };
}
