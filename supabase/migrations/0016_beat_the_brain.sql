-- Beat the Brain: FanBrain's own picks for every Weekly Six match.
--
-- The Brain's scores come from a small stats model over stored league tables
-- (src/lib/brain.ts), not from the AI; the AI only writes a one-line quip.
-- Its picks are scored by the same code as everyone's (src/lib/scoring.ts),
-- and one pick per round is its Big Call.
--
-- Picks stay hidden until their match kicks off: the read policy only returns
-- rows for matches that have started. rounds.brain_locked_at tells the app
-- the Brain has picked without revealing what.
--
-- Additive only.

alter table public.rounds add column if not exists brain_locked_at timestamptz;

create table if not exists public.brain_picks (
  round_id uuid not null,
  match_id uuid not null,
  predicted_home_score int not null check (predicted_home_score between 0 and 15),
  predicted_away_score int not null check (predicted_away_score between 0 and 15),
  predicted_winner_team_id uuid references public.teams(id),
  is_big_call boolean not null default false,
  quip text,
  points_awarded int not null default 0,
  bonus_points int not null default 0,
  created_at timestamptz not null default now(),
  primary key (round_id, match_id),
  foreign key (round_id, match_id) references public.round_matches(round_id, match_id) on delete cascade
);

create unique index if not exists brain_picks_one_big_call on public.brain_picks(round_id) where is_big_call;
create index if not exists brain_picks_match_id_idx on public.brain_picks(match_id);

alter table public.brain_picks enable row level security;

create policy "Public can read brain picks after kickoff" on public.brain_picks
  for select using (
    exists (select 1 from public.matches m where m.id = match_id and m.kickoff_time <= now())
  );

revoke all on public.brain_picks from anon, authenticated;
grant select on public.brain_picks to anon, authenticated;
