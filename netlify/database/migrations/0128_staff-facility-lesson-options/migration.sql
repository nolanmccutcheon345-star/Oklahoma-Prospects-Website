-- Generated from migrations/0128_staff_facility_lesson_options.sql; do not edit this copy.
CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());
DO $netlify_apply$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _migrations WHERE name = '0128_staff_facility_lesson_options.sql') THEN
-- The separate cage-only offers stay inactive until staff, cage and checkout are verified.
insert into club_services (
  id, kind, name, discipline, price, minutes, purpose, requires_assessment, active, sort_order
)
select
  'facility-' || lower(discipline) || '-60', 'lesson',
  '60-Minute ' || discipline || ' · Cage Fee', discipline, 40, 60,
  '$40 to PSA for the cage. Pay the instructor directly for instruction.',
  true, false, 46 + position::integer
from unnest(array['Pitching', 'Hitting', 'Catching', 'Fielding'])
with ordinality as offerings(discipline, position)
on conflict (id) do nothing;

    INSERT INTO _migrations (name) VALUES ('0128_staff_facility_lesson_options.sql');
  END IF;
END
$netlify_apply$;
