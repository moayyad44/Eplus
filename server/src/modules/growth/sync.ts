import type { GrowthChannel, GrowthLead, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { addDays, dateOnly } from '../../lib/dates';
import { notifyPermission } from '../../lib/notify';
import { env } from '../../config/env';
import { type GrowthConfig, loadGrowthConfig } from './config';
import { agentKnowledge } from './knowledge';
import { freeSlots } from './availability';
import { loadConnections, saveConnections } from './connections';
import { EngineError, engineCall, engineReady, pushSecrets, snapshotHash } from './engine';
import { cleanPhone, recordContact, resolveLead, statusSideEffects } from './leads';
import { askQuestion } from './questions';
import { applyNotifyStatus, revokeMarketingByPhone } from '../whatsapp/service';

/** Sync state (key "growth.sync"): where the clinic is in the engine's outbox, and health. */
const STATE = 'growth.sync';
interface SyncState { cursor: number; lastOkAt: string | null; lastError: string | null; lastErrorAt: string | null; snapshotHash: string | null; snapshotAt: string | null }
const emptyState: SyncState = { cursor: 0, lastOkAt: null, lastError: null, lastErrorAt: null, snapshotHash: null, snapshotAt: null };

export async function loadSyncState(): Promise<SyncState> {
  const row = await prisma.setting.findUnique({ where: { key: STATE } });
  return { ...emptyState, ...((row?.value as object) ?? {}) };
}
async function saveSyncState(s: SyncState) {
  await prisma.setting.upsert({ where: { key: STATE }, create: { key: STATE, value: s as never }, update: { value: s as never } });
}

/** What the engine may know: approved knowledge, publishable prices, free times, and the agents' settings. */
export async function buildSnapshot(cfg?: GrowthConfig) {
  const c = cfg ?? (await loadGrowthConfig());
  const [k, slots] = await Promise.all([agentKnowledge(), freeSlots()]);
  return {
    clinic: k.clinic, currency: k.currency,
    services: k.services.map((s) => ({ id: s.id, name: s.name, description: s.description, audience: s.audience, valueProposition: s.valueProposition, approach: s.approach, offerings: s.offerings })),
    knowledge: k.knowledge,
    availability: slots.map((s) => ({ serviceId: s.serviceId, serviceName: s.serviceName, slots: s.slots.map((x) => x.at.toISOString()) })),
    config: {
      timezone: env.TZ,
      social: { enabled: c.agents.social.enabled, model: c.agents.social.model, dailyCapUsd: c.agents.social.dailyCapUsd, whatsapp: c.agents.social.whatsapp, messenger: c.agents.social.messenger, instagram: c.agents.social.instagram },
      voice: { enabled: c.agents.voice.enabled, model: c.agents.voice.model, dailyCapUsd: c.agents.voice.dailyCapUsd, costPerMinUsd: c.agents.voice.costPerMinUsd },
      disclosure: c.disclosure, handoffMessage: c.handoffMessage, unknownAnswerMessage: c.unknownAnswerMessage, emergencyMessage: c.emergencyMessage,
      emergencyKeywords: c.emergencyKeywords, stopKeywords: c.stopKeywords, retentionDays: c.privacy.cloudRetentionDays,
    },
  };
}

// ───────────── Applying engine events ─────────────

interface ConvInfo { id: string; channel: GrowthChannel | 'TEST'; externalId: string; displayName?: string | null; phone?: string | null; mode?: 'AGENT' | 'HUMAN'; lastInboundAt?: number | null }
type Ev = { id: string; seq: number; type: string; at: number; conversation?: ConvInfo; [k: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Tx = Prisma.TransactionClient;

const AGENT_NAME: Record<string, string> = { WHATSAPP: 'وكيل التواصل', MESSENGER: 'وكيل التواصل', INSTAGRAM: 'وكيل التواصل', PHONE: 'الوكيل الصوتي' };
const actorOf = (ch: string) => AGENT_NAME[ch] ?? 'الوكيل';
const LOCKED: GrowthLead['status'][] = ['APPOINTMENT_CONFIRMED', 'VISITED'];

/** The clinic's copy of the conversation, linked to one lead (created / matched without duplicates). */
async function conversationFor(tx: Tx, c: ConvInfo, cfg: GrowthConfig) {
  const channel = c.channel as GrowthChannel;
  const existing = await tx.growthConversation.findUnique({ where: { engineId: c.id } });
  let leadId = existing?.leadId ?? null;
  if (leadId) leadId = (await resolveLead(tx, leadId))?.id ?? null;
  if (!leadId) {
    const { lead } = await recordContact(tx, { channel, externalId: c.externalId, displayName: c.displayName, phone: c.phone, actor: actorOf(channel) });
    leadId = lead.id;
    if (lead.status === 'NEW' && cfg.followUp.enabled && !lead.doNotContact && !lead.nextFollowUpAt) {
      await tx.growthLead.update({ where: { id: lead.id }, data: { nextFollowUpAt: new Date(Date.now() + cfg.followUp.delaysHours[0] * 3_600_000) } });
    }
  }
  const data = {
    leadId, displayName: c.displayName ?? existing?.displayName ?? null, ...(c.mode && { mode: c.mode }),
    ...(c.lastInboundAt && { lastInboundAt: new Date(c.lastInboundAt) }),
  };
  const conv = existing
    ? await tx.growthConversation.update({ where: { id: existing.id }, data })
    : await tx.growthConversation.upsert({ where: { channel_externalId: { channel, externalId: c.externalId } }, create: { engineId: c.id, channel, externalId: c.externalId, ...data }, update: { engineId: c.id, ...data } });
  return conv;
}

async function leadOf(tx: Tx, c: ConvInfo, cfg: GrowthConfig) {
  const conv = await conversationFor(tx, c, cfg);
  return { conv, lead: (await resolveLead(tx, conv.leadId!))! };
}

const activity = (tx: Tx, leadId: string, type: string, channel: string, body?: string | null, meta?: object) =>
  tx.growthLeadActivity.create({ data: { leadId, type, channel: channel === 'TEST' ? null : (channel as GrowthChannel), body: body ?? null, meta: meta as never, actor: actorOf(channel) } });

/** Applies one engine event. Each event id is applied once, even if the engine sends it again. */
export async function applyEvent(e: Ev, cfg: GrowthConfig) {
  await prisma.$transaction(async (tx) => {
    const seen = await tx.growthEventLog.findUnique({ where: { id: e.id } });
    if (seen) return;
    await tx.growthEventLog.create({ data: { id: e.id, type: e.type } });
    const c = e.conversation;
    if (c?.channel === 'TEST') return;

    switch (e.type) {
      case 'message': {
        const { conv, lead } = await leadOf(tx, c!, cfg);
        const m = e.message as { id: string; direction: 'IN' | 'OUT'; author: string; type: string; body: string | null; meta: unknown; status: string | null; at: number };
        const at = new Date(m.at);
        const exists = await tx.growthMessage.findUnique({ where: { engineId: m.id } });
        if (exists) break;
        await tx.growthMessage.create({ data: { conversationId: conv.id, engineId: m.id, direction: m.direction, author: m.author, type: m.type, body: m.body, meta: (m.meta ?? undefined) as never, status: m.status, at } });
        const preview = (m.body ?? `[${m.type}]`).slice(0, 140);
        await tx.growthConversation.update({
          where: { id: conv.id },
          data: { lastMessageAt: at, preview, ...(m.direction === 'IN' ? { unread: { increment: 1 }, lastInboundAt: at } : {}), ...(m.author === 'STAFF' && { needsAttention: false, urgent: false }) },
        });
        if (m.direction === 'IN') {
          // A reply from the customer: contact time, and the follow-up count starts again.
          const followUp = cfg.followUp.enabled && !lead.doNotContact && ['NEW', 'INTERESTED', 'FOLLOW_UP', 'APPOINTMENT_REQUESTED'].includes(lead.status);
          await tx.growthLead.update({
            where: { id: lead.id },
            data: { lastContactAt: at, followUpAttempts: 0, nextFollowUpAt: followUp ? new Date(at.getTime() + cfg.followUp.delaysHours[0] * 3_600_000) : lead.nextFollowUpAt },
          });
        }
        break;
      }
      case 'lead_info': {
        const { lead } = await leadOf(tx, c!, cfg);
        const phone = cleanPhone(e.phone);
        const svc = e.serviceId ? await tx.growthService.findUnique({ where: { id: e.serviceId }, select: { id: true } }) : null;
        let phoneNote: string | null = null;
        let setPhone: string | null = null;
        if (phone && !lead.phone) {
          const other = await tx.growthLead.findFirst({ where: { phone, mergedIntoId: null, id: { not: lead.id } } });
          if (other) phoneNote = `الرقم ${phone} مسجّل لعميل آخر — راجع «دمج سجل مكرر»`;
          else setPhone = phone;
        }
        await tx.growthLead.update({
          where: { id: lead.id },
          data: {
            // The name the person gives replaces the social-profile display name (which may be a nickname).
            ...((!lead.fullName || lead.fullName === c!.displayName) && e.name && { fullName: String(e.name).slice(0, 120) }),
            ...(setPhone && { phone: setPhone }),
            ...(svc && { growthServiceId: svc.id }),
            ...(e.interest && { interest: Number(e.interest) }),
            ...(e.notes && { agentNotes: String(e.notes).slice(0, 2000) }),
            ...(lead.status === 'NEW' && e.interest && { status: 'INTERESTED' }),
          },
        });
        await activity(tx, lead.id, 'agent_info', c!.channel, [e.name && `الاسم: ${e.name}`, e.interest && `الاهتمام ${e.interest}/5`, e.notes, phoneNote].filter(Boolean).join(' — '));
        break;
      }
      case 'booking_request': {
        const { conv, lead } = await leadOf(tx, c!, cfg);
        const phone = cleanPhone(e.phone);
        const svc = e.serviceId ? await tx.growthService.findUnique({ where: { id: e.serviceId }, select: { id: true } }) : null;
        const when = /^\d{4}-\d{2}-\d{2}T/.test(String(e.preferredTime)) ? new Date(e.preferredTime) : null;
        const free = phone && !lead.phone ? !(await tx.growthLead.findFirst({ where: { phone, mergedIntoId: null, id: { not: lead.id } } })) : false;
        await tx.growthLead.update({
          where: { id: lead.id },
          data: {
            // The name the person gives replaces the social-profile display name (which may be a nickname).
            ...((!lead.fullName || lead.fullName === c!.displayName) && e.name && { fullName: String(e.name).slice(0, 120) }),
            ...(free && { phone }),
            ...(svc && { growthServiceId: svc.id }),
            ...(!LOCKED.includes(lead.status) && { status: 'APPOINTMENT_REQUESTED' }),
            requestedAt: when, requestNote: `${when ? '' : `${e.preferredTime} — `}${e.note ?? ''}`.trim().replace(/—\s*$/, '').slice(0, 300) || null,
          },
        });
        await activity(tx, lead.id, 'booking_request', c!.channel, `طلب حجز: ${e.serviceName ?? ''} — ${e.preferredTime}${e.note ? ` — ${e.note}` : ''}`, { preferredTime: e.preferredTime });
        await notifyPermission('growth.leads.manage', { type: 'SYSTEM', title: `طلب حجز جديد: ${e.name ?? lead.fullName ?? 'عميل'}`, body: `${e.serviceName ?? ''} — ${e.preferredTime}`, link: `/growth/leads/${lead.id}`, dedupeKey: `growth-book:${e.id}` }, tx);
        if (conv.mode === 'AGENT') await tx.growthConversation.update({ where: { id: conv.id }, data: { needsAttention: true, attentionReason: 'طلب حجز بانتظار التأكيد' } });
        break;
      }
      case 'handoff': {
        const { conv, lead } = await leadOf(tx, c!, cfg);
        await tx.growthConversation.update({ where: { id: conv.id }, data: { mode: 'HUMAN', needsAttention: true, urgent: Boolean(e.urgent), attentionReason: String(e.reason ?? '').slice(0, 300) } });
        if (!LOCKED.includes(lead.status)) await tx.growthLead.update({ where: { id: lead.id }, data: statusSideEffects(lead, 'HUMAN_SUPPORT') });
        await activity(tx, lead.id, 'handoff', c!.channel, e.reason, { urgent: Boolean(e.urgent) });
        await notifyPermission('growth.leads.manage', {
          type: 'SYSTEM', title: e.urgent ? `⚠️ حالة قد تكون طارئة — ${lead.fullName ?? c!.displayName ?? 'عميل'}` : `محادثة تحتاج موظف — ${lead.fullName ?? c!.displayName ?? 'عميل'}`,
          body: String(e.reason ?? '').slice(0, 200), link: `/growth/inbox/${conv.id}`, dedupeKey: `growth-handoff:${e.id}`,
        }, tx);
        break;
      }
      case 'question': {
        const { lead } = await leadOf(tx, c!, cfg);
        await askQuestion(tx, { question: String(e.question).slice(0, 1000), channel: c!.channel as GrowthChannel, leadId: lead.id, context: null, growthServiceId: lead.growthServiceId });
        await activity(tx, lead.id, 'question', c!.channel, e.question);
        break;
      }
      case 'dnc': {
        // Patients with this WhatsApp number stop receiving campaigns and greetings too.
        if (c!.channel === 'WHATSAPP') await revokeMarketingByPhone(tx, c!.externalId);
        const { lead } = await leadOf(tx, c!, cfg);
        await tx.growthLead.update({ where: { id: lead.id }, data: { doNotContact: true, doNotContactAt: new Date(), nextFollowUpAt: null, marketingConsent: false } });
        await activity(tx, lead.id, 'do_not_contact', c!.channel, 'طلب العميل عدم التواصل معه');
        break;
      }
      case 'consent': {
        const { lead } = await leadOf(tx, c!, cfg);
        await tx.growthLead.update({ where: { id: lead.id }, data: { marketingConsent: Boolean(e.agreed), consentAt: new Date() } });
        await activity(tx, lead.id, 'consent', c!.channel, e.agreed ? 'وافق على استقبال العروض والمتابعة' : 'رفض استقبال العروض');
        break;
      }
      case 'status': {
        const m = await tx.growthMessage.findUnique({ where: { engineId: e.messageId } });
        if (m) await tx.growthMessage.update({ where: { id: m.id }, data: { status: e.status, ...(e.error && { meta: { ...((m.meta as object) ?? {}), error: e.error } }) } });
        break;
      }
      case 'notify_status': {
        await applyNotifyStatus(tx, e as unknown as { ref: string; status: string; error?: string | null; at?: number });
        break;
      }
      case 'usage': {
        const day = dateOnly(new Date(`${e.day}T12:00:00`));
        await tx.growthUsage.upsert({
          where: { day_agent: { day, agent: e.agent } },
          create: { day, agent: e.agent, costUsd: e.costUsd ?? 0, inputTokens: e.input ?? 0, outputTokens: e.output ?? 0, cacheRead: e.cacheRead ?? 0, calls: 1 },
          update: { costUsd: { increment: e.costUsd ?? 0 }, inputTokens: { increment: e.input ?? 0 }, outputTokens: { increment: e.output ?? 0 }, cacheRead: { increment: e.cacheRead ?? 0 }, calls: { increment: 1 } },
        });
        break;
      }
      case 'call': {
        const phone = cleanPhone(c!.externalId);
        const { lead } = await leadOf(tx, { ...c!, phone: phone ?? c!.phone }, cfg);
        const exists = await tx.growthCall.findUnique({ where: { engineId: e.callId } });
        if (exists) break;
        await tx.growthCall.create({
          data: { engineId: e.callId, leadId: lead.id, caller: c!.externalId, startedAt: new Date(e.startedAt), durationSec: Number(e.durationSec) || 0, summary: e.summary, successful: e.successful, transcript: e.transcript ?? [], costUsd: e.estimatedCostUsd ?? 0 },
        });
        await tx.growthLead.update({ where: { id: lead.id }, data: { lastContactAt: new Date(e.startedAt) } });
        await activity(tx, lead.id, 'call', 'PHONE', e.summary ?? 'مكالمة مع الوكيل الصوتي', { callId: e.callId, durationSec: e.durationSec });
        break;
      }
      case 'alert': {
        const day = new Date().toISOString().slice(0, 10);
        await notifyPermission('growth.agents.manage', { type: 'SYSTEM', title: e.kind === 'cap' ? 'وكيل التواصل وصل سقف الإنفاق اليومي' : 'تنبيه من وكيل التواصل', body: String(e.message ?? '').slice(0, 300), link: '/growth/agents', dedupeKey: `growth-alert:${e.kind}:${day}` }, tx);
        break;
      }
      default:
        break;
    }
  }, { timeout: 20_000 });
}

// ───────────── One sync round ─────────────

let running = false;

/**
 * Push (keys when changed, knowledge/settings/free times when changed or every 10 minutes), then pull and apply
 * everything new. Runs every 15 seconds; does nothing until the engine is connected.
 */
export async function runGrowthSync(opts: { forcePush?: boolean } = {}) {
  if (running) {
    // A manual «sync now» (or a settings save) waits for the background round instead of being silently skipped.
    if (!opts.forcePush) return { skipped: true };
    for (let i = 0; i < 150 && running; i++) await new Promise((r) => setTimeout(r, 200));
    if (running) return { skipped: true };
  }
  running = true;
  const state = await loadSyncState();
  try {
    const conn = await loadConnections();
    if (!engineReady(conn)) return { skipped: true };
    const cfg = await loadGrowthConfig();
    const pushed = await pushSecrets(conn, opts.forcePush);
    if (pushed) {
      conn.pushedHash = pushed;
      await saveConnections(prisma, conn, null);
    }
    const snap = await buildSnapshot(cfg);
    const h = snapshotHash(snap);
    const stale = !state.snapshotAt || Date.now() - new Date(state.snapshotAt).getTime() > 10 * 60_000;
    if (opts.forcePush || h !== state.snapshotHash || stale) {
      await engineCall(conn, 'PUT', '/sync/snapshot', { ...snap, pushedAt: new Date().toISOString() });
      state.snapshotHash = h;
      state.snapshotAt = new Date().toISOString();
    }
    let applied = 0;
    for (let round = 0; round < 20; round++) {
      const r = await engineCall<{ events: Ev[]; more: boolean }>(conn, 'GET', `/sync/pull?after=${state.cursor}&limit=200`);
      for (const ev of r.events) {
        await applyEvent(ev, cfg);
        state.cursor = ev.seq;
        applied++;
      }
      await saveSyncState(state); // the next pull tells the engine these are safely stored
      if (!r.more) break;
    }
    state.lastOkAt = new Date().toISOString();
    state.lastError = null;
    await saveSyncState(state);
    return { applied };
  } catch (e) {
    state.lastError = (e as Error).message;
    state.lastErrorAt = new Date().toISOString();
    await saveSyncState(state);
    // Alert once an hour while the link is broken for more than 10 minutes.
    if (state.lastOkAt && Date.now() - new Date(state.lastOkAt).getTime() > 10 * 60_000) {
      await notifyPermission('growth.agents.manage', { type: 'SYSTEM', title: 'انقطع الاتصال بمحرّك الوكلاء', body: state.lastError.slice(0, 200), link: '/growth/connections', dedupeKey: `growth-sync-down:${new Date().toISOString().slice(0, 13)}` });
    }
    if (e instanceof EngineError) return { error: e.message };
    throw e;
  } finally {
    running = false;
  }
}

/** Housekeeping: event ids older than 60 days are no longer needed for de-duplication. */
export async function pruneEventLog() {
  await prisma.growthEventLog.deleteMany({ where: { processedAt: { lt: addDays(new Date(), -60) } } });
}
