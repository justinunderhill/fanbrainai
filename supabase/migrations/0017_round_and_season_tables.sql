-- Weekly Six tables: one round, or a run of rounds (the season).
--
-- Only Weekly Six picks count (predictions on a round's six matches); side
-- picks on other matches don't. Only final matches count, so nothing about
-- a match that hasn't finished is exposed. The Brain is returned as one extra
-- row (is_brain = true, user_id null) when it has scored picks in range.
--
-- p_before limits the table to matches that kicked off before that instant,
-- which lets the app compare "now" with "before the latest result" to show
-- who moved. p_league limits players to a private league's members and needs
-- the caller to be a member.
--
-- Read-only and additive.

create or replace function public.six_table(
  p_from int,
  p_to int,
  p_before timestamptz default null,
  p_league uuid default null
)
returns table (
  user_id uuid,
  display_name text,
  is_brain boolean,
  points integer,
  exact_scores integer,
  correct_results integer,
  picks_scored integer,
  big_call_points integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_league is not null and not public.is_league_member(p_league) then
    raise exception 'Not a member of this league';
  end if;

  return query
  with finals as (
    select rm.round_id, rm.match_id
    from public.round_matches rm
    join public.rounds r on r.id = rm.round_id
    join public.matches m on m.id = rm.match_id
    where r.number between p_from and p_to
      and m.status = 'final'
      and (p_before is null or m.kickoff_time < p_before)
  )
  select
    p.user_id,
    coalesce(u.display_name, u.username, 'Anonymous fan') as display_name,
    false as is_brain,
    sum(p.points_awarded + p.bonus_points)::int as points,
    (count(*) filter (where p.points_awarded = 5))::int as exact_scores,
    (count(*) filter (where p.points_awarded in (3, 4)))::int as correct_results,
    count(*)::int as picks_scored,
    sum(p.bonus_points)::int as big_call_points
  from public.predictions p
  join finals f on f.match_id = p.match_id
  left join public.users u on u.id = p.user_id
  where p_league is null
    or exists (select 1 from public.league_members lm where lm.league_id = p_league and lm.user_id = p.user_id)
  group by p.user_id, u.display_name, u.username

  union all

  select
    null::uuid,
    'The Brain'::text,
    true,
    sum(b.points_awarded + b.bonus_points)::int,
    (count(*) filter (where b.points_awarded = 5))::int,
    (count(*) filter (where b.points_awarded in (3, 4)))::int,
    count(*)::int,
    sum(b.bonus_points)::int
  from public.brain_picks b
  join finals f on f.round_id = b.round_id and f.match_id = b.match_id
  having count(*) > 0;
end;
$$;

revoke execute on function public.six_table(int, int, timestamptz, uuid) from public;
grant execute on function public.six_table(int, int, timestamptz, uuid) to anon, authenticated;
