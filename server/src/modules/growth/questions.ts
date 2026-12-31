import type { GrowthChannel, Prisma } from '@prisma/client';
import { notifyPermission } from '../../lib/notify';

/** Logs a question with no approved answer; the same open question again counts once more instead of duplicating. */
export async function askQuestion(
  tx: Prisma.TransactionClient,
  data: { question: string; context?: string | null; channel?: GrowthChannel | null; leadId?: string | null; growthServiceId?: string | null },
) {
  const same = await tx.growthQuestion.findFirst({ where: { status: 'OPEN', question: { equals: data.question, mode: 'insensitive' } } });
  const r = same
    ? await tx.growthQuestion.update({ where: { id: same.id }, data: { askedCount: { increment: 1 } } })
    : await tx.growthQuestion.create({ data: { question: data.question, context: data.context ?? null, channel: data.channel ?? null, leadId: data.leadId ?? null, growthServiceId: data.growthServiceId ?? null } });
  if (!same) await notifyPermission('growth.knowledge.approve', { type: 'SYSTEM', title: 'سؤال يحتاج إجابة معتمدة', body: data.question.slice(0, 200), link: '/growth/questions', dedupeKey: `growth-q:${r.id}` }, tx);
  return r;
}
