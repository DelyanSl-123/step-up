-- Step Up with Plamy: initial schema.
-- All tables live in the private schema "app". It is not exposed through Supabase's
-- REST API (only "public" is), and RLS is enabled on every table with no policies,
-- so the anon/authenticated keys can read nothing even if the schema were exposed.
-- The web server connects with the database owner role and is the only client.

create extension if not exists btree_gist;

create schema if not exists app;
set search_path = app, public, extensions;

-- ---------------------------------------------------------------------------
-- Users, sessions and authentication
-- ---------------------------------------------------------------------------
create table app.users (
  id              uuid primary key default gen_random_uuid(),
  email           text not null unique check (email = lower(email) and char_length(email) between 3 and 254),
  password_hash   text not null,
  full_name       text not null check (char_length(full_name) between 2 and 100),
  phone           text check (phone is null or phone ~ '^\+?[0-9 ]{6,20}$'),
  role            text not null default 'customer' check (role in ('customer', 'admin')),
  totp_secret_enc text,
  totp_enabled_at timestamptz,
  totp_last_step  bigint,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);

create table app.sessions (
  id_hash      text primary key,              -- sha256 of the cookie value; raw id never stored
  user_id      uuid not null references app.users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ip           text,
  user_agent   text
);
create index sessions_user_idx on app.sessions(user_id);

create table app.pending_logins (
  token_hash text primary key,
  user_id    uuid not null references app.users(id) on delete cascade,
  next_path  text,
  attempts   int not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table app.recovery_codes (
  id        bigserial primary key,
  user_id   uuid not null references app.users(id) on delete cascade,
  code_hash text not null,
  used_at   timestamptz
);
create index recovery_codes_user_idx on app.recovery_codes(user_id);

create table app.password_resets (
  token_hash text primary key,
  user_id    uuid not null references app.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);
create index password_resets_user_idx on app.password_resets(user_id);

create table app.rate_limit_hits (
  id  bigserial primary key,
  key text not null,
  at  timestamptz not null default now()
);
create index rate_limit_hits_key_at_idx on app.rate_limit_hits(key, at);

-- ---------------------------------------------------------------------------
-- Audit log: append-only, hash-chained
-- ---------------------------------------------------------------------------
create table app.audit_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  request_id  text not null,
  actor_type  text not null check (actor_type in ('user', 'admin', 'system', 'guest', 'bot')),
  actor_id    uuid,
  session_ref text,
  ip          text,
  user_agent  text,
  action      text not null,
  target_type text,
  target_id   text,
  result      text not null check (result in ('success', 'failure', 'blocked')),
  reason      text,
  data        jsonb not null default '{}'::jsonb,
  hash        text not null
);
create index audit_log_at_idx on app.audit_log(at);
create index audit_log_actor_idx on app.audit_log(actor_id);
create index audit_log_action_idx on app.audit_log(action);
create index audit_log_target_idx on app.audit_log(target_type, target_id);

-- Rows can never be changed; they can only be deleted by the retention job, which
-- sets app.audit_purge = 'on' inside its own transaction.
create function app.audit_log_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'audit_log is append-only';
  end if;
  if tg_op = 'DELETE' and coalesce(current_setting('app.audit_purge', true), '') <> 'on' then
    raise exception 'audit_log rows can only be removed by the retention job';
  end if;
  return old;
end $$;
create trigger audit_log_guard before update or delete on app.audit_log
  for each row execute function app.audit_log_guard();

-- ---------------------------------------------------------------------------
-- Studio catalogue
-- ---------------------------------------------------------------------------
create table app.rooms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  description text not null default '',
  area_m2     int check (area_m2 is null or area_m2 between 5 and 2000),
  capacity    int not null check (capacity between 1 and 500),
  equipment   text[] not null default '{}',
  hourly_price_cents int check (hourly_price_cents is null or hourly_price_cents >= 0),
  active      boolean not null default true,
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);

create table app.instructors (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 2 and 80),
  bio        text not null default '',
  styles     text[] not null default '{}',
  photo_path text,
  active     boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);

create table app.class_types (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 2 and 80),
  slug         text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  category     text not null check (category in ('dance', 'fitness', 'kids', 'wellness')),
  level        text not null default 'all' check (level in ('all', 'beginner', 'intermediate', 'advanced')),
  description  text not null default '',
  duration_min int not null default 60 check (duration_min between 15 and 480),
  color        text not null default 'lavender' check (color in ('lavender', 'green', 'purple', 'mint')),
  image_path   text,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table app.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 2 and 120),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,80}$'),
  description text not null default '',
  image_path  text,
  price_cents int check (price_cents is null or price_cents >= 0),
  published   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- One scheduled occurrence: a class or an event, in a room, at a time.
create table app.class_sessions (
  id            uuid primary key default gen_random_uuid(),
  class_type_id uuid references app.class_types(id) on delete restrict,
  event_id      uuid references app.events(id) on delete cascade,
  room_id       uuid not null references app.rooms(id) on delete restrict,
  instructor_id uuid references app.instructors(id) on delete set null,
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  capacity      int not null check (capacity between 1 and 500),
  status        text not null default 'scheduled' check (status in ('scheduled', 'cancelled')),
  note          text,
  created_at    timestamptz not null default now(),
  during        tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '12 hours'),
  check ((class_type_id is null) <> (event_id is null)),
  -- A room can't host two things at once; an instructor can't teach two at once.
  constraint class_sessions_room_overlap exclude using gist (room_id with =, during with &&)
    where (status = 'scheduled'),
  constraint class_sessions_instructor_overlap exclude using gist (instructor_id with =, during with &&)
    where (status = 'scheduled' and instructor_id is not null)
);
create index class_sessions_starts_idx on app.class_sessions(starts_at);

-- ---------------------------------------------------------------------------
-- Pricing and memberships (paid at the studio; no online payment)
-- ---------------------------------------------------------------------------
create table app.plans (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 2 and 80),
  kind          text not null check (kind in ('single', 'pack', 'unlimited')),
  visits        int check (visits is null or visits between 1 and 500),
  validity_days int not null check (validity_days between 1 and 730),
  price_cents   int not null check (price_cents >= 0),
  description   text not null default '',
  highlight     boolean not null default false,
  active        boolean not null default true,
  sort          int not null default 0,
  created_at    timestamptz not null default now(),
  check ((kind = 'unlimited') = (visits is null))
);

create table app.memberships (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references app.users(id) on delete cascade,
  plan_id      uuid not null references app.plans(id) on delete restrict,
  status       text not null default 'requested' check (status in ('requested', 'active', 'expired', 'cancelled')),
  visits_total int check (visits_total is null or visits_total > 0),
  visits_used  int not null default 0 check (visits_used >= 0),
  price_cents  int not null check (price_cents >= 0),
  starts_on    date,
  ends_on      date,
  created_at   timestamptz not null default now(),
  activated_at timestamptz,
  check (visits_total is null or visits_used <= visits_total),
  check (status <> 'active' or (starts_on is not null and ends_on is not null and ends_on >= starts_on))
);
create index memberships_user_idx on app.memberships(user_id);

-- ---------------------------------------------------------------------------
-- Bookings and waiting lists
-- ---------------------------------------------------------------------------
create table app.bookings (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references app.class_sessions(id) on delete cascade,
  user_id       uuid not null references app.users(id) on delete cascade,
  status        text not null check (status in ('confirmed', 'waitlisted', 'cancelled', 'attended', 'no_show')),
  membership_id uuid references app.memberships(id) on delete set null,
  during        tstzrange not null,
  created_at    timestamptz not null default now(),
  confirmed_at  timestamptz,
  cancelled_at  timestamptz,
  cancel_reason text,
  reminder_sent_at timestamptz,
  -- A customer can't be confirmed in two classes that overlap in time.
  constraint bookings_customer_overlap exclude using gist (user_id with =, during with &&)
    where (status = 'confirmed')
);
-- One live booking (confirmed or waiting) per person per session.
create unique index bookings_one_live_per_user on app.bookings(session_id, user_id)
  where status in ('confirmed', 'waitlisted');
create index bookings_session_idx on app.bookings(session_id, status, created_at);
create index bookings_user_idx on app.bookings(user_id, status);

-- Copy the session's time range into the booking (for the overlap constraint) and
-- enforce capacity under a row lock, so two parallel requests can't overbook.
create function app.bookings_guard() returns trigger language plpgsql as $$
declare
  s app.class_sessions%rowtype;
  taken int;
begin
  select * into s from app.class_sessions where id = new.session_id for update;
  if not found then
    raise exception 'session not found';
  end if;
  new.during := s.during;
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status <> 'confirmed') then
    if s.status <> 'scheduled' then
      raise exception 'session_cancelled' using errcode = 'P0001';
    end if;
    select count(*) into taken from app.bookings
      where session_id = new.session_id and status = 'confirmed' and id <> new.id;
    if taken >= s.capacity then
      raise exception 'session_full' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger bookings_guard before insert or update of status, session_id on app.bookings
  for each row execute function app.bookings_guard();

-- ---------------------------------------------------------------------------
-- Gallery, contact messages, email outbox
-- ---------------------------------------------------------------------------
create table app.gallery_items (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null default 'image' check (kind in ('image', 'video')),
  storage_path text not null,
  alt          text not null check (char_length(alt) between 3 and 200),
  category     text not null default 'studio' check (category in ('dance', 'fitness', 'kids', 'events', 'studio')),
  width        int,
  height       int,
  published    boolean not null default true,
  sort         int not null default 0,
  created_at   timestamptz not null default now()
);

create table app.contact_messages (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 2 and 100),
  email      text not null check (char_length(email) between 3 and 254),
  phone      text,
  topic      text not null default 'general',
  message    text not null check (char_length(message) between 10 and 4000),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);

create table app.email_outbox (
  id         bigserial primary key,
  to_email   text not null,
  template   text not null,
  payload    jsonb not null default '{}'::jsonb,
  status     text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts   int not null default 0,
  last_error text,
  send_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index email_outbox_pending_idx on app.email_outbox(status, send_after);

-- ---------------------------------------------------------------------------
-- Lock everything down for Supabase's API roles.
-- ---------------------------------------------------------------------------
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t.tablename);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema app from anon, authenticated';
    execute 'revoke all on all tables in schema app from anon, authenticated';
  end if;
end $$;
