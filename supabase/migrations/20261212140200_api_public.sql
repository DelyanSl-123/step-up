-- API for visitors and customers. Every function here is reachable from the browser
-- through supabase.rpc(); each one checks who is calling.

-- ---------------------------------------------------------------------------
-- Shared read model: one session with names and live counts
-- ---------------------------------------------------------------------------
create function app.session_json(s app.class_sessions, p_uid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'capacity', s.capacity, 'status', s.status, 'note', s.note,
    'class_type_id', s.class_type_id, 'event_id', s.event_id,
    'title', coalesce(ct.name, ev.title), 'slug', coalesce(ct.slug, ev.slug),
    'category', case when ev.id is not null then 'events' else ct.category end,
    'level', ct.level, 'color', coalesce(ct.color, 'purple'),
    'room_id', r.id, 'room_name', r.name,
    'instructor_id', i.id, 'instructor_name', i.name,
    'confirmed', (select count(*) from app.bookings b where b.session_id = s.id and b.status = 'confirmed'),
    'waitlisted', (select count(*) from app.bookings b where b.session_id = s.id and b.status = 'waitlisted'),
    'my_status', mb.status, 'my_booking_id', mb.id)
  from app.rooms r
  left join app.class_types ct on ct.id = s.class_type_id
  left join app.events ev on ev.id = s.event_id
  left join app.instructors i on i.id = s.instructor_id
  left join lateral (
    select b.id, b.status from app.bookings b
    where b.session_id = s.id and b.user_id = p_uid and b.status in ('confirmed', 'waitlisted') limit 1
  ) mb on true
  where r.id = s.room_id
$$;

-- ---------------------------------------------------------------------------
-- Public catalogue (anyone)
-- ---------------------------------------------------------------------------
create function public.catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rooms', coalesce((select jsonb_agg(to_jsonb(r) - 'created_at' order by r.sort, r.name) from app.rooms r where r.active), '[]'),
    'instructors', coalesce((select jsonb_agg(to_jsonb(i) - 'created_at' order by i.sort, i.name) from app.instructors i where i.active), '[]'),
    'classTypes', coalesce((select jsonb_agg(to_jsonb(c) - 'created_at' order by c.category, c.name) from app.class_types c where c.active), '[]'),
    'plans', coalesce((select jsonb_agg(to_jsonb(p) - 'created_at' order by p.sort, p.price_cents) from app.plans p where p.active), '[]'),
    'gallery', coalesce((select jsonb_agg(to_jsonb(g) - 'created_at' order by g.sort, g.created_at desc)
      from (select * from app.gallery_items where published order by sort, created_at desc limit 300) g), '[]'),
    'events', coalesce((select jsonb_agg(e order by e.starts_at nulls last) from (
      select ev.id, ev.title, ev.slug, ev.description, ev.image_path, ev.price_cents,
        s.id as session_id, s.starts_at, s.ends_at, s.capacity, s.status as session_status,
        (select count(*) from app.bookings b where b.session_id = s.id and b.status = 'confirmed') as confirmed,
        (select count(*) from app.bookings b where b.session_id = s.id and b.status = 'waitlisted') as waitlisted,
        r.name as room_name, i.name as instructor_name
      from app.events ev
      join lateral (
        select * from app.class_sessions cs where cs.event_id = ev.id and cs.ends_at > now() and cs.status = 'scheduled'
        order by cs.starts_at limit 1
      ) s on true
      left join app.rooms r on r.id = s.room_id
      left join app.instructors i on i.id = s.instructor_id
      where ev.published
      limit 100) e), '[]'),
    'generated_at', now())
$$;

-- Sessions starting in [from, to) (at most 70 days). my_status is filled for the caller.
create function public.schedule(p_from timestamptz, p_to timestamptz, p_kind text default 'all') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '70 days' then
    perform app.fail('validation', 'Невалиден период.');
  end if;
  return coalesce((
    select jsonb_agg(app.session_json(s, uid) order by s.starts_at, s.id)
    from app.class_sessions s
    left join app.events ev on ev.id = s.event_id
    where s.starts_at >= p_from and s.starts_at < p_to and s.status = 'scheduled'
      and (ev.id is null or ev.published)
      and (coalesce(p_kind, 'all') = 'all'
        or (p_kind = 'class' and s.class_type_id is not null)
        or (p_kind = 'event' and s.event_id is not null))
  ), '[]');
end $$;

-- Contact form. No server to check a CAPTCHA, so: a hidden honeypot field, limits per IP
-- and per e-mail, and a global daily cap.
create function public.contact_send(p_name text, p_email text, p_phone text, p_topic text, p_message text, p_website text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  ip text := coalesce(app.req_ip(), 'unknown');
  em text := lower(trim(coalesce(p_email, '')));
  m_id uuid;
begin
  if coalesce(p_website, '') <> '' then
    perform app.audit('contact.blocked', null, null, '{}'::jsonb, 'blocked', 'honeypot', 'bot');
    return; -- look successful to the bot
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 100 then
    perform app.fail('validation', 'Име: между 2 и 100 знака.');
  end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(em) > 254 then
    perform app.fail('validation', 'Въведете валиден имейл.');
  end if;
  if char_length(trim(coalesce(p_message, ''))) not between 10 and 4000 then
    perform app.fail('validation', 'Съобщение: между 10 и 4000 знака.');
  end if;
  if p_phone is not null and char_length(p_phone) > 30 then
    perform app.fail('validation', 'Телефонът е твърде дълъг.');
  end if;
  if app.rate_limited('contact:ip:' || ip, 5, interval '1 hour')
     or app.rate_limited('contact:email:' || em, 5, interval '1 day')
     or app.rate_limited('contact:all', 200, interval '1 day') then
    perform app.fail('rate_limited', 'Изпратихте твърде много съобщения. Опитайте отново по-късно или ни се обадете.');
  end if;
  insert into app.contact_messages(name, email, phone, topic, message)
  values (trim(p_name), em, nullif(trim(coalesce(p_phone, '')), ''),
    case when p_topic in ('obshto', 'klasove', 'personalni', 'naem', 'sabitie') then p_topic else 'obshto' end, trim(p_message))
  returning id into m_id;
  perform app.audit('contact.sent', 'contact_message', m_id::text, jsonb_build_object('topic', p_topic));
  perform app.enqueue_email(app.setting('studio_email'), 'contact_message',
    jsonb_build_object('name', trim(p_name), 'email', em, 'phone', p_phone, 'topic', p_topic, 'message', trim(p_message)));
end $$;

-- Keeps the free project awake (called daily by a GitHub Action).
create function public.keepalive() returns timestamptz
language sql stable set search_path = '' as $$ select now() $$;

-- ---------------------------------------------------------------------------
-- Profile
-- ---------------------------------------------------------------------------
create function public.me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', u.id, 'email', u.email, 'full_name', u.full_name, 'phone', u.phone, 'role', u.role,
    'created_at', u.created_at,
    'recovery_codes_left', (select count(*) from app.recovery_codes rc where rc.user_id = u.id and rc.used_at is null))
  from app.users u where u.id = auth.uid()
$$;

create function public.update_profile(p_full_name text, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := app.require_user();
  before jsonb;
  after jsonb;
  ph text := nullif(trim(coalesce(p_phone, '')), '');
begin
  if char_length(trim(coalesce(p_full_name, ''))) not between 2 and 100 then
    perform app.fail('validation', 'Име: между 2 и 100 знака.');
  end if;
  if ph is not null and ph !~ '^\+?[0-9 ]{6,20}$' then
    perform app.fail('validation', 'Телефон: само цифри, интервали и + (6–20 знака).');
  end if;
  select jsonb_build_object('full_name', full_name, 'phone', phone) into before from app.users where id = uid for update;
  update app.users set full_name = trim(p_full_name), phone = ph, updated_at = now() where id = uid;
  after := jsonb_build_object('full_name', trim(p_full_name), 'phone', ph);
  if before is distinct from after then
    perform app.audit('profile.update', 'user', uid::text, app.diff(before, after));
  end if;
end $$;

-- Checks the caller's own password (bcrypt hash kept by Supabase Auth). Used before
-- sensitive steps. Limited to 5 tries per 15 minutes.
create function app.check_own_password(p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); h text;
begin
  if uid is null then return false; end if;
  if app.rate_limited('pw:' || uid, 5, interval '15 minutes') then
    perform app.fail('rate_limited', 'Твърде много опити. Опитайте отново след 15 минути.');
  end if;
  select encrypted_password into h from auth.users where id = uid;
  return h is not null and h <> '' and extensions.crypt(coalesce(p_password, ''), h) = h;
end $$;

create function public.verify_password(p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare ok boolean;
begin
  perform app.require_user();
  ok := app.check_own_password(p_password);
  if not ok then
    perform app.audit('auth.reauth', 'user', auth.uid()::text, '{}'::jsonb, 'failure', 'wrong_password');
  end if;
  return ok;
end $$;

-- Active devices (Supabase Auth sessions) of the caller.
create function public.my_devices() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'created_at', s.created_at, 'last_seen_at', coalesce(s.refreshed_at, s.updated_at, s.created_at),
      'user_agent', left(s.user_agent, 200), 'ip', host(s.ip), 'aal', s.aal::text,
      'current', s.id::text = (auth.jwt() ->> 'session_id'))
    order by coalesce(s.refreshed_at, s.updated_at, s.created_at) desc), '[]')
  from auth.sessions s where s.user_id = auth.uid()
$$;

create function public.end_device(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := app.require_user(); n int;
begin
  if p_id::text = (auth.jwt() ->> 'session_id') then
    perform app.fail('validation', 'За това устройство използвайте „Изход“.');
  end if;
  delete from auth.sessions where id = p_id and user_id = uid;
  get diagnostics n = row_count;
  if n > 0 then
    perform app.audit('auth.device.ended', 'user', uid::text, jsonb_build_object('session', left(p_id::text, 12)));
  end if;
  return n > 0;
end $$;

-- The last security events of the signed-in person (logins, 2FA, password, devices).
create function public.my_security_events() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(e order by e.id desc), '[]')
  from (
    select a.id, a.at, a.action, a.result, a.ip, left(a.user_agent, 200) as user_agent
    from app.audit_log a
    where (a.actor_id = auth.uid() or (a.target_type = 'user' and a.target_id = auth.uid()::text))
      and (a.action like 'auth.%' or a.action like 'profile.%')
    order by a.id desc
    limit 15
  ) e
$$;

-- ---------------------------------------------------------------------------
-- Recovery codes for 2FA
-- ---------------------------------------------------------------------------
create function public.recovery_codes_create() returns text[]
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := app.require_user();
  codes text[] := '{}'::text[];
  c text;
begin
  if app.jwt_aal() <> 'aal2' then
    perform app.fail('aal2_required', 'Първо въведете код от приложението за удостоверяване.');
  end if;
  delete from app.recovery_codes where user_id = uid;
  for i in 1..10 loop
    c := upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 5) || '-' || substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 5));
    codes := codes || c;
    insert into app.recovery_codes(user_id, code_hash) values (uid, encode(extensions.digest(c, 'sha256'), 'hex'));
  end loop;
  perform app.audit('auth.recovery_codes.created', 'user', uid::text, jsonb_build_object('count', 10));
  return codes;
end $$;

-- Lost phone: after the password (aal1 session), one recovery code removes the
-- authenticator, so the person can sign in and set up a new phone.
create function public.recovery_code_use(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := app.require_user();
  norm text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  rid bigint;
begin
  if app.rate_limited('recovery:' || uid, 5, interval '15 minutes') then
    perform app.fail('rate_limited', 'Твърде много опити. Опитайте отново след 15 минути.');
  end if;
  if char_length(norm) = 10 then
    norm := substr(norm, 1, 5) || '-' || substr(norm, 6, 5);
  end if;
  select id into rid from app.recovery_codes
  where user_id = uid and used_at is null and code_hash = encode(extensions.digest(norm, 'sha256'), 'hex')
  for update;
  if rid is null then
    perform app.audit('auth.recovery_code.used', 'user', uid::text, '{}'::jsonb, 'failure', 'wrong_code');
    return false;
  end if;
  update app.recovery_codes set used_at = now() where id = rid;
  perform app.audit('auth.recovery_code.used', 'user', uid::text, '{}'::jsonb, 'success');
  delete from auth.mfa_factors where user_id = uid;
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------

-- Earliest-expiring active card that covers the session's day and still has visits; uses one visit.
create function app.pick_membership(p_user uuid, p_starts timestamptz) returns uuid
language plpgsql set search_path = '' as $$
declare
  d date := (p_starts at time zone 'Europe/Sofia')::date;
  mid uuid;
begin
  select m.id into mid from app.memberships m
  where m.user_id = p_user and m.status = 'active' and m.starts_on <= d and m.ends_on >= d
    and (m.visits_total is null or m.visits_used < m.visits_total)
  order by m.ends_on, m.created_at limit 1
  for update;
  if mid is not null then
    update app.memberships set visits_used = visits_used + 1 where id = mid;
  end if;
  return mid;
end $$;

create function app.session_email(s app.class_sessions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('className', coalesce(ct.name, ev.title), 'date', app.fmt_date(s.starts_at),
    'time', app.fmt_time(s.starts_at), 'room', r.name)
  from app.rooms r left join app.class_types ct on ct.id = s.class_type_id left join app.events ev on ev.id = s.event_id
  where r.id = s.room_id
$$;

/** Book a place for p_user, or put them on the waiting list when full. */
create function app.book_for(p_user uuid, p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s app.class_sessions;
  taken int;
  existing text;
  clash text;
  mid uuid;
  bid uuid;
  pos int;
  em text;
begin
  if app.rate_limited('booking:user:' || p_user, 30, interval '10 minutes') then
    perform app.fail('rate_limited', 'Твърде много опити. Опитайте отново след малко.');
  end if;
  select * into s from app.class_sessions where id = p_session for update;
  if not found then
    perform app.fail('not_found', 'Часът не е намерен.');
  end if;
  if s.status <> 'scheduled' then
    perform app.fail('cancelled', 'Този час е отменен.');
  end if;
  if s.starts_at <= now() then
    perform app.fail('started', 'Този час вече е започнал или е минал.');
  end if;
  select status into existing from app.bookings where session_id = p_session and user_id = p_user and status in ('confirmed', 'waitlisted');
  if existing is not null then
    perform app.fail('already_booked', case when existing = 'confirmed' then 'Вече сте записани за този час.' else 'Вече сте в списъка на чакащи за този час.' end);
  end if;
  select email into em from app.users where id = p_user;
  select count(*) into taken from app.bookings where session_id = p_session and status = 'confirmed';

  if taken < s.capacity then
    select coalesce(ct.name, ev.title) into clash from app.bookings b
    join app.class_sessions cs on cs.id = b.session_id
    left join app.class_types ct on ct.id = cs.class_type_id
    left join app.events ev on ev.id = cs.event_id
    where b.user_id = p_user and b.status = 'confirmed' and b.during && s.during limit 1;
    if clash is not null then
      perform app.fail('overlap', format('По това време вече сте записани за „%s“.', clash));
    end if;
    mid := app.pick_membership(p_user, s.starts_at);
    insert into app.bookings(session_id, user_id, status, membership_id, during, confirmed_at)
    values (p_session, p_user, 'confirmed', mid, s.during, now()) returning id into bid;
    perform app.audit('booking.create', 'booking', bid::text,
      jsonb_build_object('session_id', p_session, 'user_id', p_user, 'status', 'confirmed', 'membership_id', mid));
    perform app.enqueue_email(em, 'booking_confirmed', app.session_email(s) || jsonb_build_object('paidWith',
      (select p.name from app.memberships m join app.plans p on p.id = m.plan_id where m.id = mid)));
    return jsonb_build_object('status', 'confirmed', 'booking_id', bid);
  end if;

  insert into app.bookings(session_id, user_id, status, during) values (p_session, p_user, 'waitlisted', s.during) returning id into bid;
  select count(*) into pos from app.bookings where session_id = p_session and status = 'waitlisted';
  perform app.audit('booking.waitlist', 'booking', bid::text,
    jsonb_build_object('session_id', p_session, 'user_id', p_user, 'status', 'waitlisted', 'position', pos));
  perform app.enqueue_email(em, 'booking_waitlisted', app.session_email(s) || jsonb_build_object('position', pos));
  return jsonb_build_object('status', 'waitlisted', 'booking_id', bid, 'position', pos);
exception
  when exclusion_violation then
    perform app.fail('overlap', 'По това време вече сте записани за друг час.');
    return null;
  when unique_violation then
    perform app.fail('already_booked', 'Вече сте записани за този час.');
    return null;
end $$;

create function public.book(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  r := app.book_for(app.require_user(), p_session);
  return r;
exception when raise_exception then
  if sqlerrm in ('session_full') then
    perform app.fail('full', 'Местата току-що свършиха. Опитайте отново, за да влезете в списъка на чакащи.');
  elsif sqlerrm = 'session_cancelled' then
    perform app.fail('cancelled', 'Този час е отменен.');
  end if;
  raise;
end $$;

/**
 * Fill free places from the waiting list, oldest first. Someone who meanwhile booked
 * another class at the same time is skipped (keeps their place).
 */
create function app.promote_waitlist(p_session uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  s app.class_sessions;
  taken int;
  nxt record;
  skipped uuid[] := '{}'::uuid[];
  promoted int := 0;
  mid uuid;
begin
  select * into s from app.class_sessions where id = p_session for update;
  if not found or s.status <> 'scheduled' or s.starts_at <= now() then
    return 0;
  end if;
  loop
    select count(*) into taken from app.bookings where session_id = p_session and status = 'confirmed';
    exit when taken >= s.capacity;
    select b.id, b.user_id, u.email into nxt from app.bookings b join app.users u on u.id = b.user_id
    where b.session_id = p_session and b.status = 'waitlisted' and not (b.id = any(skipped))
    order by b.created_at, b.id limit 1 for update of b;
    exit when nxt.id is null;
    begin
      mid := app.pick_membership(nxt.user_id, s.starts_at);
      update app.bookings set status = 'confirmed', confirmed_at = now(), membership_id = mid where id = nxt.id;
      perform app.audit('booking.promoted', 'booking', nxt.id::text,
        jsonb_build_object('session_id', p_session, 'status', jsonb_build_object('from', 'waitlisted', 'to', 'confirmed')),
        'success', null, 'system', null);
      perform app.enqueue_email(nxt.email, 'booking_promoted', app.session_email(s));
      promoted := promoted + 1;
    exception when exclusion_violation then
      skipped := skipped || nxt.id;
    end;
    nxt := null;
  end loop;
  return promoted;
end $$;

-- Customer cancels own booking, or an admin cancels anyone's.
create function public.cancel_booking(p_booking uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := app.require_user();
  adm boolean := public.is_admin();
  sid uuid;
  s app.class_sessions;
  b record;
  late boolean;
  refunded boolean;
begin
  select session_id into sid from app.bookings where id = p_booking;
  if sid is null then
    perform app.fail('not_found', 'Резервацията не е намерена.');
  end if;
  -- Lock order: session, then booking (same as booking and promotion).
  select * into s from app.class_sessions where id = sid for update;
  select bk.id, bk.user_id, bk.status, bk.membership_id, u.email into b
  from app.bookings bk join app.users u on u.id = bk.user_id where bk.id = p_booking for update of bk;
  if b.user_id <> uid and not adm then
    perform app.fail('not_found', 'Резервацията не е намерена.');
  end if;
  if b.status not in ('confirmed', 'waitlisted') then
    perform app.fail('not_active', 'Тази резервация вече не е активна.');
  end if;
  if s.starts_at <= now() and not adm then
    perform app.fail('started', 'Часът вече е започнал и не може да бъде отказан.');
  end if;
  late := b.status = 'confirmed' and s.starts_at - now() < interval '12 hours';
  refunded := b.membership_id is not null and b.status = 'confirmed' and (not late or adm);
  update app.bookings set status = 'cancelled', cancelled_at = now(),
    cancel_reason = case when adm and b.user_id <> uid then 'admin' when late then 'late' else 'customer' end
  where id = b.id;
  if refunded then
    update app.memberships set visits_used = greatest(visits_used - 1, 0) where id = b.membership_id;
  end if;
  perform app.audit('booking.cancel', 'booking', b.id::text, jsonb_build_object('session_id', s.id,
    'status', jsonb_build_object('from', b.status, 'to', 'cancelled'), 'late', late, 'refunded', refunded));
  perform app.enqueue_email(b.email, 'booking_cancelled', app.session_email(s) ||
    jsonb_build_object('refunded', refunded, 'late', late and not refunded));
  if b.status = 'confirmed' then
    perform app.promote_waitlist(s.id);
  end if;
  return jsonb_build_object('refunded', refunded, 'late', late);
end $$;

create function public.my_bookings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.starts_at desc), '[]') from (
    select b.id, b.status, s.id as session_id, s.starts_at, s.ends_at, coalesce(ct.name, ev.title) as title,
      r.name as room_name, i.name as instructor_name, s.status as session_status, p.name as membership_name,
      case when b.status = 'waitlisted' then (
        select count(*) from app.bookings w where w.session_id = b.session_id and w.status = 'waitlisted'
          and (w.created_at, w.id) <= (b.created_at, b.id)) end as position
    from app.bookings b
    join app.class_sessions s on s.id = b.session_id
    left join app.class_types ct on ct.id = s.class_type_id
    left join app.events ev on ev.id = s.event_id
    join app.rooms r on r.id = s.room_id
    left join app.instructors i on i.id = s.instructor_id
    left join app.memberships m on m.id = b.membership_id
    left join app.plans p on p.id = m.plan_id
    where b.user_id = auth.uid()
    order by s.starts_at desc limit 300) x
$$;

-- ---------------------------------------------------------------------------
-- Visit cards
-- ---------------------------------------------------------------------------
create function app.expire_memberships() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update app.memberships set status = 'expired' where status = 'active' and ends_on < app.sofia_today();
  get diagnostics n = row_count;
  return n;
end $$;

create function public.my_memberships() returns jsonb
language sql volatile security definer set search_path = '' as $$
  select app.expire_memberships();
  select coalesce(jsonb_agg(x order by x.ord, x.created_at desc), '[]') from (
    select m.id, m.plan_id, p.name as plan_name, p.kind, m.status, m.visits_total, m.visits_used, m.price_cents,
      m.starts_on, m.ends_on, m.created_at,
      case m.status when 'active' then 0 when 'requested' then 1 else 2 end as ord
    from app.memberships m join app.plans p on p.id = m.plan_id
    where m.user_id = auth.uid()) x
$$;

create function app.request_membership_for(p_user uuid, p_plan uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare pl app.plans; mid uuid;
begin
  select * into pl from app.plans where id = p_plan and active;
  if not found then
    perform app.fail('not_found', 'Картата не е намерена.');
  end if;
  if exists (select 1 from app.memberships where user_id = p_user and plan_id = p_plan and status = 'requested') then
    perform app.fail('already_requested', 'Вече имате заявка за тази карта. Платете на рецепцията, за да я активираме.');
  end if;
  insert into app.memberships(user_id, plan_id, status, visits_total, price_cents)
  values (p_user, p_plan, 'requested', pl.visits, pl.price_cents) returning id into mid;
  perform app.audit('membership.request', 'membership', mid::text,
    jsonb_build_object('user_id', p_user, 'plan_id', p_plan, 'price_cents', pl.price_cents));
  return mid;
end $$;

create function public.request_membership(p_plan uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := app.require_user(); mid uuid; pl app.plans;
begin
  if app.rate_limited('membership:user:' || uid, 10, interval '1 hour') then
    perform app.fail('rate_limited', 'Твърде много заявки. Опитайте отново по-късно.');
  end if;
  mid := app.request_membership_for(uid, p_plan);
  select * into pl from app.plans where id = p_plan;
  perform app.enqueue_email((select email from app.users where id = uid), 'membership_requested',
    jsonb_build_object('planName', pl.name, 'price', app.fmt_eur(pl.price_cents)));
  return mid;
end $$;

-- ---------------------------------------------------------------------------
-- Delete own account (password required). Future bookings are cancelled first so
-- the waiting lists move on.
-- ---------------------------------------------------------------------------
create function public.delete_account(p_password text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := app.require_user();
  b record;
begin
  if exists (select 1 from auth.mfa_factors where user_id = uid and status::text = 'verified') and app.jwt_aal() <> 'aal2' then
    perform app.fail('aal2_required', 'Първо въведете код от приложението за удостоверяване.');
  end if;
  if not app.check_own_password(p_password) then
    perform app.audit('account.delete', 'user', uid::text, '{}'::jsonb, 'failure', 'wrong_password');
    perform app.fail('wrong_password', 'Грешна парола.');
  end if;
  if exists (select 1 from app.users where id = uid and role = 'admin') then
    perform app.fail('admin', 'Администраторски профил не може да се изтрие оттук.');
  end if;
  for b in
    select bk.id, bk.session_id, bk.status from app.bookings bk join app.class_sessions s on s.id = bk.session_id
    where bk.user_id = uid and bk.status in ('confirmed', 'waitlisted') and s.starts_at > now()
  loop
    update app.bookings set status = 'cancelled', cancelled_at = now(), cancel_reason = 'account_deleted' where id = b.id;
    if b.status = 'confirmed' then
      perform app.promote_waitlist(b.session_id);
    end if;
  end loop;
  perform app.audit('account.delete', 'user', uid::text, '{}'::jsonb, 'success');
  delete from auth.users where id = uid;
end $$;
