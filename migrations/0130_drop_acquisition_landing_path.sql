-- A5 review LOW-1 on PR #299: landing_path was stored but never read and could hold
-- paths with player/team IDs. 0129 was already applied to this PR's preview database,
-- so the unused column is removed by this follow-up migration instead of editing 0129.
ALTER TABLE account_acquisition DROP COLUMN IF EXISTS landing_path;
