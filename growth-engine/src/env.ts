/** Bindings of the Worker. Only SYNC_SECRET is a Cloudflare secret; every other key arrives from EmergencyPlus. */
export interface Env {
  DB: D1Database;
  /** Shared with EmergencyPlus (entered once in its connection screen). Also the key that encrypts stored keys. */
  SYNC_SECRET: string;
  DEBOUNCE_MS?: string;
  /** Test-only overrides (local mock servers). Unset in production → the official endpoints. */
  GRAPH_BASE?: string;
  ANTHROPIC_BASE?: string;
  ELEVEN_BASE?: string;
}

export type Channel = 'WHATSAPP' | 'MESSENGER' | 'INSTAGRAM' | 'PHONE' | 'TEST';
export type Mode = 'AGENT' | 'HUMAN';

/** Keys entered in EmergencyPlus → pushed here over TLS → stored encrypted. Never returned by any endpoint. */
export interface Secrets {
  anthropicKey?: string | null;
  metaAppSecret?: string | null;
  metaVerifyToken?: string | null;
  metaAppId?: string | null;
  waToken?: string | null;
  waPhoneNumberId?: string | null;
  pageId?: string | null;
  pageToken?: string | null;
  igAccountId?: string | null;
  elevenlabsKey?: string | null;
  voiceToolSecret?: string | null;
  voiceWebhookSecret?: string | null;
  graphVersion?: string | null;
}

export interface SnapshotService {
  id: string;
  name: string;
  description?: string | null;
  audience?: string | null;
  valueProposition?: string | null;
  approach?: string | null;
  offerings: { name: string; price: number | null; note?: string | null }[];
}

/** Everything the agents may know, pushed by EmergencyPlus (approved knowledge only, publishable prices only). */
export interface Snapshot {
  pushedAt: string;
  clinic: { name?: string | null; address?: string | null; phone?: string | null; website?: string | null; workingHours?: string | null };
  currency: string;
  services: SnapshotService[];
  knowledge: { id: string; category: string; title: string; question?: string | null; content: string; service?: string | null }[];
  /** Free booking times for the next days, per service line (computed at the clinic from the real appointments). */
  availability: { serviceId: string; serviceName: string; slots: string[] }[];
  config: {
    timezone: string;
    social: { enabled: boolean; model: string; dailyCapUsd: number; whatsapp: boolean; messenger: boolean; instagram: boolean };
    voice: { enabled: boolean; model: string; dailyCapUsd: number; costPerMinUsd: number };
    disclosure: string;
    handoffMessage: string;
    unknownAnswerMessage: string;
    emergencyMessage: string;
    emergencyKeywords: string[];
    stopKeywords: string[];
    retentionDays: number;
  };
}
