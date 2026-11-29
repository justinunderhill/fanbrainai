-- November 2026 review (NovemberReview.md): performance + hardening.
-- Additive except where noted: indexes, two read-only SQL functions, RLS policy
-- rewrites that keep the same rules, tighter function/column grants, and a data
-- fix for four World Cup penalty-shootout scores.

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
-- Settlement and the leaderboard join predictions on match_id; the existing
-- (user_id, match_id) unique index can't serve a match_id-only lookup.
create index if not exists predictions_match_id_idx on public.predictions(match_id);
-- Upcoming/live lists filter on status and sort by kickoff.
create index if not exists matches_status_kickoff_idx on public.matches(status, kickoff_time);
-- Team form filters on either side of a match.
create index if not exists matches_home_team_id_idx on public.matches(home_team_id);
create index if not exists matches_away_team_id_idx on public.matches(away_team_id);
-- Notifications look subscriptions up by user.
create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions(user_id);

-- ---------------------------------------------------------------------------
-- RLS: evaluate auth.uid() once per statement instead of once per row.
-- Same rules as before, only wrapped in (select ...).
-- ---------------------------------------------------------------------------
alter policy "Users can read own profile row" on public.users
  using ((select auth.uid()) = id);
alter policy "Users can update own profile row" on public.users
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
alter policy "Users can read own predictions" on public.predictions
  using ((select auth.uid()) = user_id);
alter policy "Users can create own predictions" on public.predictions
  with check ((select auth.uid()) = user_id);
alter policy "Users can update own predictions" on public.predictions
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy "Users can read own fan profile" on public.fan_profiles
  using ((select auth.uid()) = user_id);
alter policy "Users can read own push subscriptions" on public.push_subscriptions
  using ((select auth.uid()) = user_id);
alter policy "Users can create own push subscriptions" on public.push_subscriptions
  with check ((select auth.uid()) = user_id);
alter policy "Users can update own push subscriptions" on public.push_subscriptions
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy "Users can delete own push subscriptions" on public.push_subscriptions
  using ((select auth.uid()) = user_id);
alter policy "Owners can delete their leagues" on public.leagues
  using (owner_id = (select auth.uid()));
alter policy "Members can leave a league" on public.league_members
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Function hardening
-- ---------------------------------------------------------------------------
alter function public.prevent_late_prediction() set search_path = public;

-- The single-argument create_league predates 0007's optional competition param
-- and is unused; calls with only p_name resolve to the two-argument version.
drop function if exists public.create_league(text);

-- Postgres grants EXECUTE to PUBLIC by default, so anon could call these over
-- /rest/v1/rpc. They all check auth.uid(), but signed-out callers have no
-- reason to reach them. leaderboard() and league_by_invite() stay public on
-- purpose (public board, signed-out invite preview).
revoke execute on function public.create_league(text, uuid) from public, anon;
revoke execute on function public.join_league(text) from public, anon;
revoke execute on function public.is_league_member(uuid) from public, anon;
revoke execute on function public.league_leaderboard(uuid) from public, anon;
revoke execute on function public.transfer_league_ownership(uuid, uuid) from public, anon;
grant execute on function public.create_league(text, uuid) to authenticated;
grant execute on function public.join_league(text) to authenticated;
grant execute on function public.is_league_member(uuid) to authenticated;
grant execute on function public.league_leaderboard(uuid) to authenticated;
grant execute on function public.transfer_league_ownership(uuid, uuid) to authenticated;

-- Trigger function only; nobody should call it over RPC.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- matches/teams are public-readable via RLS + grants, so the view no longer
-- needs to run with its owner's privileges.
alter view public.matches_with_teams set (security_invoker = true);

-- ---------------------------------------------------------------------------
-- Read-only helpers (security invoker: RLS applies as the caller)
-- ---------------------------------------------------------------------------

-- League table for one competition, computed in the database instead of
-- shipping every match row to the server. Same rules as the old
-- computeStandings(): every team with a fixture appears, only final matches
-- with a known score count, sorted by points, goal difference, goals scored, name.
create or replace function public.competition_standings(p_competition_id uuid)
returns table (
  team json,
  played int,
  won int,
  drawn int,
  lost int,
  goals_for int,
  goals_against int,
  goal_diff int,
  points int
)
language sql
stable
security invoker
set search_path = public
as $$
  with sides as (
    select m.home_team_id as team_id, m.home_score as gf, m.away_score as ga,
           (m.status = 'final' and m.home_score is not null and m.away_score is not null) as counted
    from public.matches m
    where m.competition_id = p_competition_id
    union all
    select m.away_team_id, m.away_score, m.home_score,
           (m.status = 'final' and m.home_score is not null and m.away_score is not null)
    from public.matches m
    where m.competition_id = p_competition_id
  ),
  agg as (
    select
      team_id,
      count(*) filter (where counted)::int as played,
      count(*) filter (where counted and gf > ga)::int as won,
      count(*) filter (where counted and gf = ga)::int as drawn,
      count(*) filter (where counted and gf < ga)::int as lost,
      coalesce(sum(gf) filter (where counted), 0)::int as goals_for,
      coalesce(sum(ga) filter (where counted), 0)::int as goals_against
    from sides
    group by team_id
  )
  select
    json_build_object(
      'id', t.id,
      'name', t.name,
      'country_code', t.country_code,
      'group_name', t.group_name,
      'emoji_flag', t.emoji_flag,
      'crest_url', t.crest_url,
      'is_national_team', t.is_national_team
    ) as team,
    a.played,
    a.won,
    a.drawn,
    a.lost,
    a.goals_for,
    a.goals_against,
    (a.goals_for - a.goals_against) as goal_diff,
    (a.won * 3 + a.drawn) as points
  from agg a
  join public.teams t on t.id = a.team_id
  order by points desc, goal_diff desc, a.goals_for desc, t.name asc;
$$;

grant execute on function public.competition_standings(uuid) to anon, authenticated;

-- Soonest scheduled match the caller hasn't predicted yet (any match when
-- signed out). Replaces fetching every scheduled match to pick one in JS.
-- plpgsql so the predictions branch is only planned for signed-in callers:
-- anon has no select grant on predictions, and a plain SQL function fails the
-- privilege check at plan time even when that branch would never run.
create or replace function public.next_unpredicted_match(p_exclude_match_id uuid default null)
returns setof public.matches_with_teams
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return query
      select v.* from public.matches_with_teams v
      where v.status = 'scheduled'
        and v.kickoff_time > now()
        and (p_exclude_match_id is null or v.id <> p_exclude_match_id)
      order by v.kickoff_time asc
      limit 1;
  else
    return query
      select v.* from public.matches_with_teams v
      where v.status = 'scheduled'
        and v.kickoff_time > now()
        and (p_exclude_match_id is null or v.id <> p_exclude_match_id)
        and not exists (
          select 1 from public.predictions p
          where p.match_id = v.id and p.user_id = v_uid
        )
      order by v.kickoff_time asc
      limit 1;
  end if;
end;
$$;

grant execute on function public.next_unpredicted_match(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Data fix: penalty-shootout scores
-- ---------------------------------------------------------------------------
-- football-data's score.fullTime includes shootout goals (e.g. GER-PAR 1-1,
-- 3-4 on penalties was stored as 4-5). The adapter now stores the score after
-- extra time and keeps the shootout winner in winner_team_id. WC2026 is
-- archived, so the sync won't re-fetch these; correct them here. Points are
-- re-settled by the next sync run (it re-scores every final match).
update public.matches set home_score = 1, away_score = 1 where external_match_id = 'fd-537415'; -- GER v PAR
update public.matches set home_score = 1, away_score = 1 where external_match_id = 'fd-537418'; -- NED v MAR
update public.matches set home_score = 1, away_score = 1 where external_match_id = 'fd-537428'; -- AUS v EGY
update public.matches set home_score = 0, away_score = 0 where external_match_id = 'fd-537382'; -- SUI v COL
