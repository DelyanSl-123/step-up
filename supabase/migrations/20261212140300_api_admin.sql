-- Admin API. Every function starts with app.require_admin(): role admin AND a session
-- that passed 2FA (aal2). Every change writes the audit log in the same transaction.

-- ---------------------------------------------------------------------------
-- Catalogue: rooms, instructors, class types, events, plans, gallery items
-- ---------------------------------------------------------------------------
create function app.entity_columns(p_entity text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_entity
    when 'rooms' then array['name', 'description', 'area_m2', 'capacity', 'equipment', 'hourly_price_cents', 'active', 'sort']
    when 'instructors' then array['name', 'bio', 'styles', 'photo_path', 'active', 'sort']
    when 'class_types' then array['name', 'slug', 'category', 'level', 'description', 'duration_min', 'color', 'image_path', 'active']
    when 'events' then array['title', 'slug', 'description', 'image_path', 'price_cents', 'published']
    when 'plans' then array['name', 'kind', 'visits', 'validity_days', 'price_cents', 'description', 'highlight', 'active', 'sort']
    when 'gallery_items' then array['kind', 'storage_path', 'alt', 'category', 'width', 'height', 'published', 'sort']
  end
$$;

create function app.entity_target(p_entity text) returns text
language sql immutable set search_path = '' as $$
  select case p_entity when 'rooms' then 'room' when 'instructors' then 'instructor' when 'class_types' then 'class_type'
    when 'events' then 'event' when 'plans' then 'plan' when 'gallery_items' then 'gallery_item' end
$$;

-- A stored file must be one the admin uploaded to the media bucket.
create function app.check_media_path(p_path text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_path is null then return; end if;
  if p_path !~ '^(gallery|instructors|events)/[0-9]{4}-[0-9]{2}/[a-f0-9]{24}\.(jpg|png|webp|avif|mp4)$'
     or not exists (select 1 from storage.objects where bucket_id = 'media' and name = p_path) then
    perform app.fail('validation', 'Файлът не е намерен. Качете го отново.');
  end if;
end $$;

create function public.admin_list(p_entity text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform app.require_admin();
  if app.entity_columns(p_entity) is null then
    perform app.fail('validation', 'Непознат раздел.');
  end if;
  if p_entity = 'events' then
    -- With the next scheduled date, so the list shows which events still need one.
    return coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('next_at', n.starts_at, 'next_session', n.id)
        order by n.starts_at nulls last, e.created_at desc)
      from app.events e
      left join lateral (select cs.id, cs.starts_at from app.class_sessions cs
        where cs.event_id = e.id and cs.status = 'scheduled' and cs.starts_at > now() order by cs.starts_at limit 1) n on true), '[]');
  end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t) order by %s), ''[]'') from app.%I t',
    case p_entity when 'class_types' then 't.category, t.name' when 'events' then 't.created_at desc'
      when 'gallery_items' then 't.sort, t.created_at desc' when 'plans' then 't.sort, t.price_cents' else 't.sort, t.name' end,
    p_entity) into r;
  return r;
end $$;

/**
 * Create (p_id null) or update a catalogue row from JSON. Only the whitelisted columns
 * are taken; types and limits are checked by the table's own constraints.
 */
create function public.admin_save(p_entity text, p_id uuid, p_data jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  cols text[] := app.entity_columns(p_entity);
  used text[];
  col_list text;
  before jsonb;
  after jsonb;
  new_id uuid;
  cname text;
begin
  perform app.require_admin();
  if cols is null then
    perform app.fail('validation', 'Непознат раздел.');
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    perform app.fail('validation', 'Няма данни.');
  end if;
  select array_agg(c) into used from unnest(cols) c where p_data ? c;
  if used is null then
    perform app.fail('validation', 'Няма данни.');
  end if;
  perform app.check_media_path(p_data ->> 'photo_path');
  perform app.check_media_path(p_data ->> 'image_path');
  perform app.check_media_path(p_data ->> 'storage_path');
  select string_agg(format('%I', c), ', ') into col_list from unnest(used) c;

  if p_id is null then
    execute format('insert into app.%I (%s) select %s from jsonb_populate_record(null::app.%I, $1) returning id',
      p_entity, col_list, col_list, p_entity) into new_id using p_data;
    execute format('select to_jsonb(t) from app.%I t where id = $1', p_entity) into after using new_id;
    perform app.audit(app.entity_target(p_entity) || '.create', app.entity_target(p_entity), new_id::text, after - 'id' - 'created_at');
    return new_id;
  end if;

  execute format('select to_jsonb(t) from app.%I t where id = $1 for update', p_entity) into before using p_id;
  if before is null then
    perform app.fail('not_found', 'Записът не е намерен.');
  end if;
  execute format('update app.%I t set (%s) = (select %s from jsonb_populate_record(null::app.%I, $1)) where id = $2',
    p_entity, col_list, col_list, p_entity) using p_data, p_id;
  execute format('select to_jsonb(t) from app.%I t where id = $1', p_entity) into after using p_id;
  if app.diff(before, after) <> '{}'::jsonb then
    perform app.audit(app.entity_target(p_entity) || '.update', app.entity_target(p_entity), p_id::text, app.diff(before, after));
  end if;
  return p_id;
exception
  when unique_violation then
    get stacked diagnostics cname = constraint_name;
    if cname like '%slug%' then
      perform app.fail('slug_taken', 'Този адрес (slug) вече се използва. Изберете друг.');
    end if;
    raise;
  when check_violation or not_null_violation then
    perform app.fail('validation', 'Някоя от стойностите е извън позволеното. Проверете полетата.');
    return null;
  when invalid_text_representation or numeric_value_out_of_range or datatype_mismatch then
    perform app.fail('validation', 'Някоя от стойностите е в грешен формат.');
    return null;
end $$;

-- Deletes a row; returns the stored file paths it had so the browser can remove them.
create function public.admin_delete(p_entity text, p_id uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb;
  n int;
  what text;
begin
  perform app.require_admin();
  if app.entity_columns(p_entity) is null then
    perform app.fail('validation', 'Непознат раздел.');
  end if;
  if p_entity = 'events' then
    select count(*) into n from app.bookings b join app.class_sessions s on s.id = b.session_id
    where s.event_id = p_id and b.status in ('confirmed', 'waitlisted') and s.starts_at > now();
    if n > 0 then
      perform app.fail('in_use', format('Събитието има %s активни записвания. Първо отменете датата му от графика.', n));
    end if;
  end if;
  execute format('delete from app.%I t where id = $1 returning to_jsonb(t)', p_entity) into row_data using p_id;
  if row_data is null then
    perform app.fail('not_found', 'Записът не е намерен.');
  end if;
  perform app.audit(app.entity_target(p_entity) || '.delete', app.entity_target(p_entity), p_id::text, row_data - 'id' - 'created_at');
  return array_remove(array[row_data ->> 'photo_path', row_data ->> 'image_path', row_data ->> 'storage_path'], null);
exception when foreign_key_violation then
  what := case p_entity when 'rooms' then 'залата' when 'class_types' then 'класът' when 'plans' then 'картата' else 'записът' end;
  perform app.fail('in_use', format('Не може да се изтрие – %s се използва в графика или в карти. Вместо това го направете неактивен.', what));
  return null;
end $$;

-- Counters for the admin menu.
create function public.admin_badges() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return jsonb_build_object(
    'requestedCards', (select count(*) from app.memberships where status = 'requested'),
    'openMessages', (select count(*) from app.contact_messages where handled_at is null));
end $$;

-- ---------------------------------------------------------------------------
-- Dashboard
-- ---------------------------------------------------------------------------
create function public.admin_dashboard() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  today date := app.sofia_today();
  t0 timestamptz := (today::timestamp at time zone 'Europe/Sofia');
  t1 timestamptz := ((today + 1)::timestamp at time zone 'Europe/Sofia');
  seats int; taken int;
begin
  perform app.require_admin();
  perform app.expire_memberships();
  select coalesce(sum(capacity), 0) into seats from app.class_sessions
    where status = 'scheduled' and starts_at >= now() - interval '7 days' and starts_at < now();
  select count(*) into taken from app.bookings b join app.class_sessions s on s.id = b.session_id
    where s.status = 'scheduled' and s.starts_at >= now() - interval '7 days' and s.starts_at < now()
      and b.status in ('confirmed', 'attended', 'no_show');
  return jsonb_build_object(
    'todaySessions', coalesce((select jsonb_agg(x order by x.starts_at) from (
      select s.id, coalesce(ct.name, ev.title) as title, s.starts_at, s.ends_at, r.name as room_name, i.name as instructor_name,
        s.capacity, s.status,
        (select count(*) from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) as confirmed,
        (select count(*) from app.bookings b where b.session_id = s.id and b.status = 'waitlisted') as waitlisted
      from app.class_sessions s
      left join app.class_types ct on ct.id = s.class_type_id left join app.events ev on ev.id = s.event_id
      join app.rooms r on r.id = s.room_id left join app.instructors i on i.id = s.instructor_id
      where s.starts_at >= t0 and s.starts_at < t1) x), '[]'),
    'bookingsWeek', (select count(*) from app.bookings where created_at >= now() - interval '7 days' and status <> 'waitlisted'),
    'bookingsPrevWeek', (select count(*) from app.bookings where created_at >= now() - interval '14 days' and created_at < now() - interval '7 days' and status <> 'waitlisted'),
    'fillRateWeek', case when seats > 0 then taken::numeric / seats end,
    'requestedCards', (select count(*) from app.memberships where status = 'requested'),
    'activeCards', (select count(*) from app.memberships where status = 'active'),
    'newCustomersMonth', (select count(*) from app.users where role = 'customer' and created_at >= now() - interval '30 days'),
    'openMessages', (select count(*) from app.contact_messages where handled_at is null),
    'nextEvents', coalesce((select jsonb_agg(x order by x.starts_at) from (
      select ev.id, ev.title, s.starts_at, s.capacity,
        (select count(*) from app.bookings b where b.session_id = s.id and b.status = 'confirmed') as confirmed
      from app.events ev join app.class_sessions s on s.event_id = ev.id
      where s.status = 'scheduled' and s.starts_at > now() order by s.starts_at limit 4) x), '[]'));
end $$;

-- ---------------------------------------------------------------------------
-- Schedule
-- ---------------------------------------------------------------------------
create function app.admin_session_json(s app.class_sessions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'title', coalesce(ct.name, ev.title), 'class_type_id', s.class_type_id, 'event_id', s.event_id,
    'starts_at', s.starts_at, 'ends_at', s.ends_at, 'room_id', s.room_id, 'room_name', r.name,
    'instructor_id', s.instructor_id, 'instructor_name', i.name, 'capacity', s.capacity, 'status', s.status, 'note', s.note,
    'color', coalesce(ct.color, 'purple'),
    'confirmed', (select count(*) from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')),
    'waitlisted', (select count(*) from app.bookings b where b.session_id = s.id and b.status = 'waitlisted'))
  from app.rooms r left join app.class_types ct on ct.id = s.class_type_id left join app.events ev on ev.id = s.event_id
  left join app.instructors i on i.id = s.instructor_id
  where r.id = s.room_id
$$;

create function public.admin_sessions(p_from date, p_days int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p_from is null or p_days not between 1 and 62 then
    perform app.fail('validation', 'Невалиден период.');
  end if;
  return coalesce((select jsonb_agg(app.admin_session_json(s) order by s.starts_at, r.sort)
    from app.class_sessions s join app.rooms r on r.id = s.room_id
    where s.starts_at >= (p_from::timestamp at time zone 'Europe/Sofia')
      and s.starts_at < ((p_from + p_days)::timestamp at time zone 'Europe/Sofia')), '[]');
end $$;

create function public.admin_session(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s app.class_sessions;
begin
  perform app.require_admin();
  select * into s from app.class_sessions where id = p_id;
  if not found then return null; end if;
  return jsonb_build_object('session', app.admin_session_json(s), 'attendees', coalesce((select jsonb_agg(x order by x.ord, x.created_at) from (
    select b.id as booking_id, u.id as user_id, u.full_name, u.email, u.phone, b.status, b.created_at, p.name as membership_name,
      case when b.status = 'waitlisted' then row_number() over (partition by b.status order by b.created_at, b.id) end as position,
      case when b.status in ('confirmed', 'attended', 'no_show') then 0 when b.status = 'waitlisted' then 1 else 2 end as ord
    from app.bookings b join app.users u on u.id = b.user_id
    left join app.memberships m on m.id = b.membership_id left join app.plans p on p.id = m.plan_id
    where b.session_id = p_id) x), '[]'));
end $$;

create function app.schedule_error(cname text) returns void
language plpgsql set search_path = '' as $$
begin
  if cname = 'class_sessions_room_overlap' then
    perform app.fail('room_busy', 'Залата вече е заета по това време.');
  elsif cname = 'class_sessions_instructor_overlap' then
    perform app.fail('instructor_busy', 'Инструкторът вече има час по това време.');
  elsif cname = 'bookings_customer_overlap' then
    perform app.fail('customer_overlap', 'Някой от записаните вече има друг час по новото време.');
  end if;
end $$;

-- One session, or one per week for p_weeks weeks; all or nothing. Date and time are Sofia local time.
create function public.admin_create_sessions(
  p_class_type uuid, p_event uuid, p_room uuid, p_instructor uuid,
  p_date date, p_time time, p_duration int, p_capacity int, p_weeks int default 1
) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  room_cap int;
  weeks int := least(greatest(coalesce(p_weeks, 1), 1), 26);
  ids uuid[] := '{}'::uuid[];
  sid uuid;
  t timestamptz;
  cname text;
begin
  perform app.require_admin();
  if (p_class_type is null) = (p_event is null) then
    perform app.fail('validation', 'Изберете клас или събитие.');
  end if;
  if p_date is null or p_time is null then
    perform app.fail('validation', 'Въведете валидни дата и час.');
  end if;
  if p_duration is null or p_duration not between 15 and 720 then
    perform app.fail('validation', 'Продължителността трябва да е между 15 и 720 минути.');
  end if;
  if p_capacity is null or p_capacity not between 1 and 500 then
    perform app.fail('validation', 'Местата трябва да са между 1 и 500.');
  end if;
  select capacity into room_cap from app.rooms where id = p_room;
  if room_cap is null then
    perform app.fail('validation', 'Изберете зала.');
  end if;
  if p_capacity > room_cap then
    perform app.fail('validation', format('Залата побира най-много %s души.', room_cap));
  end if;
  for w in 0..weeks - 1 loop
    t := ((p_date + w * 7) + p_time) at time zone 'Europe/Sofia';
    insert into app.class_sessions(class_type_id, event_id, room_id, instructor_id, starts_at, ends_at, capacity)
    values (p_class_type, p_event, p_room, p_instructor, t, t + make_interval(mins => p_duration), p_capacity)
    returning id into sid;
    ids := ids || sid;
  end loop;
  perform app.audit('session.create', 'class_session', ids[1]::text, jsonb_build_object('class_type_id', p_class_type, 'event_id', p_event,
    'room_id', p_room, 'instructor_id', p_instructor, 'date', p_date, 'time', p_time, 'duration_min', p_duration,
    'capacity', p_capacity, 'weeks', weeks));
  return ids;
exception when exclusion_violation then
  get stacked diagnostics cname = constraint_name;
  perform app.schedule_error(cname);
  raise;
end $$;

create function public.admin_update_session(p_id uuid, p_capacity int, p_instructor uuid, p_room uuid, p_date date, p_time time, p_duration int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  before jsonb;
  after jsonb;
  old_cap int;
  taken int;
  t timestamptz;
  cname text;
begin
  perform app.require_admin();
  if p_date is null or p_time is null then
    perform app.fail('validation', 'Въведете валидни дата и час.');
  end if;
  if p_duration is null or p_duration not between 15 and 720 then
    perform app.fail('validation', 'Продължителността трябва да е между 15 и 720 минути.');
  end if;
  if p_capacity is null or p_capacity not between 1 and 500 then
    perform app.fail('validation', 'Местата трябва да са между 1 и 500.');
  end if;
  select jsonb_build_object('capacity', capacity, 'instructor_id', instructor_id, 'room_id', room_id, 'starts_at', starts_at, 'ends_at', ends_at), capacity
    into before, old_cap from app.class_sessions where id = p_id for update;
  if before is null then
    perform app.fail('not_found', 'Часът не е намерен.');
  end if;
  select count(*) into taken from app.bookings where session_id = p_id and status = 'confirmed';
  if p_capacity < taken then
    perform app.fail('capacity', format('Вече има %s записани – местата не може да са по-малко.', taken));
  end if;
  t := (p_date + p_time) at time zone 'Europe/Sofia';
  update app.class_sessions set capacity = p_capacity, instructor_id = p_instructor, room_id = p_room,
    starts_at = t, ends_at = t + make_interval(mins => p_duration)
  where id = p_id;
  -- Keep the bookings' copied time range in step with the session.
  update app.bookings set during = tstzrange(t, t + make_interval(mins => p_duration), '[)') where session_id = p_id;
  select jsonb_build_object('capacity', capacity, 'instructor_id', instructor_id, 'room_id', room_id, 'starts_at', starts_at, 'ends_at', ends_at)
    into after from app.class_sessions where id = p_id;
  perform app.audit('session.update', 'class_session', p_id::text, app.diff(before, after));
  if p_capacity > old_cap then
    perform app.promote_waitlist(p_id);
  end if;
exception when exclusion_violation then
  get stacked diagnostics cname = constraint_name;
  perform app.schedule_error(cname);
  raise;
end $$;

-- Cancel a whole session: everyone is told, visits are returned.
create function public.admin_cancel_session(p_id uuid, p_note text) returns int
language plpgsql security definer set search_path = '' as $$
declare
  s app.class_sessions;
  a record;
  n int := 0;
  v_note text := nullif(left(trim(coalesce(p_note, '')), 300), '');
begin
  perform app.require_admin();
  select * into s from app.class_sessions where id = p_id for update;
  if not found then
    perform app.fail('not_found', 'Часът не е намерен.');
  end if;
  if s.status = 'cancelled' then
    perform app.fail('already', 'Часът вече е отменен.');
  end if;
  update app.class_sessions set status = 'cancelled', note = v_note where id = p_id;
  for a in
    select b.id, b.membership_id, b.status as was, u.email from app.bookings b join app.users u on u.id = b.user_id
    where b.session_id = p_id and b.status in ('confirmed', 'waitlisted') for update of b
  loop
    update app.bookings set status = 'cancelled', cancelled_at = now(), cancel_reason = 'session_cancelled' where id = a.id;
    if a.membership_id is not null and a.was = 'confirmed' then
      update app.memberships set visits_used = greatest(visits_used - 1, 0) where id = a.membership_id;
    end if;
    perform app.enqueue_email(a.email, 'session_cancelled', app.session_email(s) || jsonb_build_object('note', v_note));
    n := n + 1;
  end loop;
  perform app.audit('session.cancel', 'class_session', p_id::text,
    jsonb_build_object('status', jsonb_build_object('from', 'scheduled', 'to', 'cancelled'), 'bookings_cancelled', n, 'note', v_note));
  return n;
end $$;

create function public.admin_set_attendance(p_booking uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare old text;
begin
  perform app.require_admin();
  if p_status not in ('attended', 'no_show', 'confirmed') then
    perform app.fail('validation', 'Невалиден статус.');
  end if;
  select status into old from app.bookings where id = p_booking for update;
  if old is null or old not in ('confirmed', 'attended', 'no_show') then
    perform app.fail('not_active', 'Резервацията не е активна.');
  end if;
  update app.bookings set status = p_status where id = p_booking;
  perform app.audit('booking.attendance', 'booking', p_booking::text, jsonb_build_object('status', jsonb_build_object('from', old, 'to', p_status)));
end $$;

-- Book a customer by e-mail (someone who called the studio).
create function public.admin_book(p_session uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  perform app.require_admin();
  select id into uid from app.users where email = lower(trim(coalesce(p_email, '')));
  if uid is null then
    perform app.fail('no_customer', 'Няма клиент с този имейл. Помолете го да се регистрира.');
  end if;
  return app.book_for(uid, p_session);
exception when raise_exception then
  if sqlerrm = 'session_full' then
    perform app.fail('full', 'Местата току-що свършиха.');
  end if;
  raise;
end $$;

-- ---------------------------------------------------------------------------
-- Bookings list
-- ---------------------------------------------------------------------------
create function app.like_pattern(q text) returns text
language sql immutable set search_path = '' as $$
  select case when nullif(trim(coalesce(q, '')), '') is null then null
    else '%' || replace(replace(replace(lower(left(trim(q), 100)), '\', '\\'), '%', '\%'), '_', '\_') || '%' end
$$;

create function public.admin_bookings(p_from date, p_to date, p_status text, p_q text, p_page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  like_q text := app.like_pattern(p_q);
  st text := case when p_status in ('confirmed', 'waitlisted', 'cancelled', 'attended', 'no_show') then p_status end;
  pg int := least(greatest(coalesce(p_page, 1), 1), 1000);
begin
  perform app.require_admin();
  return (
    with f as (
      select b.id, b.status, b.created_at, s.starts_at, coalesce(ct.name, ev.title) as title, s.id as session_id,
        u.id as user_id, u.full_name, u.email, p.name as membership_name
      from app.bookings b
      join app.class_sessions s on s.id = b.session_id
      left join app.class_types ct on ct.id = s.class_type_id
      left join app.events ev on ev.id = s.event_id
      join app.users u on u.id = b.user_id
      left join app.memberships m on m.id = b.membership_id
      left join app.plans p on p.id = m.plan_id
      where (p_from is null or s.starts_at >= (p_from::timestamp at time zone 'Europe/Sofia'))
        and (p_to is null or s.starts_at < ((p_to + 1)::timestamp at time zone 'Europe/Sofia'))
        and (st is null or b.status = st)
        and (like_q is null or lower(u.full_name) like like_q or u.email like like_q))
    select jsonb_build_object('total', (select count(*) from f), 'pageSize', 50,
      'rows', coalesce((select jsonb_agg(x order by x.starts_at desc, x.created_at) from (
        select * from f order by starts_at desc, created_at limit 50 offset (pg - 1) * 50) x), '[]')));
end $$;

-- ---------------------------------------------------------------------------
-- Visit cards
-- ---------------------------------------------------------------------------
create function public.admin_memberships(p_status text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_admin();
  perform app.expire_memberships();
  return coalesce((select jsonb_agg(x order by x.ord, x.created_at desc) from (
    select m.id, m.user_id, m.plan_id, p.name as plan_name, p.kind, m.status, m.visits_total, m.visits_used,
      m.price_cents, m.starts_on, m.ends_on, m.created_at, u.full_name as user_name, u.email as user_email,
      case when m.status = 'requested' then 0 else 1 end as ord
    from app.memberships m join app.plans p on p.id = m.plan_id join app.users u on u.id = m.user_id
    where p_status is null or m.status = p_status
    order by (m.status = 'requested') desc, m.created_at desc limit 300) x), '[]');
end $$;

create function app.activate_membership(p_id uuid, p_starts date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  st date := coalesce(p_starts, app.sofia_today());
  en date;
begin
  select ms.status, p.validity_days, p.name as plan_name, u.email into m
  from app.memberships ms join app.plans p on p.id = ms.plan_id join app.users u on u.id = ms.user_id
  where ms.id = p_id for update of ms;
  if m.status is null then
    perform app.fail('not_found', 'Картата не е намерена.');
  end if;
  if m.status <> 'requested' then
    perform app.fail('not_requested', 'Само заявени карти могат да бъдат активирани.');
  end if;
  en := st + (m.validity_days - 1);
  update app.memberships set status = 'active', activated_at = now(), starts_on = st, ends_on = en where id = p_id;
  perform app.audit('membership.activate', 'membership', p_id::text,
    jsonb_build_object('status', jsonb_build_object('from', 'requested', 'to', 'active'), 'starts_on', st, 'ends_on', en));
  perform app.enqueue_email(m.email, 'membership_activated',
    jsonb_build_object('planName', m.plan_name, 'startsOn', app.fmt_day(st), 'endsOn', app.fmt_day(en)));
end $$;

create function public.admin_activate_membership(p_id uuid, p_starts date default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  perform app.activate_membership(p_id, p_starts);
end $$;

create function public.admin_cancel_membership(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare old text;
begin
  perform app.require_admin();
  select status into old from app.memberships where id = p_id for update;
  if old is null then
    perform app.fail('not_found', 'Картата не е намерена.');
  end if;
  if old in ('cancelled', 'expired') then
    perform app.fail('inactive', 'Картата вече не е активна.');
  end if;
  update app.memberships set status = 'cancelled' where id = p_id;
  perform app.audit('membership.cancel', 'membership', p_id::text, jsonb_build_object('status', jsonb_build_object('from', old, 'to', 'cancelled')));
end $$;

-- Sell a card at the desk: created and activated at once.
create function public.admin_sell_membership(p_email text, p_plan uuid, p_starts date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid; mid uuid;
begin
  perform app.require_admin();
  select id into uid from app.users where email = lower(trim(coalesce(p_email, '')));
  if uid is null then
    perform app.fail('no_customer', 'Няма клиент с този имейл. Помолете го да се регистрира.');
  end if;
  mid := app.request_membership_for(uid, p_plan);
  perform app.activate_membership(mid, p_starts);
  return mid;
end $$;

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------
create function public.admin_customers(p_q text, p_page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  like_q text := app.like_pattern(p_q);
  pg int := least(greatest(coalesce(p_page, 1), 1), 1000);
begin
  perform app.require_admin();
  return (
    with f as (
      select u.id, u.full_name, u.email, u.phone, u.role, u.created_at,
        exists (select 1 from auth.mfa_factors mf where mf.user_id = u.id and mf.status::text = 'verified') as totp,
        (select count(*) from app.bookings b where b.user_id = u.id and b.status <> 'cancelled') as bookings,
        (select count(*) from app.memberships m where m.user_id = u.id and m.status = 'active') as active_cards,
        (select max(coalesce(s.refreshed_at, s.updated_at, s.created_at)) from auth.sessions s where s.user_id = u.id) as last_seen
      from app.users u
      where like_q is null or lower(u.full_name) like like_q or u.email like like_q or coalesce(u.phone, '') like like_q)
    select jsonb_build_object('total', (select count(*) from f), 'pageSize', 50,
      'rows', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select * from f order by created_at desc limit 50 offset (pg - 1) * 50) x), '[]')));
end $$;

-- Looking at someone's personal data is itself recorded.
create function public.admin_customer(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u jsonb;
begin
  perform app.require_admin();
  select jsonb_build_object('id', x.id, 'full_name', x.full_name, 'email', x.email, 'phone', x.phone, 'role', x.role,
    'created_at', x.created_at,
    'totp', exists (select 1 from auth.mfa_factors mf where mf.user_id = x.id and mf.status::text = 'verified'),
    'email_confirmed', (select au.email_confirmed_at is not null from auth.users au where au.id = x.id))
    into u from app.users x where x.id = p_id;
  if u is null then return null; end if;
  perform app.audit('admin.customer.viewed', 'user', p_id::text);
  return jsonb_build_object('user', u,
    'devices', coalesce((select jsonb_agg(jsonb_build_object('ref', left(s.id::text, 12), 'created_at', s.created_at,
        'last_seen_at', coalesce(s.refreshed_at, s.updated_at, s.created_at), 'user_agent', left(s.user_agent, 200))
        order by coalesce(s.refreshed_at, s.updated_at, s.created_at) desc)
      from auth.sessions s where s.user_id = p_id), '[]'),
    'bookings', coalesce((select jsonb_agg(b order by b.starts_at desc) from (
      select bk.id, bk.status, bk.created_at, s.starts_at, coalesce(ct.name, ev.title) as title, s.id as session_id, p.name as membership_name
      from app.bookings bk join app.class_sessions s on s.id = bk.session_id
      left join app.class_types ct on ct.id = s.class_type_id left join app.events ev on ev.id = s.event_id
      left join app.memberships m on m.id = bk.membership_id left join app.plans p on p.id = m.plan_id
      where bk.user_id = p_id order by s.starts_at desc limit 100) b), '[]'),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'plan_name', p.name, 'status', m.status,
        'visits_total', m.visits_total, 'visits_used', m.visits_used, 'starts_on', m.starts_on, 'ends_on', m.ends_on) order by m.created_at desc)
      from app.memberships m join app.plans p on p.id = m.plan_id where m.user_id = p_id), '[]'));
end $$;

-- Sign a customer out everywhere (lost phone, shared computer...).
create function public.admin_end_customer_sessions(p_id uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform app.require_admin();
  if p_id = auth.uid() then
    perform app.fail('validation', 'За собствения профил използвайте „Профил → Сигурност“.');
  end if;
  delete from auth.sessions where user_id = p_id;
  get diagnostics n = row_count;
  perform app.audit('admin.sessions.ended', 'user', p_id::text, jsonb_build_object('count', n));
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Contact messages
-- ---------------------------------------------------------------------------
create function public.admin_messages(p_open boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc) from (
    select * from app.contact_messages
    where (p_open and handled_at is null) or (not p_open and handled_at is not null)
    order by created_at desc limit 200) m), '[]');
end $$;

create function public.admin_message_handled(p_id uuid, p_handled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update app.contact_messages set handled_at = case when p_handled then now() end where id = p_id;
  if not found then
    perform app.fail('not_found', 'Съобщението не е намерено.');
  end if;
  perform app.audit(case when p_handled then 'contact.handled' else 'contact.reopened' end, 'contact_message', p_id::text);
end $$;

-- ---------------------------------------------------------------------------
-- Reports (last p_weeks weeks). "taken" = confirmed, attended and no-show bookings.
-- ---------------------------------------------------------------------------
create function public.admin_reports(p_weeks int default 12) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  f timestamptz := now() - make_interval(days => least(greatest(coalesce(p_weeks, 12), 1), 104) * 7);
  att int; ns int;
begin
  perform app.require_admin();
  select count(*) filter (where status = 'attended'), count(*) filter (where status = 'no_show') into att, ns
    from app.bookings where created_at >= f;
  return jsonb_build_object(
    'weekly', coalesce((select jsonb_agg(x order by x.week) from (
      select to_char(date_trunc('week', s.starts_at at time zone 'Europe/Sofia'), 'YYYY-MM-DD') as week,
        count(*) filter (where b.status in ('confirmed', 'attended', 'no_show')) as bookings,
        count(*) filter (where b.status = 'attended') as attended,
        count(*) filter (where b.status = 'cancelled') as cancelled
      from app.bookings b join app.class_sessions s on s.id = b.session_id
      where s.starts_at >= f and s.starts_at < now() group by 1) x), '[]'),
    'byClass', coalesce((select jsonb_agg(x order by x.taken desc) from (
      select coalesce(ct.name, ev.title) as title, count(*) as sessions, sum(s.capacity) as seats, coalesce(sum(t.taken), 0) as taken
      from app.class_sessions s
      left join app.class_types ct on ct.id = s.class_type_id left join app.events ev on ev.id = s.event_id
      left join lateral (select count(*) as taken from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) t on true
      where s.status = 'scheduled' and s.starts_at >= f and s.starts_at < now()
      group by 1 order by 4 desc limit 12) x), '[]'),
    'byInstructor', coalesce((select jsonb_agg(x order by x.taken desc) from (
      select i.name, count(*) as sessions, coalesce(sum(t.taken), 0) as taken
      from app.class_sessions s join app.instructors i on i.id = s.instructor_id
      left join lateral (select count(*) as taken from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) t on true
      where s.status = 'scheduled' and s.starts_at >= f and s.starts_at < now()
      group by i.name) x), '[]'),
    'byHour', coalesce((select jsonb_agg(x order by x.hour) from (
      select extract(hour from s.starts_at at time zone 'Europe/Sofia')::int as hour, coalesce(sum(t.taken), 0) as taken, sum(s.capacity) as seats
      from app.class_sessions s
      left join lateral (select count(*) as taken from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) t on true
      where s.status = 'scheduled' and s.starts_at >= f and s.starts_at < now() group by 1) x), '[]'),
    'cardsSold', coalesce((select jsonb_agg(x order by x.month) from (
      select to_char(date_trunc('month', activated_at at time zone 'Europe/Sofia'), 'YYYY-MM') as month, count(*) as count, sum(price_cents) as revenue_cents
      from app.memberships where activated_at >= now() - interval '365 days' group by 1) x), '[]'),
    'totals', jsonb_build_object(
      'bookings', (select count(*) from app.bookings b join app.class_sessions s on s.id = b.session_id
        where s.starts_at >= f and s.starts_at < now() and b.status in ('confirmed', 'attended', 'no_show')),
      'customers', (select count(distinct b.user_id) from app.bookings b join app.class_sessions s on s.id = b.session_id
        where s.starts_at >= f and s.starts_at < now() and b.status in ('confirmed', 'attended', 'no_show')),
      'revenue_cents', (select coalesce(sum(price_cents), 0) from app.memberships where activated_at >= f),
      'noShowRate', case when att + ns > 0 then ns::numeric / (att + ns) end));
end $$;

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
create function app.audit_filtered(p_from date, p_to date, p_actor text, p_action text, p_result text, p_target text)
returns setof jsonb language sql stable set search_path = '' as $$
  select to_jsonb(a) || jsonb_build_object('actor_name', u.full_name, 'actor_email', u.email)
  from app.audit_log a left join app.users u on u.id = a.actor_id
  where (p_from is null or a.at >= (p_from::timestamp at time zone 'Europe/Sofia'))
    and (p_to is null or a.at < ((p_to + 1)::timestamp at time zone 'Europe/Sofia'))
    and (nullif(p_result, '') is null or a.result = p_result)
    and (nullif(trim(coalesce(p_action, '')), '') is null
      or a.action like replace(replace(replace(left(trim(p_action), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%')
    and (nullif(trim(coalesce(p_target, '')), '') is null or a.target_id = trim(p_target) or a.target_type = trim(p_target))
    and (app.like_pattern(p_actor) is null or a.actor_id::text = lower(trim(p_actor))
      or u.email like app.like_pattern(p_actor) or lower(u.full_name) like app.like_pattern(p_actor))
  order by a.id desc
$$;

create function public.admin_audit(p_from date, p_to date, p_actor text, p_action text, p_result text, p_target text, p_page int default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare pg int := least(greatest(coalesce(p_page, 1), 1), 10000);
begin
  perform app.require_admin();
  return (with f as (select * from app.audit_filtered(p_from, p_to, p_actor, p_action, p_result, p_target) r)
    select jsonb_build_object('total', (select count(*) from f), 'pageSize', 50,
      'rows', coalesce((select jsonb_agg(r order by (r ->> 'id')::bigint desc) from (select r from f limit 50 offset (pg - 1) * 50) x(r)), '[]')));
end $$;

create function public.admin_audit_row(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return (select to_jsonb(a) || jsonb_build_object('actor_name', u.full_name, 'actor_email', u.email)
    from app.audit_log a left join app.users u on u.id = a.actor_id where a.id = p_id);
end $$;

-- Up to 10 000 rows for a CSV made in the browser. The export itself is logged.
create function public.admin_audit_export(p_from date, p_to date, p_actor text, p_action text, p_result text, p_target text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare rows jsonb;
begin
  perform app.require_admin();
  select coalesce(jsonb_agg(r), '[]') into rows from (select r from app.audit_filtered(p_from, p_to, p_actor, p_action, p_result, p_target) r limit 10000) x;
  perform app.audit('admin.audit.exported', null, null, jsonb_build_object('rows', jsonb_array_length(rows),
    'filter', jsonb_build_object('from', p_from, 'to', p_to, 'actor', p_actor, 'action', p_action, 'result', p_result, 'target', p_target)));
  return rows;
end $$;

-- Recomputes the whole chain: any changed or removed row breaks it.
create function public.admin_audit_verify() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r app.audit_log;
  prev text := null;
  checked int := 0;
  broken bigint := null;
begin
  perform app.require_admin();
  for r in select * from app.audit_log order by id loop
    -- The first row starts the chain from 'genesis'; if the retention job removed older
    -- rows (ids before it are gone), the first remaining row is taken as the anchor.
    if r.hash <> app.audit_hash(coalesce(prev, 'genesis'), r) and not (prev is null and r.id > 1) then
      broken := r.id;
      exit;
    end if;
    prev := r.hash;
    checked := checked + 1;
  end loop;
  perform app.audit('admin.audit.verified', null, null, jsonb_build_object('checked', checked, 'broken_id', broken),
    case when broken is null then 'success' else 'failure' end);
  return jsonb_build_object('ok', broken is null, 'checked', checked, 'broken_id', broken);
end $$;
