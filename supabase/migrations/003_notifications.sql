-- Notification backend: devices, push credentials, preferences and delivery records.
-- Run once in the Supabase SQL editor after schema.sql. Safe to re-run.
-- Every table is protected by row-level security. Only Edge Functions, using the
-- service role, can write delivery records.

-- 1. Devices -------------------------------------------------------------------
-- One row per app installation per account. Browsers hold a Web Push
-- subscription; Android holds an FCM token. Android schedules reminders locally,
-- so the server never sends it reminder pushes (see src/notifications/routing.ts).
create table if not exists devices (
  id                 uuid primary key,
  user_id            uuid not null references profiles(id) on delete cascade,
  platform           text not null check (platform in ('web', 'android')),
  reminders_enabled  boolean not null default true,
  web_push           jsonb,      -- { endpoint, keys: { p256dh, auth } }
  fcm_token          text,
  timezone           text,
  user_agent         text,
  created_at         timestamptz not null default now(),
  last_seen_at       timestamptz not null default now(),
  check (platform = 'web' or web_push is null),
  check (platform = 'android' or fcm_token is null)
);
-- A push credential belongs to one account at a time.
create unique index if not exists devices_fcm_token_key on devices (fcm_token) where fcm_token is not null;
create unique index if not exists devices_web_endpoint_key on devices ((web_push ->> 'endpoint')) where web_push is not null;
create index if not exists devices_user_idx on devices (user_id);

-- 2. Notification preferences (account-wide) -----------------------------------
create table if not exists notification_preferences (
  user_id              uuid primary key references profiles(id) on delete cascade,
  event_reminders      boolean not null default true,
  task_reminders       boolean not null default true,
  quiet_hours_enabled  boolean not null default false,
  quiet_start          time not null default '22:00',
  quiet_end            time not null default '07:00',
  updated_at           timestamptz not null default now()
);

-- 3. Delivery records ----------------------------------------------------------
-- The unique (device_id, notification_key) pair is what makes server sends
-- idempotent: a reminder is recorded before it is sent, and a second attempt
-- for the same device and key is skipped.
create table if not exists notification_deliveries (
  id                bigint generated always as identity primary key,
  user_id           uuid not null references profiles(id) on delete cascade,
  device_id         uuid not null references devices(id) on delete cascade,
  notification_key  text not null,
  channel           text not null check (channel in ('web-push', 'fcm')),
  status            text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'expired')),
  title             text,
  body              text,
  route             text,
  error             text,
  created_at        timestamptz not null default now(),
  sent_at           timestamptz,
  read_at           timestamptz,
  unique (device_id, notification_key)
);
create index if not exists notification_deliveries_user_idx on notification_deliveries (user_id, created_at desc);

-- 4. Row-level security ----------------------------------------------------------
alter table devices                  enable row level security;
alter table notification_preferences enable row level security;
alter table notification_deliveries  enable row level security;

drop policy if exists "Own devices" on devices;
create policy "Own devices" on devices
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Own notification preferences" on notification_preferences;
create policy "Own notification preferences" on notification_preferences
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Users can read their delivery history and mark items read, nothing else.
drop policy if exists "Read own deliveries" on notification_deliveries;
create policy "Read own deliveries" on notification_deliveries
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Mark own deliveries read" on notification_deliveries;
create policy "Mark own deliveries read" on notification_deliveries
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, update, delete on notification_deliveries from authenticated, anon;
grant update (read_at) on notification_deliveries to authenticated;

-- 5. Device registration ---------------------------------------------------------
-- Registers this installation for the signed-in user. If another account held
-- the same push credential (shared device, no sign-out), that claim is removed
-- first, so one person's notifications never reach someone else.
create or replace function register_device(
  p_id uuid,
  p_platform text,
  p_reminders_enabled boolean,
  p_web_push jsonb,
  p_fcm_token text,
  p_timezone text,
  p_user_agent text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;
  if p_fcm_token is not null then
    update devices set fcm_token = null where fcm_token = p_fcm_token and user_id <> uid;
  end if;
  if p_web_push is not null then
    update devices set web_push = null
      where web_push ->> 'endpoint' = p_web_push ->> 'endpoint' and user_id <> uid;
  end if;
  -- An id already owned by another account is never taken over.
  if exists (select 1 from devices where id = p_id and user_id <> uid) then
    raise exception 'Device id belongs to another account';
  end if;
  insert into devices (id, user_id, platform, reminders_enabled, web_push, fcm_token, timezone, user_agent, last_seen_at)
  values (p_id, uid, p_platform, p_reminders_enabled, p_web_push, p_fcm_token, p_timezone, p_user_agent, now())
  on conflict (id) do update set
    platform = excluded.platform,
    reminders_enabled = excluded.reminders_enabled,
    web_push = case when p_platform = 'web' then excluded.web_push else null end,
    fcm_token = case when p_platform = 'android' then coalesce(excluded.fcm_token, devices.fcm_token) else null end,
    timezone = excluded.timezone,
    user_agent = excluded.user_agent,
    last_seen_at = now();
end;
$$;
revoke all on function register_device(uuid, text, boolean, jsonb, text, text, text) from public, anon;
grant execute on function register_device(uuid, text, boolean, jsonb, text, text, text) to authenticated;
