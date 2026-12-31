import type { GrowthChannel, GrowthLead, GrowthLeadStatus, Prisma } from '@prisma/client';
import type { Db } from '../../lib/prisma';
import { normalizePhone } from '../../lib/phone';

export const LEAD_STATUSES: GrowthLeadStatus[] = [
  'NEW', 'INTERESTED', 'APPOINTMENT_REQUESTED', 'APPOINTMENT_CONFIRMED', 'VISITED', 'NOT_INTERESTED', 'FOLLOW_UP', 'HUMAN_SUPPORT',
];

/** A Jordanian mobile/landline after normalisation, or null when it is not a usable phone. */
export function cleanPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const p = normalizePhone(raw);
  return /^0\d{8,9}$/.test(p) || /^\d{10,15}$/.test(p) ? p : null;
}

/** Serialises every write for the same person (same phone or channel id), so two channels never create two leads. */
async function lock(tx: Prisma.TransactionClient, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'growth-lead:' + key}))`;
}

/** Follows merges to the record that is still in use. */
export async function resolveLead(tx: Db, id: string): Promise<GrowthLead | null> {
  let lead = await tx.growthLead.findUnique({ where: { id } });
  for (let i = 0; lead?.mergedIntoId && i < 10; i++) lead = await tx.growthLead.findUnique({ where: { id: lead.mergedIntoId } });
  return lead;
}

export async function findLeadByPhone(tx: Db, phone: string) {
  return tx.growthLead.findFirst({ where: { phone, mergedIntoId: null }, orderBy: { createdAt: 'asc' } });
}

export interface ContactInput {
  channel: GrowthChannel;
  phone?: string | null;
  /** Channel id of the person (WhatsApp number, Messenger / Instagram user id). */
  externalId?: string | null;
  displayName?: string | null;
  fullName?: string | null;
  growthServiceId?: string | null;
  sourceDetail?: string | null;
  note?: string | null;
  actor: string;
  userId?: string | null;
}

/**
 * Finds the person by channel id, then by phone; creates the lead only when neither is known.
 * Used by staff (manual entry) and, later, by the agents for every incoming contact.
 */
export async function recordContact(tx: Prisma.TransactionClient, input: ContactInput): Promise<{ lead: GrowthLead; created: boolean }> {
  const phone = cleanPhone(input.phone ?? (input.channel === 'WHATSAPP' || input.channel === 'PHONE' ? input.externalId : null));
  const extId = input.externalId?.trim() || null;
  if (phone) await lock(tx, phone);
  if (extId) await lock(tx, `${input.channel}:${extId}`);

  let lead: GrowthLead | null = null;
  if (extId) {
    const ident = await tx.growthLeadIdentity.findUnique({ where: { channel_externalId: { channel: input.channel, externalId: extId } } });
    if (ident) lead = await resolveLead(tx, ident.leadId);
  }
  if (!lead && phone) lead = await findLeadByPhone(tx, phone);

  const now = new Date();
  let created = false;
  if (!lead) {
    lead = await tx.growthLead.create({
      data: {
        fullName: input.fullName?.trim() || input.displayName?.trim() || null, phone, source: input.channel, sourceDetail: input.sourceDetail ?? null,
        growthServiceId: input.growthServiceId ?? null, createdById: input.userId ?? null, firstContactAt: now, lastContactAt: now,
      },
    });
    created = true;
  } else {
    lead = await tx.growthLead.update({
      where: { id: lead.id },
      data: {
        lastContactAt: now,
        ...(!lead.fullName && (input.fullName || input.displayName) && { fullName: (input.fullName || input.displayName)!.trim() }),
        ...(!lead.phone && phone && { phone }),
        ...(!lead.growthServiceId && input.growthServiceId && { growthServiceId: input.growthServiceId }),
      },
    });
  }
  if (extId) {
    await tx.growthLeadIdentity.upsert({
      where: { channel_externalId: { channel: input.channel, externalId: extId } },
      create: { leadId: lead.id, channel: input.channel, externalId: extId, displayName: input.displayName ?? null },
      update: {},
    });
  }
  await tx.growthLeadActivity.create({
    data: { leadId: lead.id, type: created ? 'created' : 'contact', channel: input.channel, body: input.note ?? null, actor: input.actor, userId: input.userId ?? null },
  });
  return { lead, created };
}

/** Dates kept in step with the status (when it was confirmed / visited) and follow-up stopped where it must. */
export function statusSideEffects(lead: Pick<GrowthLead, 'confirmedAt' | 'visitedAt'>, status: GrowthLeadStatus): Prisma.GrowthLeadUpdateInput {
  const now = new Date();
  const d: Prisma.GrowthLeadUpdateInput = { status };
  if (status === 'APPOINTMENT_CONFIRMED' && !lead.confirmedAt) d.confirmedAt = now;
  if (status === 'VISITED') {
    if (!lead.visitedAt) d.visitedAt = now;
    if (!lead.confirmedAt) d.confirmedAt = now;
  }
  if (status === 'NOT_INTERESTED' || status === 'VISITED' || status === 'APPOINTMENT_CONFIRMED') d.nextFollowUpAt = null;
  return d;
}
