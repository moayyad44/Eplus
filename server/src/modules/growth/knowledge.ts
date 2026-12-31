import type { GrowthKnowledgeCategory } from '@prisma/client';
import type { Db } from '../../lib/prisma';
import { prisma } from '../../lib/prisma';
import { num } from '../../lib/money';
import { getSetting } from '../../lib/settings';

export const KNOWLEDGE_CATEGORIES: GrowthKnowledgeCategory[] = [
  'CLINIC', 'LOCATION', 'CONTACT', 'HOURS', 'SERVICE', 'FAQ', 'OBJECTION', 'OFFER', 'BOOKING_POLICY', 'INTAKE', 'STAFF', 'MARKETING', 'OTHER',
];

/**
 * Exactly what the agents are allowed to say: approved knowledge, active service lines, and catalog prices
 * only where the manager marked them as publishable. Nothing else reaches an agent.
 */
export async function agentKnowledge(db: Db = prisma) {
  const [clinic, fin, services, entries] = await Promise.all([
    getSetting('clinic', db),
    getSetting('financial', db),
    db.growthService.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { items: { include: { service: { select: { id: true, name: true, price: true, isActive: true, deletedAt: true } } } } },
    }),
    db.growthKnowledge.findMany({ where: { status: 'APPROVED' }, orderBy: [{ category: 'asc' }, { title: 'asc' }], include: { growthService: { select: { name: true } } } }),
  ]);
  return {
    clinic: { name: clinic.name, address: clinic.address, phone: clinic.phone, website: clinic.website, workingHours: clinic.workingHours },
    currency: fin.currencySymbol,
    services: services.map((s) => ({
      id: s.id, name: s.name, description: s.description, audience: s.audience, valueProposition: s.valueProposition, approach: s.approach,
      offerings: s.items
        .filter((i) => i.service.isActive && !i.service.deletedAt)
        .map((i) => ({ name: i.service.name, price: i.publishPrice ? num(i.service.price) : null, note: i.note })),
    })),
    knowledge: entries.map((e) => ({ id: e.id, category: e.category, title: e.title, question: e.question, content: e.content, service: e.growthService?.name ?? null })),
  };
}
