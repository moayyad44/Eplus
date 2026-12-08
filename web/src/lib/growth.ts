import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { Tone } from '@/components/ui';

export const CHANNELS = ['PHONE', 'WHATSAPP', 'MESSENGER', 'INSTAGRAM', 'WALK_IN', 'REFERRAL', 'OTHER'] as const;
export type Channel = (typeof CHANNELS)[number];
export const LEAD_STATUSES = ['NEW', 'INTERESTED', 'APPOINTMENT_REQUESTED', 'APPOINTMENT_CONFIRMED', 'VISITED', 'NOT_INTERESTED', 'FOLLOW_UP', 'HUMAN_SUPPORT'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const KB_CATEGORIES = ['CLINIC', 'LOCATION', 'CONTACT', 'HOURS', 'SERVICE', 'FAQ', 'OBJECTION', 'OFFER', 'BOOKING_POLICY', 'INTAKE', 'STAFF', 'MARKETING', 'OTHER'] as const;
export type KbCategory = (typeof KB_CATEGORIES)[number];

export const statusTone: Record<LeadStatus, Tone> = {
  NEW: 'info', INTERESTED: 'primary', APPOINTMENT_REQUESTED: 'violet', APPOINTMENT_CONFIRMED: 'success', VISITED: 'success',
  NOT_INTERESTED: 'neutral', FOLLOW_UP: 'warning', HUMAN_SUPPORT: 'danger',
};

export interface Lead {
  id: string; fullName: string | null; phone: string | null; source: Channel; sourceDetail: string | null; growthServiceId: string | null; status: LeadStatus;
  interest: number | null; requestedAt: string | null; requestNote: string | null; confirmedAt: string | null; visitedAt: string | null; agentNotes: string | null;
  notes: string | null; lostReason: string | null; assignedToId: string | null; patientId: string | null; appointmentId: string | null; firstContactAt: string;
  lastContactAt: string; nextFollowUpAt: string | null; followUpAttempts: number; doNotContact: boolean; marketingConsent: boolean; mergedIntoId: string | null;
  growthService: { id: string; name: string } | null; assignedTo: { id: string; fullName: string } | null; patient: { id: string; fileNumber: string; fullName?: string; phone?: string } | null;
}
export interface LeadDetail extends Lead {
  appointment: { id: string; startAt: string; status: string; doctor: { fullName: string } } | null;
  identities: { id: string; channel: Channel; externalId: string; displayName: string | null }[];
  activities: { id: string; type: string; channel: Channel | null; body: string | null; meta: Record<string, string> | null; actor: string | null; createdAt: string }[];
  questions: { id: string; question: string; status: string; createdAt: string }[];
  patientMatches: { id: string; fileNumber: string; fullName: string; phone: string }[];
  results: { visits: number; invoices: number; revenue: number; lastVisitAt: string | null } | null;
  conversations: { id: string; channel: Channel; mode: 'AGENT' | 'HUMAN'; lastMessageAt: string; preview: string | null; needsAttention: boolean }[];
  calls: { id: string; startedAt: string; durationSec: number; summary: string | null; successful: string | null }[];
}
export interface GrowthService {
  id: string; name: string; description: string | null; audience: string | null; valueProposition: string | null; approach: string | null; isActive: boolean; sortOrder: number;
  items: { serviceId: string; publishPrice: boolean; note: string | null; service: { id: string; code: string; name: string; price: number; isActive: boolean; deletedAt: string | null } }[];
  _count: { knowledge: number; leads: number };
}
export interface Knowledge {
  id: string; category: KbCategory; title: string; question: string | null; content: string; growthServiceId: string | null; status: 'DRAFT' | 'APPROVED' | 'ARCHIVED';
  version: number; approvedAt: string | null; updatedAt: string; growthService: { id: string; name: string } | null; updatedByName: string | null; approvedByName: string | null;
}

export const useGrowthServices = () => useQuery({ queryKey: ['growth', 'services'], queryFn: () => api.get<GrowthService[]>('/growth/services'), staleTime: 30_000 });
export const useGrowthStaff = () => useQuery({ queryKey: ['growth', 'staff'], queryFn: () => api.get<{ id: string; fullName: string }[]>('/growth/staff'), staleTime: 60_000 });

/** «2026-12-08T10:30» for a datetime-local input from an ISO date. */
export const toInput = (v: string | null | undefined) => {
  if (!v) return '';
  const d = new Date(v);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fromInput = (v: string) => (v ? new Date(v).toISOString() : null);

export type ConvMode = 'AGENT' | 'HUMAN';
export interface Conversation {
  id: string; engineId: string; leadId: string | null; channel: Channel; externalId: string; displayName: string | null; mode: ConvMode;
  lastInboundAt: string | null; lastMessageAt: string; preview: string | null; unread: number; needsAttention: boolean; urgent: boolean; attentionReason: string | null;
  windowOpen: boolean; lead: { id: string; fullName: string | null; phone: string | null; status: LeadStatus; assignedTo?: { fullName: string } | null } | null;
}
export interface ConvMessage { id: string; direction: 'IN' | 'OUT'; author: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM'; type: string; body: string | null; meta: Record<string, unknown> | null; status: string | null; at: string }
export interface ConversationDetail extends Conversation { messages: ConvMessage[]; template: { name: string; language: string } }
export interface Call { id: string; startedAt: string; durationSec: number; summary: string | null; successful: string | null; caller?: string | null; transcript?: { role: string; text: string }[] | null; costUsd?: string; lead?: { id: string; fullName: string | null; phone: string | null; status: LeadStatus } | null }

export const useDoctors = () => useQuery({ queryKey: ['growth', 'doctors'], queryFn: () => api.get<{ id: string; fullName: string }[]>('/growth/doctors'), staleTime: 60_000 });
export const usd = (v: unknown) => `$${Number(v ?? 0).toFixed(Number(v ?? 0) < 1 ? 4 : 2)}`;
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
