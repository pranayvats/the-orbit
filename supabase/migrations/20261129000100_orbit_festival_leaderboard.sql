create table public.orbit_festival_scores (
  match_id uuid not null,
  seat smallint not null,
  mode text not null check (mode in ('solo', 'split')),
  nickname text not null check (nickname ~ '^[[:alnum:]][[:alnum:] ._-]{0,13}$' and nickname = btrim(nickname)),
  score integer not null check (score between 1 and 5000),
  posted_at timestamptz not null default now(),
  primary key (match_id, seat),
  constraint festival_valid_seat check (seat = 1 or (seat = 2 and mode = 'split'))
);
create index orbit_festival_rank on public.orbit_festival_scores (mode, score desc, posted_at asc);
alter table public.orbit_festival_scores enable row level security;
revoke all on public.orbit_festival_scores from public, anon, authenticated;
grant select on public.orbit_festival_scores to anon;
grant insert (match_id, seat, mode, nickname, score) on public.orbit_festival_scores to anon;
create policy festival_read on public.orbit_festival_scores for select to anon using (true);
create policy festival_post on public.orbit_festival_scores for insert to anon with check (true);
