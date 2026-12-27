-- Adds the South African Premiership (PSL), the first competition served by a
-- second provider: API-Football (api-sports.io), league id 288. football-data.org
-- has no South African competition on any plan (docs/data-providers/PROVIDER_EVALUATION.md).
--
-- The sync route picks the adapter from competitions.provider, so this row is
-- all the database needs. Season '2026' = the 2026/27 season, the same
-- start-year convention as PL2026 and CL2026.
--
-- Requires API_FOOTBALL_KEY in the server environment (Vercel) on a paid plan:
-- API-Football's free plan refuses the current season.
--
-- Additive only: one new competitions row. Existing competitions, matches and
-- predictions are untouched.

insert into public.competitions (code, name, season, provider, provider_code, is_active, type)
values ('PSL2026', 'South African Premiership', '2026', 'api-football', '288', true, 'club')
on conflict (code) do nothing;
