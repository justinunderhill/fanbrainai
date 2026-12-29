-- FanBrain AI schema: full current state (through migration 0011).
--
-- Use this to create a fresh database in one go (Supabase SQL Editor), then run
-- supabase/seed.sql for sample fixtures. Existing databases change only through
-- the additive files in supabase/migrations/ — keep this file in sync with them.
--
-- Not included: the every-30-minutes fixture sync schedule. That's operational
-- setup (pg_cron + a Vault secret) in migrations/0012_sync_fixtures_cron.sql.

create extension if not exists "pgcrypto";

create type public.match_status as enum ('scheduled', 'live', 'final', 'postponed');
create type public.prediction_outcome as enum ('HOME', 'DRAW', 'AWAY');
create type public.prediction_style as enum ('head', 'heart', 'chaos', 'underdog', 'tactical', 'vibes');

create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  username text unique,
  avatar_url text,
  created_at timestamptz not null default now()
);

-- A named competition/season from one provider. Matches belong to exactly one.
-- is_active drives the default views (matches, leaderboard, sync loop); archived
-- competitions stay queryable by code. type decides teams.is_national_team.
create table public.competitions (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  season text not null,
  provider text not null,
  provider_code text not null,
  is_active boolean not null default true,
  type text not null default 'club' check (type in ('club', 'national')),
  created_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  country_code text not null,
  group_name text,
  emoji_flag text,
  -- Provider crest image. TeamBadge shows it for clubs; national teams get a flag.
  crest_url text,
  -- Set at sync time from the competition type, never inferred from country_code
  -- (club abbreviations collide with ISO codes, e.g. Chelsea 'CHE').
  is_national_team boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  external_match_id text unique,
  competition_id uuid not null references public.competitions(id),
  home_team_id uuid not null references public.teams(id),
  away_team_id uuid not null references public.teams(id),
  kickoff_time timestamptz not null,
  venue text,
  stage text not null default 'Group stage',
  -- Level score needs a shootout winner. Set explicitly at sync time.
  is_knockout boolean not null default false,
  status public.match_status not null default 'scheduled',
  -- Score after extra time (shootout goals excluded); the shootout result is
  -- carried by winner_team_id.
  home_score int,
  away_score int,
  winner_team_id uuid references public.teams(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint different_teams check (home_team_id <> away_team_id),
  constraint scores_non_negative check ((home_score is null or home_score >= 0) and (away_score is null or away_score >= 0))
);

create index matches_competition_id_idx on public.matches(competition_id);
create index matches_status_kickoff_idx on public.matches(status, kickoff_time);
create index matches_home_team_id_idx on public.matches(home_team_id);
create index matches_away_team_id_idx on public.matches(away_team_id);

create table public.predictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  predicted_home_score int not null check (predicted_home_score >= 0 and predicted_home_score <= 15),
  predicted_away_score int not null check (predicted_away_score >= 0 and predicted_away_score <= 15),
  predicted_outcome public.prediction_outcome not null,
  -- Team the fan calls to advance on penalties for a level knockout pick (null otherwise).
  -- Mirrors matches.winner_team_id so the same scoring helper grades both sides.
  predicted_winner_team_id uuid references public.teams(id),
  prediction_style public.prediction_style not null,
  user_reason text,
  locked_at timestamptz,
  -- Written only by the fixture sync (src/lib/scoring.ts). AI never awards points.
  points_awarded int not null default 0,
  -- Extra points from a Weekly Six Big Call (equal to points_awarded when the
  -- pick was the player's Big Call, else 0). Tables add the two together.
  bonus_points int not null default 0,
  -- AI text, written server-side by the /api/ai/* routes only.
  ai_verdict text,
  ai_roast text,
  ai_debrief text,
  -- Unguessable, unlisted share handle for the public /r/[token] page. Read
  -- server-side via the service-role admin client; no anon grant is added.
  share_token uuid not null default gen_random_uuid(),
  -- Idempotency guard: set once a result push covering this settled pick has
  -- been sent, so re-runs of the 30-min sync never re-notify.
  result_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, match_id)
);

create unique index predictions_share_token_key on public.predictions(share_token);
create index predictions_match_id_idx on public.predictions(match_id);

create table public.fan_profiles (
  user_id uuid primary key references public.users(id) on delete cascade,
  personality_type text not null,
  logic_score int not null check (logic_score between 0 and 100),
  chaos_score int not null check (chaos_score between 0 and 100),
  loyalty_score int not null check (loyalty_score between 0 and 100),
  risk_score int not null check (risk_score between 0 and 100),
  summary text not null,
  -- Unguessable, unlisted share handle. Read server-side via the service-role
  -- admin client (see /p/[token]); no anon grant is added to this table.
  share_token uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now()
);

create unique index fan_profiles_share_token_key on public.fan_profiles(share_token);

-- Web push subscriptions for personal result notifications. One row per browser
-- endpoint; a user can have several (multiple devices/browsers). See
-- src/app/api/push/* and src/lib/notifications/.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text unique not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);

create index push_subscriptions_user_id_idx on public.push_subscriptions(user_id);

-- Idempotency log for deadline reminders: one row per (user, match) once we've
-- nudged that user about an unpredicted match kicking off soon. Touched only by
-- the service-role admin client (RLS-exempt) — no grants/policies.
create table public.prediction_reminders (
  user_id uuid not null references public.users(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (user_id, match_id)
);

-- Matches with both teams inlined, in the MatchWithTeams shape the app uses.
-- security_invoker: matches/teams are public-readable, so no owner privileges.
create view public.matches_with_teams with (security_invoker = true) as
select
  m.id,
  m.stage,
  m.venue,
  m.kickoff_time,
  m.status,
  m.home_score,
  m.away_score,
  json_build_object(
    'id', ht.id,
    'name', ht.name,
    'country_code', ht.country_code,
    'group_name', ht.group_name,
    'emoji_flag', ht.emoji_flag,
    'crest_url', ht.crest_url,
    'is_national_team', ht.is_national_team
  ) as home_team,
  json_build_object(
    'id', at.id,
    'name', at.name,
    'country_code', at.country_code,
    'group_name', at.group_name,
    'emoji_flag', at.emoji_flag,
    'crest_url', at.crest_url,
    'is_national_team', at.is_national_team
  ) as away_team,
  m.competition_id,
  m.is_knockout
from public.matches m
join public.teams ht on ht.id = m.home_team_id
join public.teams at on at.id = m.away_team_id;

-- Fan standings. p_competition_id = null sums predictions on active-competition
-- matches only (the default board); a specific id scopes to that competition,
-- active or archived. Definer because predictions are owner-only under RLS;
-- exposes display names and aggregates only.
create or replace function public.leaderboard(p_competition_id uuid default null)
returns table (
  user_id uuid,
  display_name text,
  total_points int,
  exact_scores int,
  correct_outcomes int,
  total_predictions int
)
language sql
stable
security definer set search_path = public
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

-- League table for one competition, computed from stored matches: every team
-- with a fixture appears, only final matches with a known score count, sorted by
-- points, goal difference, goals scored, name.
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

-- Soonest scheduled match the caller hasn't predicted yet (any match when signed
-- out). plpgsql so the predictions branch is only planned for signed-in callers:
-- anon has no select grant on predictions.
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

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.users (id, display_name, username)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
    lower(regexp_replace(split_part(new.email, '@', 1), '[^a-zA-Z0-9_]', '', 'g')) || '-' || left(new.id::text, 8)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

create or replace function public.prevent_late_prediction()
returns trigger
language plpgsql
set search_path = public
as $$
declare kickoff timestamptz;
begin
  select kickoff_time into kickoff from public.matches where id = new.match_id;
  if kickoff <= now() then
    raise exception 'Predictions are locked for this match.';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_late_prediction_trigger on public.predictions;
create trigger prevent_late_prediction_trigger
before insert or update of predicted_home_score, predicted_away_score, predicted_outcome, predicted_winner_team_id, prediction_style, user_reason
on public.predictions
for each row execute function public.prevent_late_prediction();

alter table public.users enable row level security;
alter table public.competitions enable row level security;
alter table public.teams enable row level security;
alter table public.matches enable row level security;
alter table public.predictions enable row level security;
alter table public.fan_profiles enable row level security;
alter table public.push_subscriptions enable row level security;
-- No policies/grants: only the service-role admin client (RLS-exempt) reads/writes this.
alter table public.prediction_reminders enable row level security;

-- (select auth.uid()) is evaluated once per statement rather than once per row.
create policy "Public can read competitions" on public.competitions for select using (true);
create policy "Public can read teams" on public.teams for select using (true);
create policy "Public can read matches" on public.matches for select using (true);
create policy "Users can read own profile row" on public.users for select using ((select auth.uid()) = id);
create policy "Users can update own profile row" on public.users for update using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "Users can read own predictions" on public.predictions for select using ((select auth.uid()) = user_id);
create policy "Users can create own predictions" on public.predictions for insert with check ((select auth.uid()) = user_id);
create policy "Users can update own predictions" on public.predictions for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users can read own fan profile" on public.fan_profiles for select using ((select auth.uid()) = user_id);
-- Users manage only their own push subscriptions. Sends run via the service-role
-- admin client (RLS-exempt), so no select/update policy is needed for delivery.
create policy "Users can read own push subscriptions" on public.push_subscriptions for select using ((select auth.uid()) = user_id);
create policy "Users can create own push subscriptions" on public.push_subscriptions for insert with check ((select auth.uid()) = user_id);
create policy "Users can update own push subscriptions" on public.push_subscriptions for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users can delete own push subscriptions" on public.push_subscriptions for delete using ((select auth.uid()) = user_id);

grant usage on schema public to anon, authenticated;

revoke all on public.users from anon, authenticated;
revoke all on public.competitions from anon, authenticated;
revoke all on public.teams from anon, authenticated;
revoke all on public.matches from anon, authenticated;
revoke all on public.predictions from anon, authenticated;
revoke all on public.fan_profiles from anon, authenticated;
revoke all on public.push_subscriptions from anon, authenticated;

grant select on public.competitions to anon, authenticated;
grant select on public.teams to anon, authenticated;
grant select on public.matches to anon, authenticated;

grant select on public.users to authenticated;
grant update (display_name, username, avatar_url) on public.users to authenticated;

grant select on public.predictions to authenticated;
grant insert (
  user_id,
  match_id,
  predicted_home_score,
  predicted_away_score,
  predicted_outcome,
  predicted_winner_team_id,
  prediction_style,
  user_reason
) on public.predictions to authenticated;
grant update (
  predicted_home_score,
  predicted_away_score,
  predicted_outcome,
  predicted_winner_team_id,
  prediction_style,
  user_reason
) on public.predictions to authenticated;

grant select on public.fan_profiles to authenticated;

grant select, delete on public.push_subscriptions to authenticated;
grant insert (user_id, endpoint, p256dh, auth, last_used_at) on public.push_subscriptions to authenticated;
-- endpoint is included because the subscribe route upserts on conflict (endpoint),
-- and Postgres checks UPDATE privileges on every column in the DO UPDATE SET list
-- (even on a first insert that never hits the conflict path).
grant update (user_id, endpoint, p256dh, auth, last_used_at) on public.push_subscriptions to authenticated;

grant select on public.matches_with_teams to anon, authenticated;

-- Public on purpose: the board and league tables are visible signed out.
grant execute on function public.leaderboard(uuid) to anon, authenticated;
grant execute on function public.competition_standings(uuid) to anon, authenticated;
grant execute on function public.next_unpredicted_match(uuid) to anon, authenticated;
-- Trigger function only; nobody should call it over RPC.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ============================================================================
-- Private leagues: friends form a group and compete on a members-only board.
-- Predictions are RLS-restricted to their own user, so the members-scoped
-- leaderboard and the join-before-you're-a-member lookups run through
-- SECURITY DEFINER functions (same pattern as handle_new_user) rather than
-- broad table grants.
-- ============================================================================

create table public.leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 60),
  owner_id uuid not null references public.users(id) on delete cascade,
  -- Short, unguessable, URL-safe handle shared as /leagues/join/<code>.
  invite_code text unique not null default encode(gen_random_bytes(6), 'hex'),
  -- Null means the league spans all competitions; set to scope it to one.
  competition_id uuid references public.competitions(id),
  created_at timestamptz not null default now()
);

create table public.league_members (
  league_id uuid not null references public.leagues(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);

create index league_members_user_id_idx on public.league_members(user_id);

-- Membership check used inside RLS policies. SECURITY DEFINER so it bypasses RLS
-- on league_members and avoids the policy recursing into itself.
create or replace function public.is_league_member(p_league uuid)
returns boolean
language sql
security definer set search_path = public
as $$
  select exists (
    select 1 from public.league_members
    where league_id = p_league and user_id = auth.uid()
  );
$$;

-- Create a league (optionally scoped to one competition) and add the caller as
-- its first member, atomically, so a league can never exist without its owner.
create or replace function public.create_league(p_name text, p_competition_id uuid default null)
returns public.leagues
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_league public.leagues;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if char_length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'League name is required';
  end if;
  if p_competition_id is not null and not exists (select 1 from public.competitions where id = p_competition_id) then
    raise exception 'Unknown competition';
  end if;
  insert into public.leagues (name, owner_id, competition_id)
  values (trim(p_name), v_uid, p_competition_id)
  returning * into v_league;
  insert into public.league_members (league_id, user_id)
  values (v_league.id, v_uid);
  return v_league;
end;
$$;

-- Join a league by invite code. Definer so a non-member can insert their own
-- membership row (there is intentionally no direct insert grant/policy).
create or replace function public.join_league(p_invite_code text)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_league_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  select id into v_league_id from public.leagues where invite_code = p_invite_code;
  if v_league_id is null then
    raise exception 'League not found';
  end if;
  insert into public.league_members (league_id, user_id)
  values (v_league_id, v_uid)
  on conflict (league_id, user_id) do nothing;
  return v_league_id;
end;
$$;

-- Public-by-code preview so the join page can show the league name to someone
-- who isn't a member yet (or isn't signed in), without a broad select on leagues.
create or replace function public.league_by_invite(p_invite_code text)
returns table (id uuid, name text, member_count bigint)
language sql
security definer set search_path = public
as $$
  select l.id, l.name, count(lm.user_id) as member_count
  from public.leagues l
  left join public.league_members lm on lm.league_id = l.id
  where l.invite_code = p_invite_code
  group by l.id, l.name;
$$;

-- Members-only leaderboard, scoped to the league's competition when set.
-- Members with no settled predictions still appear (left join).
create or replace function public.league_leaderboard(p_league uuid)
returns table (
  user_id uuid,
  display_name text,
  total_points int,
  exact_scores int,
  correct_outcomes int,
  total_predictions int
)
language plpgsql
security definer set search_path = public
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

-- Hand a league to another member, then the old owner becomes a regular member.
-- Only the current owner can transfer, and only to an existing member.
create or replace function public.transfer_league_ownership(p_league uuid, p_new_owner uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if not exists (select 1 from public.leagues where id = p_league and owner_id = v_uid) then
    raise exception 'Only the league owner can transfer ownership';
  end if;
  if not exists (select 1 from public.league_members where league_id = p_league and user_id = p_new_owner) then
    raise exception 'New owner must be a member of the league';
  end if;
  update public.leagues set owner_id = p_new_owner where id = p_league;
end;
$$;

alter table public.leagues enable row level security;
alter table public.league_members enable row level security;

create policy "Members can read their leagues" on public.leagues
  for select using (public.is_league_member(id));
create policy "Owners can delete their leagues" on public.leagues
  for delete using (owner_id = (select auth.uid()));
-- Creation is intentionally only via create_league() (definer) so the owner is
-- always enrolled as a member; there is no direct insert policy.

create policy "Members can read co-members" on public.league_members
  for select using (public.is_league_member(league_id));
create policy "Members can leave a league" on public.league_members
  for delete using (user_id = (select auth.uid()));
-- Joining is only via join_league()/create_league() (definer); no insert policy.

revoke all on public.leagues from anon, authenticated;
revoke all on public.league_members from anon, authenticated;
grant select, delete on public.leagues to authenticated;
grant select, delete on public.league_members to authenticated;

-- Postgres grants EXECUTE to PUBLIC by default; league functions are for
-- signed-in users only, except the invite preview.
revoke execute on function public.is_league_member(uuid) from public, anon;
revoke execute on function public.create_league(text, uuid) from public, anon;
revoke execute on function public.join_league(text) from public, anon;
revoke execute on function public.league_leaderboard(uuid) from public, anon;
revoke execute on function public.transfer_league_ownership(uuid, uuid) from public, anon;
grant execute on function public.is_league_member(uuid) to authenticated;
grant execute on function public.create_league(text, uuid) to authenticated;
grant execute on function public.join_league(text) to authenticated;
grant execute on function public.league_by_invite(text) to anon, authenticated;
grant execute on function public.league_leaderboard(uuid) to authenticated;
grant execute on function public.transfer_league_ownership(uuid, uuid) to authenticated;

-- ============================================================================
-- Weekly Six (migration 0015): rounds, the six shared matches per round, and
-- one double-points Big Call per player per round. The fixture sync fills
-- rounds (src/lib/rounds.ts); pin a match by inserting a round_matches row
-- with source = 'admin'.
-- ============================================================================

create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  number int not null unique,
  starts_at timestamptz not null unique,
  ends_at timestamptz not null,
  -- Set when the Brain locks its picks for the round (migration 0016).
  brain_locked_at timestamptz,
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

-- ============================================================================
-- Beat the Brain (migration 0016): FanBrain's own picks for each Weekly Six
-- match, from the stats model in src/lib/brain.ts. Hidden until kickoff.
-- ============================================================================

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

-- ============================================================================
-- Weekly Six tables (migration 0017): round and season totals from Weekly Six
-- picks on final matches, with the Brain as an extra row.
-- ============================================================================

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

-- ============================================================================
-- Favourite clubs (migration 0018): one per league, set through set_club().
-- ============================================================================

create table if not exists public.user_clubs (
  user_id uuid not null references public.users(id) on delete cascade,
  league text not null check (league in ('PSL', 'PL')),
  team_id uuid not null references public.teams(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, league)
);

create index if not exists user_clubs_team_id_idx on public.user_clubs(team_id);

alter table public.user_clubs enable row level security;

create policy "Users can read own clubs" on public.user_clubs
  for select using ((select auth.uid()) = user_id);

revoke all on public.user_clubs from anon, authenticated;
grant select on public.user_clubs to authenticated;

-- Set (or clear, with p_team_id null) the caller's club for a league.
create or replace function public.set_club(p_league text, p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Not authenticated';
  end if;
  if p_league not in ('PSL', 'PL') then
    raise exception 'Unknown league';
  end if;

  if p_team_id is null then
    delete from public.user_clubs where user_id = v_user and league = p_league;
    return;
  end if;

  if not exists (
    select 1
    from public.matches m
    join public.competitions c on c.id = m.competition_id
    where c.is_active
      and c.code ~ ('^' || p_league || '[0-9]+$')
      and (m.home_team_id = p_team_id or m.away_team_id = p_team_id)
  ) then
    raise exception 'That club is not in this league.';
  end if;

  insert into public.user_clubs (user_id, league, team_id)
  values (v_user, p_league, p_team_id)
  on conflict (user_id, league)
  do update set team_id = excluded.team_id, updated_at = now();
end;
$$;

revoke execute on function public.set_club(text, uuid) from public, anon;
grant execute on function public.set_club(text, uuid) to authenticated;

-- ============================================================================
-- Record of Monday Weekly Six notifications: at most one per player per round.
--
-- The job inserts a row here before sending (src/lib/notifications/
-- send-round-recaps.ts), so two syncs running at the same moment can't both
-- notify the same player. round_id is the round that just finished.
--
-- Touched only by the service-role admin client: no policies or grants.
-- Migration 0020.

create table if not exists public.round_notifications (
  user_id uuid not null references public.users(id) on delete cascade,
  round_id uuid not null references public.rounds(id) on delete cascade,
  kind text not null check (kind in ('recap', 'comeback')),
  sent_at timestamptz not null default now(),
  primary key (user_id, round_id)
);

create index if not exists round_notifications_round_id_idx on public.round_notifications(round_id);

alter table public.round_notifications enable row level security;
revoke all on public.round_notifications from anon, authenticated;
