-- Multiple laps, pickups and rescues can exceed 5,000 points in 90 seconds.
-- Keep a finite upper bound and keep zero/negative scores off the public board.
alter table public.orbit_festival_scores
  drop constraint orbit_festival_scores_score_check,
  add constraint orbit_festival_scores_score_check check (score between 1 and 50000);
