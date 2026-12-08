import { z } from 'zod';
import type { Db } from '../../lib/prisma';
import { prisma } from '../../lib/prisma';

/** Settings of the AI Growth system (key "growth"). API keys are not stored here (they come with the agents). */
const KEY = 'growth';

const agent = (model: string, dailyCapUsd: number) =>
  z.object({
    /** Switched off = the agent does not answer at all (staff work by hand). Each agent stops on its own. */
    enabled: z.boolean().default(false),
    /** The AI model, changeable later without code. */
    model: z.string().trim().min(3).max(80).default(model),
    /** Spending ceiling per day; when reached the agent stops and staff are alerted. */
    dailyCapUsd: z.number().min(0).max(1000).default(dailyCapUsd),
  });

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'الوقت بصيغة 24 ساعة مثل 21:00');

export const growthConfigSchema = z.object({
  agents: z.object({
    voice: agent('claude-sonnet-5-5', 10).extend({
      /** When calls reach the agent: only after hours, when nobody answers, or always. */
      mode: z.enum(['AFTER_HOURS', 'NO_ANSWER', 'ALWAYS']).default('NO_ANSWER'),
      /** Estimated cost per call minute (voice platform + AI), used for the daily cap and reports. */
      costPerMinUsd: z.number().min(0).max(5).default(0.1),
    }).default({}),
    social: agent('claude-sonnet-5-5', 5).extend({
      whatsapp: z.boolean().default(true),
      messenger: z.boolean().default(true),
      instagram: z.boolean().default(true),
    }).default({}),
    cmo: agent('claude-opus-5-5', 3).extend({
      /** Daily report written automatically after this hour (clinic time); weekly on Sundays, monthly on the 1st. */
      reportHour: z.number().int().min(0).max(23).default(7),
    }).default({}),
  }).default({}),
  /** Said at the start of every conversation: the customer must know it is an AI assistant. */
  disclosure: z.string().trim().min(5).max(300).default('أهلاً وسهلاً، معك المساعد الذكي لعيادة EmergencyPlus. كيف بقدر أساعدك؟'),
  handoffMessage: z.string().trim().min(5).max(300).default('رح أحوّلك هلّق لأحد زملائنا بالعيادة، لحظات من فضلك.'),
  unknownAnswerMessage: z.string().trim().min(5).max(300).default('سؤال مهم، خليني أتأكد من المعلومة وأرجعلك بأقرب وقت.'),
  emergencyMessage: z.string().trim().min(5).max(400).default('إذا الحالة طارئة لا تستنى: اتصل فوراً على 911 أو توجّه لأقرب قسم طوارئ.'),
  /** Words that stop any selling and trigger the emergency message + an alert. Checked by code, not by the AI. */
  emergencyKeywords: z.array(z.string().trim().min(2).max(40)).max(80).default([
    'ألم بالصدر', 'وجع صدر', 'ضيق نفس', 'ما بقدر أتنفس', 'نزيف', 'فقدان وعي', 'غاب عن الوعي', 'إغماء', 'تشنجات', 'جلطة', 'سكتة', 'حادث', 'تسمم', 'انتحار',
  ]),
  /** A message made only of one of these words means "stop messaging me" (handled by code). */
  stopKeywords: z.array(z.string().trim().min(2).max(40)).max(30).default(['stop', 'ايقاف', 'إيقاف', 'الغاء الاشتراك', 'إلغاء الاشتراك']),
  followUp: z.object({
    enabled: z.boolean().default(false),
    /** Hours after the last contact for each attempt (e.g. 24, then 72). */
    delaysHours: z.array(z.number().int().min(1).max(24 * 60)).min(1).max(5).default([24, 72]),
    maxAttempts: z.number().int().min(0).max(5).default(2),
    quietStart: hhmm.default('21:00'),
    quietEnd: hhmm.default('09:00'),
    /** Marketing follow-ups only to customers who agreed (WhatsApp / Meta rules). */
    requireConsent: z.boolean().default(true),
    /** Text of each attempt inside Meta's 24h window. {name} and {service} are filled in. */
    messages: z.array(z.string().trim().min(5).max(600)).min(1).max(5).default([
      'مرحبا {name} 👋 حبينا نطمّن عليك، إذا حاب تحجز موعد {service} أو عندك أي سؤال إحنا جاهزين.',
      'أهلين {name}، بس تذكير لطيف إنه فينا نرتبلك موعد {service} بالوقت اللي بناسبك. إذا ما بتحب نتواصل معك اكتب "ايقاف".',
    ]),
    /** WhatsApp after 24h: only an approved template (name + language from Meta). Empty = skip, staff decide. */
    waTemplate: z.object({ name: z.string().trim().max(120).default(''), language: z.string().trim().max(10).default('ar') }).default({}),
  }).default({}),
  privacy: z.object({
    /** Days a finished conversation may stay on the cloud engine before it is deleted there. */
    cloudRetentionDays: z.number().int().min(1).max(365).default(30),
  }).default({}),
});
export type GrowthConfig = z.infer<typeof growthConfigSchema>;

export async function loadGrowthConfig(db: Db = prisma): Promise<GrowthConfig> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const p = growthConfigSchema.safeParse(row?.value ?? {});
  return p.success ? p.data : growthConfigSchema.parse({});
}

export async function saveGrowthConfig(db: Db, value: GrowthConfig, userId: string | null) {
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedBy: userId }, update: { value, updatedBy: userId } });
}

/** Emergency words in a message (normalised Arabic: hamza/alef/taa marbuta forms and diacritics ignored). */
const norm = (s: string) =>
  s.replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase();
export function emergencyHits(text: string, keywords: string[]): string[] {
  const t = norm(text);
  return keywords.filter((k) => t.includes(norm(k)));
}
