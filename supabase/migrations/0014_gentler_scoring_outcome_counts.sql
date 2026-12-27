-- Gentler scoring (5/4/3/1) for matches kicking off from 28 December 2026.
--
-- Points are still computed in src/lib/scoring.ts; this migration only keeps
-- the leaderboard counts honest. A right result can now be worth 3 or 4 (4 when
-- the margin also matches), so `correct_outcomes` counts both instead of only 3.
-- 1-point picks (one team's goals right, wrong result) count towards
-- total_points but are neither exact scores nor correct outcomes.
--
-- Existing rows only ever hold 0, 3 or 5, so every current total and count is
-- unchanged. Function signatures and return shapes are unchanged.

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
    coalesce(sum(p.points_awarded), 0)::int as total_points,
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
    coalesce(sum(p.points_awarded), 0)::int as total_points,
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
