-- Generated from migrations/0129_account_acquisition.sql; do not edit this copy.
CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());
DO $netlify_apply$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _migrations WHERE name = '0129_account_acquisition.sql') THEN
-- W2: first-touch acquisition source for new accounts (owner reporting only).
-- One row per account, written once by the account holder's own session.
-- Holds a fixed-choice answer and campaign tags only; no free text, no PII.
CREATE TABLE account_acquisition (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  heard_about text CHECK (heard_about IN (
    'google_search','google_maps','facebook','instagram','nextdoor','friend_family',
    'coach_team','event_tournament','drove_by','returning','other'
  )),
  utm_source text CHECK (utm_source ~ '^[a-z0-9 _.+/:-]{1,100}$'),
  utm_medium text CHECK (utm_medium ~ '^[a-z0-9 _.+/:-]{1,100}$'),
  utm_campaign text CHECK (utm_campaign ~ '^[a-z0-9 _.+/:-]{1,100}$'),
  landing_path text CHECK (landing_path ~ '^/[A-Za-z0-9/_.-]{0,199}$'),
  first_seen_at timestamptz,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (heard_about IS NOT NULL OR utm_source IS NOT NULL OR utm_medium IS NOT NULL OR utm_campaign IS NOT NULL)
);
CREATE INDEX account_acquisition_recorded ON account_acquisition(recorded_at);
ALTER TABLE account_acquisition ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON account_acquisition FROM public;

    INSERT INTO _migrations (name) VALUES ('0129_account_acquisition.sql');
  END IF;
END
$netlify_apply$;
