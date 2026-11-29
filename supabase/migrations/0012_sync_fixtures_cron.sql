-- Run the fixture sync every 30 minutes from the database itself.
--
-- GitHub Actions treats scheduled workflows as best effort: the */30 schedule in
-- .github/workflows/sync-fixtures.yml actually fired every 6-10 hours, so results,
-- points and push notifications lagged by hours and most kickoff reminders (6-hour
-- window) never went out. pg_cron is reliable and on the free plan; pg_net makes
-- the HTTP call to the same idempotent endpoint.
--
-- Prerequisite (one-off, NOT in this file): store the endpoint secret in Vault
-- under the name 'cron_secret', with the same value as the CRON_SECRET env var
-- in Vercel:
--   select vault.create_secret('<CRON_SECRET value>', 'cron_secret',
--     'Bearer token for /api/admin/sync-fixtures');
-- To rotate it: select vault.update_secret(id, '<new value>') for that row.
--
-- Checking runs: cron.job_run_details only shows that the request was queued
-- (pg_net is async). The endpoint's response lands in net._http_response for
-- about 6 hours:
--   select created, status_code, left(content, 200) from net._http_response
--   order by created desc limit 10;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- cron.schedule with an existing job name updates that job, so re-running this
-- migration is safe.
select cron.schedule(
  'sync-fixtures',
  '*/30 * * * *',
  $$
  select net.http_post(
    url := 'https://fanbrainai.vercel.app/api/admin/sync-fixtures',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'
      )
    ),
    body := '{}'::jsonb,
    -- A full sync runs in a few seconds from fra1; the route's own limit is 60s.
    timeout_milliseconds := 60000
  );
  $$
);
