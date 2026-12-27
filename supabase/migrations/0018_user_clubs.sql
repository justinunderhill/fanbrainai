-- Favourite clubs: one per league (the PSL and the Premier League).
--
-- Keyed by league, not by competition row, so a player's club carries over to
-- the next season (team ids are stable per provider team). Written only
-- through set_club(), which checks the club actually plays in an active
-- competition of that league.
--
-- Additive only.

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
