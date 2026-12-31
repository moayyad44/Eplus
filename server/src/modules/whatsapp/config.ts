import { z } from 'zod';
import type { Db } from '../../lib/prisma';
import { prisma } from '../../lib/prisma';

/**
 * WhatsApp messages to patients (setting "whatsapp"). The connection itself (Meta keys, number) is the one already
 * entered in the AI Growth connection screen: one WhatsApp number, one way of sending.
 */
const KEY = 'whatsapp';
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'الوقت بصيغة 24 ساعة مثل 21:00');
/** Meta template names: lower case letters, digits and underscores. */
const templateName = z.string().trim().regex(/^[a-z0-9_]{1,512}$/, 'اسم القالب: أحرف إنجليزية صغيرة وأرقام و _ فقط (مثل invoice_thanks)');

export const DEFAULT_REVIEW_URL = 'https://maps.app.goo.gl/h5gvH51g3rKWc7zL9';
export const DEFAULT_INVOICE_TEXT = [
  'أهلاً وسهلاً بك في EmergencyPlus.',
  '',
  'نشكرك على زيارتك لنا وثقتك بخدماتنا، ونتمنى لك دوام الصحة والعافية.',
  '',
  'يسعدنا معرفة رأيك بتجربتك معنا، ونقدّر منك تخصيص دقيقة لتقييم العيادة على Google Maps، فملاحظاتك تساعدنا على تطوير خدماتنا وتقديم الأفضل دائماً.',
  '',
  'رابط التقييم:',
  '{review_link}',
  '',
  'EmergencyPlus – صحتك أولويتنا.',
].join('\n');

export const waConfigSchema = z.object({
  /** Master switch: nothing is sent (or queued) while off. */
  enabled: z.boolean().default(false),
  /** Thanks + review request after each issued invoice. */
  invoice: z.object({
    enabled: z.boolean().default(true),
    templateName: templateName.default('invoice_thanks'),
    language: z.string().trim().min(2).max(10).default('ar'),
    text: z.string().trim().min(10, 'نص الرسالة قصير').max(1024, 'واتساب يسمح بـ 1024 حرف كحد أقصى').default(DEFAULT_INVOICE_TEXT),
    /** Minutes after the invoice is issued (an invoice cancelled meanwhile sends nothing). */
    delayMinutes: z.number().int().min(0).max(1440).default(10),
  }).default({}),
  reviewUrl: z.string().trim().url('رابط غير صالح').max(300).default(DEFAULT_REVIEW_URL),
  /** Messages wait for this window (a message due at night goes out in the morning). */
  sendFrom: hhmm.default('09:00'),
  sendTo: hhmm.default('21:00'),
  /** Campaigns and greetings (next stages): off until the manager switches them on. */
  campaignsEnabled: z.boolean().default(false),
  /** At most this many marketing messages per patient in 30 days. */
  maxMarketingPer30Days: z.number().int().min(1).max(30).default(4),
  /** At least this many days between two campaigns to the same patient. */
  minDaysBetweenCampaigns: z.number().int().min(0).max(365).default(7),
});
export type WaConfig = z.infer<typeof waConfigSchema>;

export async function loadWaConfig(db: Db = prisma): Promise<WaConfig> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const p = waConfigSchema.safeParse(row?.value ?? {});
  return p.success ? p.data : waConfigSchema.parse({});
}

export async function saveWaConfig(db: Db, value: WaConfig, userId: string | null) {
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedBy: userId }, update: { value, updatedBy: userId } });
}
