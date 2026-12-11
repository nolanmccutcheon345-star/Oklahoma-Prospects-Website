-- Generated from migrations/0130_drop_acquisition_landing_path.sql; do not edit this copy.
CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());
DO $netlify_apply$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _migrations WHERE name = '0130_drop_acquisition_landing_path.sql') THEN
-- A5 review LOW-1 on PR #299: landing_path was stored but never read and could hold
-- paths with player/team IDs. 0129 was already applied to this PR's preview database,
-- so the unused column is removed by this follow-up migration instead of editing 0129.
ALTER TABLE account_acquisition DROP COLUMN IF EXISTS landing_path;

    INSERT INTO _migrations (name) VALUES ('0130_drop_acquisition_landing_path.sql');
  END IF;
END
$netlify_apply$;
