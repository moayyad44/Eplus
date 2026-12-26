import Anthropic from '@anthropic-ai/sdk';
import { prisma } from '../../lib/prisma';
import { dateOnly } from '../../lib/dates';
import { notifyPermission } from '../../lib/notify';
import { env, isProd } from '../../config/env';
import { loadGrowthConfig } from './config';
import { loadConnections, secret } from './connections';
import { computeMetrics, type Metrics } from './metrics';

/**
 * AI CMO: reads the figures computed by code, a sample of conversations with personal data removed, and writes the
 * analysis and proposals. It has no tool that changes anything: every proposal waits for the manager's approval.
 */
const PRICES: Record<string, { in: number; out: number; cacheRead: number }> = {
  'claude-opus-5-5': { in: 4, out: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cacheRead: 0.01 },
};
const costOf = (model: string, u: Anthropic.Beta.BetaUsage) => {
  const p = PRICES[model] ?? PRICES['claude-opus-5-5'];
  return ((u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.in * 1.25) / 1_000_000;
};

export class CmoError extends Error {}

async function client() {
  const key = secret(await loadConnections(), 'anthropicKey');
  if (!key) throw new CmoError('مفتاح Claude غير مُدخل (شاشة الاتصالات)');
  return new Anthropic({ apiKey: key, ...(!isProd && env.ANTHROPIC_BASE_URL && { baseURL: env.ANTHROPIC_BASE_URL }), maxRetries: 2, timeout: 120_000 });
}

/** Spending of the CMO today vs. its daily ceiling. */
async function capReached(capUsd: number) {
  const u = await prisma.growthUsage.findUnique({ where: { day_agent: { day: dateOnly(), agent: 'cmo' } } });
  return Number(u?.costUsd ?? 0) >= capUsd;
}

async function recordUsage(model: string, u: Anthropic.Beta.BetaUsage) {
  const cost = costOf(model, u);
  const day = dateOnly();
  await prisma.growthUsage.upsert({
    where: { day_agent: { day, agent: 'cmo' } },
    create: { day, agent: 'cmo', costUsd: cost, inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, calls: 1 },
    update: { costUsd: { increment: cost }, inputTokens: { increment: u.input_tokens ?? 0 }, outputTokens: { increment: u.output_tokens ?? 0 }, cacheRead: { increment: u.cache_read_input_tokens ?? 0 }, calls: { increment: 1 } },
  });
  return cost;
}

/** Removes personal data before anything is sent for analysis: phone numbers, e-mails, and the customer's names. */
export function mask(text: string, names: string[] = []) {
  let t = text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[بريد]').replace(/(?:\+|00)?\d[\d\s-]{6,}\d/g, '[رقم]');
  for (const n of names.filter((x) => x && x.trim().length >= 2)) {
    for (const part of n.split(/\s+/).filter((p) => p.length >= 3)) t = t.split(part).join('[اسم]');
  }
  return t;
}

/** A few recent conversations of the period, masked, as plain text for the CMO. */
export async function conversationSamples(from: Date, to: Date, limit = 12) {
  const convs = await prisma.growthConversation.findMany({
    where: { lastMessageAt: { gte: from, lte: to } }, orderBy: { lastMessageAt: 'desc' }, take: limit,
    include: { lead: { select: { fullName: true, status: true, lostReason: true } }, messages: { orderBy: { at: 'asc' }, take: 30, select: { direction: true, author: true, body: true } } },
  });
  return convs.map((c, i) => {
    const names = [c.lead?.fullName ?? '', c.displayName ?? ''];
    const lines = c.messages.map((m) => `${m.direction === 'IN' ? 'العميل' : m.author === 'STAFF' ? 'الموظف' : m.author === 'SYSTEM' ? 'النظام' : 'الوكيل'}: ${mask(m.body ?? '', names)}`);
    return `### محادثة ${i + 1} (${c.channel}) — النتيجة: ${c.lead?.status ?? '—'}${c.lead?.lostReason ? ` — سبب الخسارة: ${mask(c.lead.lostReason, names)}` : ''}\n${lines.join('\n')}`;
  }).join('\n\n');
}

const CMO_SYSTEM = `أنت مدير تسويق (CMO) لعيادة طبية في الأردن. مهمتك تحليل أداء نظام استقطاب المرضى وكتابة توصيات عملية.
قواعد:
- استخدم الأرقام المعطاة فقط كما هي؛ لا تحسب أرقاماً جديدة ولا تخترع أرقاماً. إذا الرقم غير متوفر قل ذلك.
- اذكر الرقم الذي اعتمدت عليه بجانب كل استنتاج.
- لا تقدّم نصائح طبية ولا ادعاءات علاجية في الحملات المقترحة، والتزم بسياسات ميتا للإعلانات الصحية.
- اقتراحاتك تنتظر موافقة المدير ولا تنفّذ تلقائياً؛ اكتب لكل اقتراح السبب والأثر المتوقع.
- اكتب بالعربية الواضحة والمختصرة.`;

const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'ملخص تنفيذي من 3-6 جمل مع الأرقام' },
    insights: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, detail: { type: 'string' } }, required: ['title', 'detail'], additionalProperties: false } },
    proposals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['KNOWLEDGE', 'OBJECTION', 'AGENT_INSTRUCTION', 'CAMPAIGN', 'OFFER', 'FOLLOW_UP', 'OTHER'] },
          title: { type: 'string' }, rationale: { type: 'string' }, expectedImpact: { type: 'string' },
          content: { type: 'string', description: 'النص المقترح بالضبط (رد، تعليمات، نص حملة)' },
        },
        required: ['type', 'title', 'rationale', 'expectedImpact', 'content'], additionalProperties: false,
      },
    },
  },
  required: ['summary', 'insights', 'proposals'], additionalProperties: false,
};

/** Previous period of the same length, for comparison. */
const previous = (from: Date, to: Date) => {
  const len = to.getTime() - from.getTime();
  return { from: new Date(from.getTime() - len - 1), to: new Date(from.getTime() - 1) };
};

/**
 * Writes a report. The figures are always stored; the AI analysis is added when the CMO is switched on, a key is
 * entered and today's ceiling is not reached (otherwise the report is METRICS_ONLY, with the reason).
 */
export async function generateReport(kind: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'MANUAL', from: Date, to: Date, userId: string | null = null) {
  const cfg = await loadGrowthConfig();
  const metrics = await computeMetrics(from, to);
  const prev = previous(from, to);
  const before = await computeMetrics(prev.from, prev.to);
  const base = { kind, periodFrom: from, periodTo: to, metrics: { current: metrics, previous: before } as never, createdById: userId };

  let why: string | null = null;
  if (!cfg.agents.cmo.enabled) why = 'مدير التسويق الذكي متوقف — الأرقام فقط';
  else if (await capReached(cfg.agents.cmo.dailyCapUsd)) why = 'وصل مدير التسويق لسقف الإنفاق اليومي — الأرقام فقط';
  if (why) return prisma.growthReport.create({ data: { ...base, status: 'METRICS_ONLY', error: why } });

  try {
    const ai = await client();
    const samples = await conversationSamples(from, to);
    const model = cfg.agents.cmo.model;
    const r = await ai.beta.messages.create({
      model, max_tokens: 16000, system: CMO_SYSTEM,
      messages: [{ role: 'user', content: `تقرير ${kind} للفترة ${from.toISOString().slice(0, 10)} إلى ${to.toISOString().slice(0, 10)}.\n\n# الأرقام (محسوبة من قاعدة البيانات)\n${JSON.stringify(metrics)}\n\n# الفترة السابقة للمقارنة\n${JSON.stringify(before)}\n\n# عينة محادثات (بعد إخفاء البيانات الشخصية)\n${samples || '(لا يوجد)'}\n\nاكتب: الملخص، أهم الملاحظات (ما نجح، أين نخسر العملاء، الاعتراضات غير المعالجة، الأسئلة بلا إجابة)، واقتراحات محددة قابلة للتنفيذ.` }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: REPORT_SCHEMA } },
      ...(model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
    } as Anthropic.Beta.MessageCreateParamsNonStreaming);
    const cost = await recordUsage(r.model, r.usage);
    if (r.stop_reason === 'refusal') throw new CmoError('رفض النموذج كتابة التحليل');
    const text = r.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('');
    const out = JSON.parse(text) as { summary: string; insights: { title: string; detail: string }[]; proposals: { type: string; title: string; rationale: string; expectedImpact: string; content: string }[] };
    const report = await prisma.growthReport.create({
      data: {
        ...base, status: 'READY', summary: out.summary, insights: out.insights as never, model: r.model, costUsd: cost,
        proposals: { create: out.proposals.slice(0, 10).map((p) => ({ type: p.type, title: p.title.slice(0, 200), rationale: p.rationale, expectedImpact: p.expectedImpact, content: p.content })) },
      },
    });
    if (out.proposals.length) await notifyPermission('growth.agents.manage', { type: 'SYSTEM', title: `مقترحات جديدة من مدير التسويق (${out.proposals.length})`, body: out.summary.slice(0, 200), link: '/growth/cmo', dedupeKey: `growth-report:${report.id}` });
    return report;
  } catch (e) {
    return prisma.growthReport.create({ data: { ...base, status: 'FAILED', error: (e as Error).message.slice(0, 500) } });
  }
}

// ───────────── Chat with the CMO (read-only tools on real figures) ─────────────

const CHAT_TOOLS: Anthropic.Tool[] = [
  {
    name: 'get_metrics',
    description: 'أرقام النمو لفترة (من قاعدة البيانات): العملاء، التحويل، القنوات، الخدمات، المحادثات، المكالمات، الإيرادات، الإنفاق الإعلاني وتكلفة الذكاء الاصطناعي.',
    input_schema: { type: 'object', properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['from', 'to'], additionalProperties: false },
  },
  {
    name: 'conversation_samples',
    description: 'عينة محادثات حديثة لفترة بعد إخفاء البيانات الشخصية (لتحليل الأسلوب والاعتراضات).',
    input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 20 } }, required: ['from', 'to'], additionalProperties: false },
  },
  {
    name: 'open_questions',
    description: 'أسئلة العملاء التي لا يوجد لها جواب معتمد بعد.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

const day = (s: string, end = false) => {
  const d = new Date(`${String(s).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) throw new Error('تاريخ غير صحيح');
  if (end) d.setHours(23, 59, 59, 999);
  return d;
};

async function runChatTool(name: string, input: Record<string, unknown>) {
  try {
    if (name === 'get_metrics') return JSON.stringify(await computeMetrics(day(String(input.from)), day(String(input.to), true)));
    if (name === 'conversation_samples') return (await conversationSamples(day(String(input.from)), day(String(input.to), true), Math.min(20, Number(input.limit) || 10))) || 'لا توجد محادثات';
    if (name === 'open_questions') return JSON.stringify(await prisma.growthQuestion.findMany({ where: { status: 'OPEN' }, orderBy: { askedCount: 'desc' }, take: 30, select: { question: true, askedCount: true, channel: true } }));
    return 'أداة غير معروفة';
  } catch (e) {
    return `خطأ: ${(e as Error).message}`;
  }
}

export async function chat(userId: string, message: string) {
  const cfg = await loadGrowthConfig();
  if (!cfg.agents.cmo.enabled) throw new CmoError('مدير التسويق الذكي متوقف — شغّله من إعدادات الوكلاء');
  if (await capReached(cfg.agents.cmo.dailyCapUsd)) throw new CmoError('وصل مدير التسويق لسقف الإنفاق اليومي');
  const ai = await client();
  const past = await prisma.growthCmoMessage.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 16 });
  const msgs: Anthropic.MessageParam[] = past.reverse().map((m) => ({ role: m.role === 'user' ? 'user' as const : 'assistant' as const, content: m.content }));
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  msgs.push({ role: 'user', content: message });
  await prisma.growthCmoMessage.create({ data: { userId, role: 'user', content: message } });
  const model = cfg.agents.cmo.model;
  const system = `${CMO_SYSTEM}\nاليوم: ${new Date().toISOString().slice(0, 10)}. للأرقام استخدم الأدوات دائماً واذكر الفترة والأرقام التي اعتمدت عليها.`;
  let total = 0;
  for (let i = 0; i < 6; i++) {
    const r = await ai.beta.messages.create({
      model, max_tokens: 8000, system, tools: CHAT_TOOLS as Anthropic.Beta.BetaTool[], messages: msgs as Anthropic.Beta.BetaMessageParam[], output_config: { effort: 'medium' },
      ...(model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
    } as Anthropic.Beta.MessageCreateParamsNonStreaming);
    total += await recordUsage(r.model, r.usage);
    if (r.stop_reason === 'refusal') throw new CmoError('رفض النموذج الإجابة على هذا الطلب');
    const calls = r.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
    if (r.stop_reason !== 'tool_use' || !calls.length) {
      const text = r.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('\n').trim() || '—';
      return prisma.growthCmoMessage.create({ data: { userId, role: 'assistant', content: text, costUsd: total } });
    }
    msgs.push({ role: 'assistant', content: r.content as Anthropic.ContentBlockParam[] });
    msgs.push({ role: 'user', content: await Promise.all(calls.map(async (c) => ({ type: 'tool_result' as const, tool_use_id: c.id, content: await runChatTool(c.name, (c.input ?? {}) as Record<string, unknown>) }))) });
  }
  return prisma.growthCmoMessage.create({ data: { userId, role: 'assistant', content: 'لم أصل لإجابة كاملة، جرّب سؤالاً أدق.', costUsd: total } });
}

/** Automatic reports: daily (yesterday) after the set hour; weekly on Sunday; monthly on the 1st. */
export async function runScheduledReports(now = new Date()) {
  const cfg = await loadGrowthConfig();
  if (!cfg.agents.cmo.enabled || now.getHours() < cfg.agents.cmo.reportHour) return [];
  const made: string[] = [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const plan: { kind: 'DAILY' | 'WEEKLY' | 'MONTHLY'; from: Date; to: Date }[] = [{ kind: 'DAILY', from: new Date(today.getTime() - 86_400_000), to: new Date(today.getTime() - 1) }];
  if (now.getDay() === 0) plan.push({ kind: 'WEEKLY', from: new Date(today.getTime() - 7 * 86_400_000), to: new Date(today.getTime() - 1) });
  if (now.getDate() === 1) plan.push({ kind: 'MONTHLY', from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(today.getTime() - 1) });
  for (const p of plan) {
    const exists = await prisma.growthReport.findFirst({ where: { kind: p.kind, periodFrom: p.from } });
    if (exists) continue;
    const r = await generateReport(p.kind, p.from, p.to);
    made.push(r.id);
  }
  return made;
}

export type { Metrics };
