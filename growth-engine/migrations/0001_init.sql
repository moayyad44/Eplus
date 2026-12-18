-- Small, short-lived store of the cloud engine. The clinic keeps the real records; this is only what is needed
-- to answer customers 24h a day. Finished conversations are deleted after the retention days set in EmergencyPlus.
CREATE TABLE kv (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE conversations (
  id              TEXT PRIMARY KEY,
  channel         TEXT NOT NULL,              -- WHATSAPP | MESSENGER | INSTAGRAM | PHONE | TEST
  external_id     TEXT NOT NULL,              -- wa_id / PSID / IGSID / caller number / test session
  display_name    TEXT,
  phone           TEXT,
  mode            TEXT NOT NULL DEFAULT 'AGENT', -- AGENT answers, HUMAN = staff took over (agent silent)
  memory          TEXT NOT NULL DEFAULT '{}',    -- what the agent learned: name, service, interest, booking…
  disclosed       INTEGER NOT NULL DEFAULT 0,    -- the "I am an AI assistant" line was said
  test            INTEGER NOT NULL DEFAULT 0,
  last_inbound_at INTEGER,
  last_message_at INTEGER NOT NULL,
  created_at      INTEGER NOT NULL,
  UNIQUE (channel, external_id)
);
CREATE INDEX conversations_last ON conversations (last_message_at);

CREATE TABLE messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  platform_id     TEXT UNIQUE,                  -- Meta message id: the same webhook twice is stored once
  direction       TEXT NOT NULL,                -- IN | OUT
  author          TEXT NOT NULL,                -- CUSTOMER | AGENT | STAFF | SYSTEM
  type            TEXT NOT NULL DEFAULT 'text',
  body            TEXT,
  meta            TEXT,
  status          TEXT,
  created_at      INTEGER NOT NULL
);
CREATE INDEX messages_conv ON messages (conversation_id, created_at);

-- Outbox read by the clinic (outbound connection from the clinic only).
CREATE TABLE events (
  seq             INTEGER PRIMARY KEY AUTOINCREMENT,
  id              TEXT NOT NULL UNIQUE,
  type            TEXT NOT NULL,
  conversation_id TEXT,
  payload         TEXT NOT NULL,
  created_at      INTEGER NOT NULL
);

CREATE TABLE usage (
  day           TEXT NOT NULL,
  agent         TEXT NOT NULL,
  cost_usd      REAL NOT NULL DEFAULT 0,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read    INTEGER NOT NULL DEFAULT 0,
  calls         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, agent)
);
