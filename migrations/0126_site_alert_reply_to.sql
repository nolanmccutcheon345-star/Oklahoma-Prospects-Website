-- Snapshot one validated address for a single-request owner alert.
-- Existing alerts remain unchanged and are not replayed.
alter table site_alert_deliveries add column reply_to text;
