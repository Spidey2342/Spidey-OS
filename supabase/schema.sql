-- Spidey OS database schema for Supabase (PostgreSQL).
-- Run once in the Supabase SQL editor. Safe to re-run: tables are only created if missing.
--
-- Times the user picks (event start/end, deadlines, scheduled slots) are plain
-- `timestamp`: wall-clock times read in the profile's timezone, exactly as the app
-- stores them. Moments the system records use `timestamptz`.

-- 1. Profiles: one per signed-in user ------------------------------------------
create table if not exists profiles (
  id                      uuid primary key references auth.users(id) on delete cascade,
  name                    text not null,
  email                   text not null,
  timezone                text not null default 'Africa/Accra',
  planning_start          time not null default '07:00',
  planning_end            time not null default '21:00',
  week_starts_on          smallint not null default 1 check (week_starts_on in (0, 1)),
  default_event_reminder  integer not null default 15,
  default_task_reminder   integer not null default 60,
  preferred_period        text not null default 'morning'
                          check (preferred_period in ('morning', 'afternoon', 'evening')),
  in_app_reminders        boolean not null default true,
  guide_state             jsonb,          -- onboarding and tour progress
  created_at              timestamptz not null default now(),
  check (planning_end > planning_start)
);

-- Databases created before guide_state existed:
alter table profiles add column if not exists guide_state jsonb;

-- 2. Categories: shared, read-only list ----------------------------------------
create table if not exists categories (
  id      text primary key,
  name    text not null,
  colour  text not null
);
insert into categories (id, name, colour) values
  ('study','Study','#596F8B'), ('teaching','Teaching','#927347'),
  ('work','Work','#3F7378'), ('business','Business','#82718F'),
  ('growth','Growth','#A16F5C'), ('health','Health','#4F806C'),
  ('community','Community','#6B7F4B'), ('rest','Rest','#8793A0')
on conflict (id) do nothing;

-- 3. Goals ----------------------------------------------------------------------
create table if not exists goals (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references profiles(id) on delete cascade,
  title        text not null,
  description  text not null default '',
  category_id  text not null references categories(id),
  start_date   date not null,
  target_date  date not null,
  status       text not null default 'active' check (status in ('active', 'completed', 'paused')),
  created_at   timestamptz not null default now(),
  check (target_date >= start_date)
);

-- 4. Tasks ----------------------------------------------------------------------
create table if not exists tasks (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references profiles(id) on delete cascade,
  goal_id             uuid references goals(id) on delete set null,
  title               text not null,
  description         text not null default '',
  category_id         text not null references categories(id),
  priority            text not null default 'medium' check (priority in ('high', 'medium', 'low')),
  status              text not null default 'not-started'
                      check (status in ('not-started','scheduled','in-progress','completed','postponed','cancelled')),
  estimated_minutes   integer not null check (estimated_minutes > 0),
  due_at              timestamp,
  scheduled_start_at  timestamp,
  scheduled_end_at    timestamp,
  completed_at        timestamptz,
  created_at          timestamptz not null default now(),
  check ((scheduled_start_at is null) = (scheduled_end_at is null)),
  check (scheduled_end_at is null or scheduled_end_at > scheduled_start_at)
);

-- 5. Events ---------------------------------------------------------------------
create table if not exists events (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references profiles(id) on delete cascade,
  title                 text not null,
  description           text not null default '',
  category_id           text not null references categories(id),
  start_at              timestamp not null,
  end_at                timestamp not null,
  event_type            text not null default 'flexible' check (event_type in ('hard', 'flexible')),
  status                text not null default 'confirmed' check (status in ('confirmed', 'draft')),
  recurrence_frequency  text not null default 'none'
                        check (recurrence_frequency in ('none','daily','weekly','monthly','custom')),
  recurrence_days       smallint[],
  series_id             uuid,
  reminder              integer not null default 15,
  created_at            timestamptz not null default now(),
  check (end_at > start_at),
  check (end_at - start_at <= interval '24 hours')
);

-- 6. Seen notifications ---------------------------------------------------------
create table if not exists seen_notifications (
  user_id          uuid not null references profiles(id) on delete cascade,
  notification_id  text not null,
  seen_at          timestamptz not null default now(),
  primary key (user_id, notification_id)
);

-- Indexes -----------------------------------------------------------------------
create index if not exists events_user_start_idx    on events (user_id, start_at);
create index if not exists events_series_idx        on events (series_id);
create index if not exists tasks_user_status_idx    on tasks (user_id, status);
create index if not exists tasks_user_due_idx       on tasks (user_id, due_at);
create index if not exists tasks_user_schedule_idx  on tasks (user_id, scheduled_start_at);
create index if not exists tasks_goal_idx           on tasks (goal_id);
create index if not exists goals_user_status_idx    on goals (user_id, status);

-- Row-level security: every user sees and changes only their own rows ----------
alter table profiles           enable row level security;
alter table categories         enable row level security;
alter table goals              enable row level security;
alter table tasks              enable row level security;
alter table events             enable row level security;
alter table seen_notifications enable row level security;

drop policy if exists "Categories are readable" on categories;
create policy "Categories are readable" on categories
  for select to authenticated using (true);

drop policy if exists "Own profile" on profiles;
create policy "Own profile" on profiles
  for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "Own goals" on goals;
create policy "Own goals" on goals
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Own tasks" on tasks;
create policy "Own tasks" on tasks
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Own events" on events;
create policy "Own events" on events
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Own seen notifications" on seen_notifications;
create policy "Own seen notifications" on seen_notifications
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
