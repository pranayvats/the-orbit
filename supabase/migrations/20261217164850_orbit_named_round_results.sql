-- Keep existing nicknames, per-seat uniqueness, RLS and the 50,000 point ceiling.
-- A finished match can also end with zero points.
alter table public.orbit_festival_scores
  drop constraint if exists festival_generated_callsign,
  drop constraint orbit_festival_scores_score_check,
  add constraint orbit_festival_scores_score_check check (score between 0 and 50000);
