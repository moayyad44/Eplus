import type { GrowthConversation } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { loadConnections } from './connections';
import { engineCall } from './engine';

interface EngineMessage { id: string; direction: string; author: string; type: string; body: string | null; status: string | null; at: number }

/**
 * Sends a message in a conversation through the engine (Meta's official APIs) and files it at the clinic right away.
 * Meta's rules are enforced by the engine: free text within 24h of the customer's last message, a template after.
 */
export async function sendInConversation(
  conv: Pick<GrowthConversation, 'id' | 'engineId'>,
  o: { text?: string; template?: { name: string; language: string; params?: string[] }; author: 'STAFF' | 'SYSTEM'; userId?: string | null; staffName?: string | null; ref?: string },
) {
  const c = await loadConnections();
  const r = await engineCall<{ message: EngineMessage | null }>(c, 'POST', '/sync/send', { conversationId: conv.engineId, text: o.text, template: o.template, author: o.author, staffName: o.staffName, ref: o.ref });
  const m = r.message;
  if (!m) return null;
  const at = new Date(m.at);
  const saved = await prisma.growthMessage.upsert({
    where: { engineId: m.id },
    create: { conversationId: conv.id, engineId: m.id, direction: 'OUT', author: m.author, type: m.type, body: m.body, status: m.status, userId: o.userId ?? null, at, meta: { by: o.staffName ?? null } },
    update: { userId: o.userId ?? null },
  });
  await prisma.growthConversation.update({ where: { id: conv.id }, data: { lastMessageAt: at, preview: (m.body ?? '').slice(0, 140), ...(o.author === 'STAFF' && { needsAttention: false, urgent: false, unread: 0 }) } });
  return saved;
}

/** True within Meta's 24h customer-service window. */
export const windowOpen = (conv: Pick<GrowthConversation, 'lastInboundAt'>, now = new Date()) =>
  Boolean(conv.lastInboundAt && now.getTime() - conv.lastInboundAt.getTime() < 24 * 3_600_000);
