-- The Weekly Six: rounds, the six shared matches in each round, and one
-- double-points Big Call per player per round.
--
-- A round runs Monday 00:00 to Sunday 23:59 SAST. The fixture sync creates
-- the current and next round and fills each with six matches
-- (src/lib/rounds.ts). An admin can pin a match by inserting a round_matches
-- row with source = 'admin'; the sync never removes rows, it only fills
-- empty slots.
--
-- Big Call points are kept apart from base points: the sync writes the base
-- score to predictions.points_awarded (unchanged meaning, so exact/right-result
-- counts and badges still work) and the extra Big Call points to
-- predictions.bonus_points. Tables add the two together.
--
-- Additive only: existing predictions get bonus_points = 0, so every current
-- total is unchanged.

create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  number int not null unique,
  starts_at timestamptz not null unique,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.round_matches (
  round_id uuid not null references public.rounds(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  slot smallint not null check (slot between 1 and 6),
  source text not null default 'auto' check (source in ('auto', 'admin')),
  created_at timestamptz not null default now(),
  primary key (round_id, match_id),
  unique (round_id, slot)
);

create index if not exists round_matches_match_id_idx on public.round_matches(match_id);

create table if not exists public.big_calls (
  user_id uuid not null references public.users(id) on delete cascade,
  round_id uuid not null references public.rounds(id) on delete cascade,
  match_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, round_id),
  foreign key (round_id, match_id) references public.round_matches(round_id, match_id) on delete cascade
);

alter table public.predictions add column if not exists bonus_points int not null default 0;

alter table public.rounds enable row level security;
alter table public.round_matches enable row level security;
alter table public.big_calls enable row level security;

create policy "Public can read rounds" on public.rounds for select using (true);
create policy "Public can read round matches" on public.round_matches for select using (true);
create policy "Users can read own big calls" on public.big_calls for select using ((select auth.uid()) = user_id);

revoke all on public.rounds from anon, authenticated;
revoke all on public.round_matches from anon, authenticated;
revoke all on public.big_calls from anon, authenticated;
grant select on public.rounds to anon, authenticated;
grant select on public.round_matches to anon, authenticated;
grant select on public.big_calls to authenticated;

-- Set, move or clear (p_match_id null) the caller's Big Call for a round.
-- A Big Call can't be placed on a match that has kicked off, and once the
-- chosen match kicks off it can't be moved or cleared.
create or replace function public.set_big_call(p_round_id uuid, p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_current uuid;
  v_kickoff timestamptz;
begin
  if v_user is null then
    raise exception 'Not authenticated';
  end if;

  select match_id into v_current
  from public.big_calls
  where user_id = v_user and round_id = p_round_id
  for update;

  if v_current is not null and v_current is distinct from p_match_id then
    select kickoff_time into v_kickoff from public.matches where id = v_current;
    if v_kickoff <= now() then
      raise exception 'Your Big Call is locked: that match has kicked off.';
    end if;
  end if;

  if p_match_id is null then
    delete from public.big_calls where user_id = v_user and round_id = p_round_id;
    return;
  end if;

  if not exists (
    select 1 from public.round_matches where round_id = p_round_id and match_id = p_match_id
  ) then
    raise exception 'That match is not in this round.';
  end if;

  select kickoff_time into v_kickoff from public.matches where id = p_match_id;
  if v_kickoff <= now() then
    raise exception 'That match has kicked off.';
  end if;

  insert into public.big_calls (user_id, round_id, match_id)
  values (v_user, p_round_id, p_match_id)
  on conflict (user_id, round_id)
  do update set match_id = excluded.match_id, updated_at = now();
end;
$$;

revoke execute on function public.set_big_call(uuid, uuid) from public, anon;
grant execute on function public.set_big_call(uuid, uuid) to authenticated;

-- Tables now add Big Call bonus points to the base points.
create or replace function public.leaderboard(p_competition_id uuid default null)
returns table (
  user_id uuid,
  display_name text,
  total_points integer,
  exact_scores integer,
  correct_outcomes integer,
  total_predictions integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.user_id,
    coalesce(u.display_name, u.username, 'Anonymous fan') as display_name,
    coalesce(sum(p.points_awarded + p.bonus_points), 0)::int as total_points,
    count(*) filter (where p.points_awarded = 5)::int as exact_scores,
    count(*) filter (where p.points_awarded in (3, 4))::int as correct_outcomes,
    count(*)::int as total_predictions
  from public.predictions p
  join public.matches m on m.id = p.match_id
  join public.competitions c on c.id = m.competition_id
  left join public.users u on u.id = p.user_id
  where (p_competition_id is null and c.is_active) or c.id = p_competition_id
  group by p.user_id, u.display_name, u.username;
$$;

create or replace function public.league_leaderboard(p_league uuid)
returns table (
  user_id uuid,
  display_name text,
  total_points integer,
  exact_scores integer,
  correct_outcomes integer,
  total_predictions integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_competition_id uuid;
begin
  if not public.is_league_member(p_league) then
    raise exception 'Not a member of this league';
  end if;
  select competition_id into v_competition_id from public.leagues where id = p_league;
  return query
  select
    m.user_id,
    coalesce(u.display_name, u.username, 'Anonymous fan') as display_name,
    coalesce(sum(p.points_awarded + p.bonus_points), 0)::int as total_points,
    count(p.id) filter (where p.points_awarded = 5)::int as exact_scores,
    count(p.id) filter (where p.points_awarded in (3, 4))::int as correct_outcomes,
    count(p.id)::int as total_predictions
  from public.league_members m
  join public.users u on u.id = m.user_id
  left join public.predictions p on p.user_id = m.user_id
    and (v_competition_id is null or exists (
      select 1 from public.matches mt where mt.id = p.match_id and mt.competition_id = v_competition_id
    ))
  where m.league_id = p_league
  group by m.user_id, u.display_name, u.username
  order by total_points desc;
end;
$$;
