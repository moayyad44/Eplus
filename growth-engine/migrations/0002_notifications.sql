-- Messages the clinic starts itself (invoice thanks, campaigns, greetings): sent with an approved WhatsApp template to
-- a patient's number, outside any conversation. "ref" is the clinic's own id: the same ref is never sent twice, so a
-- retry after a lost answer cannot message the patient again. Delivery / read / failure come back through the outbox.
CREATE TABLE notifications (
  ref         TEXT PRIMARY KEY,
  platform_id TEXT UNIQUE,
  to_number   TEXT NOT NULL,
  status      TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX notifications_created ON notifications (created_at);
