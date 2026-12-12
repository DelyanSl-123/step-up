-- Helpers used by every API function: who is calling, request details, errors,
-- rate limits, the audit log, e-mail queue, and the triggers that follow Supabase Auth.

-- ---------------------------------------------------------------------------
-- Request context
-- ---------------------------------------------------------------------------
create function app.req_header(p_name text) returns text
language sql stable set search_path = '' as $$
  select nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> p_name, '')
$$;

create function app.req_ip() returns text
language sql stable set search_path = '' as $$
  select nullif(trim(split_part(coalesce(app.req_header('cf-connecting-ip'), app.req_header('x-forwarded-for'), ''), ',', 1)), '')
$$;

create function app.req_ua() returns text
language sql stable set search_path = '' as $$
  select left(app.req_header('user-agent'), 300)
$$;

create function app.jwt_aal() returns text
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '')
$$;

-- True only for an admin whose session passed 2FA (aal2), like on the Maria Peeva site:
-- a stolen password alone can change nothing.
create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.users u
    where u.id = auth.uid() and u.role = 'admin'
  ) and app.jwt_aal() = 'aal2'
$$;

-- Raise an error the site shows as is. hint = machine code.
create function app.fail(p_code text, p_message text) returns void
language plpgsql stable set search_path = '' as $$
begin
  raise exception using errcode = 'P0001', message = p_message, hint = p_code;
end $$;

create function app.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from app.users where id = uid) then
    perform app.fail('auth_required', 'Моля, влезте в профила си.');
  end if;
  return uid;
end $$;

create function app.require_admin() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_admin() then
    perform app.fail('forbidden', 'Нямате достъп. Влезте като администратор с код за вход.');
  end if;
  return auth.uid();
end $$;

-- Sliding-window rate limit. Returns true when the limit is reached (and does not count it).
create function app.rate_limited(p_key text, p_max int, p_window interval) returns boolean
language plpgsql set search_path = '' as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext('rl:' || p_key));
  select count(*) into n from app.rate_limit_hits where key = p_key and at > now() - p_window;
  if n >= p_max then
    return true;
  end if;
  insert into app.rate_limit_hits(key) values (p_key);
  return false;
end $$;

create function app.setting(p_key text) returns text
language sql stable set search_path = '' as $$
  select value from app.settings where key = p_key
$$;

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------

-- Never store secrets: keys that look like passwords, tokens or codes are masked at every level.
create function app.redact(p jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare k text; v jsonb; out jsonb := '{}'::jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return coalesce(p, '{}'::jsonb);
  end if;
  for k, v in select * from jsonb_each(p) loop
    if k ~* '(pass|secret|token|otp|totp|code_hash|captcha|recovery|api_key)' then
      out := out || jsonb_build_object(k, '[redacted]');
    elsif jsonb_typeof(v) = 'object' then
      out := out || jsonb_build_object(k, app.redact(v));
    else
      out := out || jsonb_build_object(k, v);
    end if;
  end loop;
  return out;
end $$;

-- The hash covers the previous hash and every field; jsonb text is canonical (sorted keys).
create function app.audit_hash(prev text, r app.audit_log) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(
    prev || '|' || r.id || '|' || to_char(r.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' ||
    r.request_id || '|' || r.actor_type || '|' || coalesce(r.actor_id::text, '') || '|' ||
    coalesce(r.session_ref, '') || '|' || coalesce(r.ip, '') || '|' || coalesce(r.user_agent, '') || '|' ||
    r.action || '|' || coalesce(r.target_type, '') || '|' || coalesce(r.target_id, '') || '|' ||
    r.result || '|' || coalesce(r.reason, '') || '|' || r.data::text, 'sha256'), 'hex')
$$;

/**
 * Appends one record in the caller's transaction, so a change and its record
 * commit or fail together. An advisory lock serialises writers so the chain never forks.
 */
create function app.audit(
  p_action text,
  p_target_type text default null,
  p_target_id text default null,
  p_data jsonb default '{}'::jsonb,
  p_result text default 'success',
  p_reason text default null,
  p_actor_type text default null,
  p_actor_id uuid default null,
  p_ip text default null,
  p_user_agent text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r app.audit_log;
  prev text;
  uid uuid := coalesce(p_actor_id, auth.uid());
begin
  perform pg_advisory_xact_lock(727001);
  select hash into prev from app.audit_log order by id desc limit 1;
  r.id := nextval(pg_get_serial_sequence('app.audit_log', 'id'));
  r.at := clock_timestamp();
  r.request_id := coalesce(app.req_header('x-request-id'), app.req_header('cf-ray'), gen_random_uuid()::text);
  r.actor_type := coalesce(p_actor_type,
    case when uid is null then 'guest'
         when exists (select 1 from app.users where id = uid and role = 'admin') then 'admin'
         else 'user' end);
  r.actor_id := uid;
  r.session_ref := left(auth.jwt() ->> 'session_id', 12);
  r.ip := coalesce(p_ip, app.req_ip());
  r.user_agent := coalesce(p_user_agent, app.req_ua());
  r.action := p_action;
  r.target_type := p_target_type;
  r.target_id := p_target_id;
  r.result := p_result;
  r.reason := p_reason;
  r.data := app.redact(coalesce(p_data, '{}'::jsonb));
  r.hash := app.audit_hash(coalesce(prev, 'genesis'), r);
  insert into app.audit_log select r.*;
end $$;

-- Only the fields that changed: { field: { from, to } }.
create function app.diff(p_before jsonb, p_after jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('from', p_before -> k, 'to', p_after -> k)), '{}'::jsonb)
  from (select jsonb_object_keys(coalesce(p_before, '{}') || coalesce(p_after, '{}')) as k) keys
  where k not in ('id', 'created_at', 'updated_at', 'during')
    and (p_before -> k) is distinct from (p_after -> k)
$$;

-- ---------------------------------------------------------------------------
-- E-mail queue (sent by the cron job in the email migration)
-- ---------------------------------------------------------------------------
create function app.enqueue_email(p_to text, p_template text, p_payload jsonb default '{}'::jsonb, p_send_after timestamptz default now())
returns void language sql security definer set search_path = '' as $$
  insert into app.email_outbox(to_email, template, payload, send_after)
  select p_to, p_template, coalesce(p_payload, '{}'::jsonb), p_send_after
  where p_to is not null and p_to <> ''
$$;

-- ---------------------------------------------------------------------------
-- Formatting (Bulgarian, Europe/Sofia) for e-mails
-- ---------------------------------------------------------------------------
create function app.fmt_date(t timestamptz) returns text
language sql stable set search_path = '' as $$
  select (array['неделя','понеделник','вторник','сряда','четвъртък','петък','събота'])[extract(dow from t at time zone 'Europe/Sofia')::int + 1]
    || ', ' || extract(day from t at time zone 'Europe/Sofia')::int || ' '
    || (array['януари','февруари','март','април','май','юни','юли','август','септември','октомври','ноември','декември'])[extract(month from t at time zone 'Europe/Sofia')::int]
$$;

create function app.fmt_time(t timestamptz) returns text
language sql stable set search_path = '' as $$
  select to_char(t at time zone 'Europe/Sofia', 'HH24:MI')
$$;

create function app.fmt_day(d date) returns text
language sql immutable set search_path = '' as $$
  select to_char(d, 'DD.MM.YYYY')
$$;

create function app.fmt_eur(cents int) returns text
language sql immutable set search_path = '' as $$
  select case when cents % 100 = 0 then (cents / 100)::text else replace(to_char(cents / 100.0, 'FM999999990.00'), '.', ',') end || ' €'
$$;

create function app.sofia_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/Sofia')::date
$$;

-- ---------------------------------------------------------------------------
-- Follow Supabase Auth: profile row, e-mail changes, logins, 2FA changes
-- ---------------------------------------------------------------------------
create function app.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  name text := left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 100);
  phone text := nullif(trim(coalesce(new.raw_user_meta_data ->> 'phone', '')), '');
begin
  if char_length(name) < 2 then
    name := left(split_part(lower(new.email), '@', 1), 100);
  end if;
  if char_length(name) < 2 then
    name := 'Клиент';
  end if;
  if phone is not null and phone !~ '^\+?[0-9 ]{6,20}$' then
    phone := null;
  end if;
  insert into app.users(id, email, full_name, phone) values (new.id, lower(new.email), name, phone);
  perform app.audit('auth.register', 'user', new.id::text, '{}'::jsonb, 'success', null, 'user', new.id);
  return new;
end $$;
create trigger step_up_user_created after insert on auth.users
  for each row execute function app.on_auth_user_created();

create function app.on_auth_user_updated() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update app.users set email = lower(new.email), updated_at = now() where id = new.id;
    perform app.audit('auth.email.changed', 'user', new.id::text, '{}'::jsonb, 'success', null, null, new.id);
  end if;
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    perform app.audit('auth.email.confirmed', 'user', new.id::text, '{}'::jsonb, 'success', null, null, new.id);
  end if;
  if new.encrypted_password is distinct from old.encrypted_password then
    perform app.audit('auth.password.changed', 'user', new.id::text, '{}'::jsonb, 'success', null, null, new.id);
  end if;
  return new;
end $$;
create trigger step_up_user_updated after update on auth.users
  for each row execute function app.on_auth_user_updated();

create function app.on_auth_session() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform app.audit('auth.login', 'user', new.user_id::text, '{}'::jsonb, 'success', null, null, new.user_id,
      host(new.ip), left(new.user_agent, 300));
  elsif tg_op = 'UPDATE' and new.aal::text = 'aal2' and old.aal::text is distinct from 'aal2' then
    perform app.audit('auth.login.2fa_ok', 'user', new.user_id::text, '{}'::jsonb, 'success', null, null, new.user_id,
      host(new.ip), left(new.user_agent, 300));
  elsif tg_op = 'DELETE' then
    perform app.audit('auth.logout', 'user', old.user_id::text, '{}'::jsonb, 'success', null, null, old.user_id);
  end if;
  return null;
end $$;
create trigger step_up_session after insert or update of aal or delete on auth.sessions
  for each row execute function app.on_auth_session();

create function app.on_mfa_factor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status::text = 'verified' and old.status::text <> 'verified' then
    perform app.audit('auth.2fa.enabled', 'user', new.user_id::text, jsonb_build_object('type', new.factor_type::text), 'success', null, null, new.user_id);
  elsif tg_op = 'DELETE' and old.status::text = 'verified' then
    perform app.audit('auth.2fa.disabled', 'user', old.user_id::text, jsonb_build_object('type', old.factor_type::text), 'success', null, null, old.user_id);
    -- Recovery codes belong to the factor; without a factor they mean nothing.
    if not exists (select 1 from auth.mfa_factors where user_id = old.user_id and status::text = 'verified' and id <> old.id) then
      delete from app.recovery_codes where user_id = old.user_id;
    end if;
  end if;
  return null;
end $$;
create trigger step_up_mfa_factor after update or delete on auth.mfa_factors
  for each row execute function app.on_mfa_factor();

-- Make an existing account an admin (SQL Editor only; not callable from the site).
create function app.set_role(p_email text, p_role text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if p_role not in ('customer', 'admin') then
    raise exception 'role must be customer or admin';
  end if;
  update app.users set role = p_role, updated_at = now() where email = lower(trim(p_email)) returning id into uid;
  if uid is null then
    raise exception 'no account with e-mail %', p_email;
  end if;
  perform app.audit('admin.role.changed', 'user', uid::text, jsonb_build_object('role', p_role), 'success', null, 'system', null);
  return p_email || ' -> ' || p_role;
end $$;
