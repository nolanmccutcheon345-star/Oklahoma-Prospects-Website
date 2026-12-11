-- Generated from migrations/0126_site_alert_reply_to.sql; do not edit this copy.
CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());
DO $netlify_apply$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _migrations WHERE name = '0126_site_alert_reply_to.sql') THEN
-- Snapshot one validated address for a single-request owner alert.
-- Existing alerts remain unchanged and are not replayed.
alter table site_alert_deliveries add column reply_to text;

    INSERT INTO _migrations (name) VALUES ('0126_site_alert_reply_to.sql');
  END IF;
END
$netlify_apply$;
