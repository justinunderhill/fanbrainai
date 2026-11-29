# November Review — FanBrain AI

Date: 2026-11-29

Scope: full read of `src/`, `supabase/`, config and CI, plus a read-only check of the
production Supabase project (row counts, indexes, `pg_stat_statements`, Supabase
performance and security advisors). `npm run typecheck` and `npm run lint` both pass.

Data size at time of review: 26 users, 962 predictions, 628 matches (PL 380, CL 144,
WC 104), 308 final matches, 99 teams.

## Summary

The app is small, but it does a lot of work per request. Most of the overhead comes from
how much data each request pulls from Supabase and how often, not from the client bundle.

## 1. Sync job re-scores every final match, one query per match

`src/app/api/admin/sync-fixtures/route.ts`

- Every 30-minute run loops over every final match ever played (308) and fetches that
  match's predictions with a separate query, 48 runs a day.
- Evidence: `SELECT predictions WHERE match_id = $1` is the top query in
  `pg_stat_statements` with 1,035,263 calls. `predictions.match_id` has no index.
- `sendResultNotifications` loads all final matches every run and passes all of their ids
  in one `.in()` URL, which grows every week.
- `api/admin/score-final-matches` duplicates the settle step, writes every prediction
  unconditionally, and is not called from anywhere.

Fix: settle with one paginated fetch and batched updates that only touch rows whose points
changed; add the index; query unnotified predictions through a join instead of an id list;
delete the dead route.

## 2. Pages download the whole matches table

- Home "Top of the log" fetches all 628 matches (about 473 kB JSON) to show two leaders.
  It also fetches all 320 scheduled matches (246 kB) to show six cards, and the countdown
  queries active matches a third time.
- `/predictions` and `/profile` fetch every match ever to pair up one user's picks.
- Match detail fetches all 320 scheduled matches to find one "next match".
- Evidence: the unfiltered `matches_with_teams` query has 3,859 calls at 13.8 ms average.
- PostgREST caps responses at 1,000 rows by default. When next season's fixtures land on
  top of this season's, these queries get cut off silently: `/predictions` sorts oldest
  first, so the newest picks would be the ones that vanish, and standings would be wrong.

Fix: filter in the query (user's predictions joined to their matches, `limit`, an RPC for
the next unpredicted match) and compute standings in SQL.

## 3. No caching, plus a 60-second auto-refresh

- Every page is fully dynamic and recomputes public data (fixtures, standings,
  competitions, leaderboard) per request.
- `MatchUpdates` calls `router.refresh()` every 60 seconds on six pages, but the data only
  changes when the sync runs every 30 minutes. One idle home tab is roughly 7–9 queries and
  ~700 kB from the database every minute.

Fix: cache public reads with tags, have the sync route revalidate those tags after it
writes, and refresh the client every few minutes instead of every minute.

## 4. Two Supabase Auth round trips per page view

- The proxy calls `getUser()` on every request, including API routes, OG image routes and
  `/serwist/sw.js`; each page then calls `getUser()` again before fetching data.

Fix: use `getClaims()` (verifies the JWT locally when asymmetric signing keys are enabled)
in pages and the proxy, and keep the proxy off routes that don't need a session.

## 5. Function region (unverified)

- Supabase is in eu-central-1 (Frankfurt), users are in South Africa, and `vercel.json`
  sets no region. If functions run in the default US East region, every query crosses the
  Atlantic, and most pages run two or three sequential waves of queries.

Fix: pin functions to `fra1`.

## Bugs found

1. **Debrief route overwrites points with the wrong formula**
   (`src/app/api/ai/debrief/route.ts`). It recalculates points without the penalty
   shootout winner and saves the result. `ResultsRecap` calls it automatically on the home
   page, so points can flip until the next sync flips them back. No rows affected yet; it
   would hit Champions League knockouts. Also breaks the rule that AI routes never award
   points.
2. **Leaderboard "Fans" count** uses the list after it is cut to 50, so it never shows more
   than 50.
3. **Profile generation**: `.limit(30)` has no ordering (arbitrary picks); AI scores are not
   clamped to 0–100 and the upsert error is ignored, so a 105 makes the save fail silently.
4. **Saving a pick takes four sequential browser round trips** (check existing row,
   insert/update, verdict API, write verdict). The browser writes `ai_verdict`/`ai_roast`
   directly, so any text can be stored there.
5. **Share pages run their lookups twice** (`generateMetadata` and the page) for
   `/r/[token]` and `/p/[token]`.
6. **Worth checking**: football-data's `fullTime` may include shootout goals for penalty
   matches, which would skew stored scores and exact-score points for those matches.

## Database quick wins

- Missing indexes: `predictions(match_id)`, `matches(status, kickoff_time)`,
  `matches(home_team_id)`, `matches(away_team_id)`.
- 12 RLS policies call `auth.uid()` per row instead of `(select auth.uid())`.
- Security advisors: SECURITY DEFINER functions executable by `anon`; `handle_new_user`
  callable over RPC; `prevent_late_prediction` has a mutable `search_path`;
  `matches_with_teams` is a SECURITY DEFINER view; leaked-password protection is off; the
  old `create_league(p_name)` overload is still in the database.

## Cleanup

- Every dependency is `"latest"`; any fresh install can pull a new major version.
- `supabase/schema.sql` is out of date (old leaderboard view, no competitions table).
  Migrations 0004/0005 still say "DRAFT: not yet applied" although they are applied.
- Duplicated code: VAPID setup and send loop in both notification files, `rankTone` in two
  pages, the competitions query on several pages.

## In good shape

Provider adapter, pure scoring logic, service worker setup and migration discipline. The
client bundle is lean enough that it is not worth optimising now.

## Suggested order

1. Sync loop and indexes.
2. Stop whole-table fetches (also removes the 1,000-row risk).
3. Debrief points bug, before Champions League knockouts.
4. Function region.
5. Caching with tag revalidation, then relax the 60-second refresh.
6. `getClaims()` and a narrower proxy matcher.
7. Cleanup: pin dependencies, refresh `schema.sql`, remove dead code, work through the
   advisors.

---

## Fixes applied (2026-11-29, branch `november-review-fixes`)

Database (production, via the Supabase MCP):

- `0010_performance_and_hardening` applied: indexes, RLS `(select auth.uid())`,
  function grants tightened, `matches_with_teams` set to `security_invoker`, old
  `create_league(text)` dropped, `competition_standings()` and
  `next_unpredicted_match()` added, four World Cup shootout scores corrected.
- `0011_server_written_ai_text` applied after the deploy of `7a882aa` went live
  (browser can no longer write `ai_verdict`/`ai_roast`).

Code:

| Finding | Fix |
| --- | --- |
| Sync N+1 settle loop | One paged join plus batched updates of changed rows only (`settlePredictions`) |
| Notifications id list | Unnotified backlog queried through a join; one subscriptions query; shared `web-push.ts` |
| Dead `score-final-matches` route | Deleted |
| Whole-table fetches | Embedded `predictions -> matches` selects, `next_unpredicted_match()` RPC, SQL standings, capped recap |
| 1,000-row cap | `fetchAllPages()` for anything that can grow past it |
| No caching | `src/lib/data/public.ts`: tagged `unstable_cache` reads; sync expires the tags |
| 60 s auto-refresh | 5 minutes |
| Auth round trips | `getClaims()` in pages and the proxy; proxy skips admin, OG, service worker routes |
| Region | `vercel.json` pins functions to `fra1` |
| Debrief rewrote points | Debrief reads `points_awarded`; only the sync writes points |
| Leaderboard "Fans" capped at 50 | Header stats use the full board |
| Profile generation | Newest 30 picks, strict JSON schema output, clamped scores, save errors surfaced |
| Prediction save round trips | No existence lookup; verdict/roast written server-side from the saved pick |
| Share pages double lookup | `cache()` plus one embedded query |
| Shootout goals in `fullTime` | Adapter stores the score after extra time; winner stays in `winner_team_id` |
| `"latest"` dependencies | Pinned to the installed versions (lockfile unchanged) |
| Stale `schema.sql` / seed | Full current-state schema; seed creates a `SEED` competition |
| Duplicated code | `rankTone`, VAPID setup/send loop, competitions query shared |

Found after the review: the GitHub Actions `*/30` schedule actually fired every
6–10 hours, so results, points and notifications lagged by hours and most kickoff
reminders never went out. Fixed with `0012_sync_fixtures_cron` (Supabase pg_cron +
pg_net, secret in Vault); the GitHub workflow is now manual-only, and Vercel's daily
cron stays as a fallback.

Leaked-password protection needs the Supabase Pro plan; password length and
character rules are set instead.
`leaderboard()` and `league_by_invite()` remain callable by `anon` on purpose.
