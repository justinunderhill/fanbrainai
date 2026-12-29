-- Record of Monday Weekly Six notifications: at most one per player per round.
--
-- The job inserts a row here before sending (src/lib/notifications/
-- send-round-recaps.ts), so two syncs running at the same moment can't both
-- notify the same player. round_id is the round that just finished.
--
-- Touched only by the service-role admin client: no policies or grants.
-- Additive only.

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
