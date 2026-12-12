-- pgTAP: access rules and booking engine. Run: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(81);

-- ----------------------------------------------------------------- helpers
create function pg_temp.mk_user(p_email text, p_name text default 'Тест Клиент') returns uuid language plpgsql as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', p_email,
    extensions.crypt('correct horse battery', extensions.gen_salt('bf')), now(), jsonb_build_object('full_name', p_name), now(), now());
  return uid;
end $$;
create function pg_temp.as_user(p_uid uuid, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal,
    'session_id', gen_random_uuid())::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

-- fixtures (as owner)
delete from app.settings;
select pg_temp.mk_user('ana@example.com', 'Ана Петрова') as ana \gset
select pg_temp.mk_user('boris@example.com', 'Борис') as boris \gset
select pg_temp.mk_user('vera@example.com', 'Вера') as vera \gset
select pg_temp.mk_user('admin@example.com', 'Админ') as adm \gset
select app.set_role('admin@example.com', 'admin');
insert into app.rooms (id, name, capacity) values ('11111111-1111-1111-1111-111111111111', 'Тест зала', 30);
insert into app.class_types (id, name, slug, category) values ('22222222-2222-2222-2222-222222222222', 'Тест клас', 'test-klas', 'dance');
insert into app.class_sessions (id, class_type_id, room_id, starts_at, ends_at, capacity) values
  ('33333333-3333-3333-3333-333333333331', '22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', now() + interval '2 days', now() + interval '2 days 1 hour', 1),
  ('33333333-3333-3333-3333-333333333332', '22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', now() + interval '6 hours', now() + interval '7 hours', 5);
-- same time as ...331, other room
insert into app.rooms (id, name, capacity) values ('11111111-1111-1111-1111-111111111112', 'Втора зала', 30);
insert into app.class_sessions (id, class_type_id, room_id, starts_at, ends_at, capacity) values
  ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111112', now() + interval '2 days 30 minutes', now() + interval '2 days 90 minutes', 10);
insert into app.plans (id, name, kind, visits, validity_days, price_cents) values ('44444444-4444-4444-4444-444444444444', 'Карта 8', 'pack', 8, 45, 6500);

-- ----------------------------------------------------------------- profile trigger
select is((select full_name from app.users where id = :'ana'), 'Ана Петрова', 'auth signup creates a profile with the name');
select is((select role from app.users where id = :'ana'), 'customer', 'new accounts are customers');
select ok(exists (select 1 from app.audit_log where action = 'auth.register' and actor_id = :'ana'), 'signup is in the audit log');

-- ----------------------------------------------------------------- anon
select pg_temp.as_anon();
select throws_ok($$ select * from app.users $$, '42501', null, 'anon cannot read app tables');
select throws_ok($$ select * from app.bookings $$, '42501', null, 'anon cannot read bookings');
select ok(jsonb_array_length(public.catalog() -> 'classTypes') >= 1, 'anon can read the catalogue');
select is((select count(*)::int from jsonb_array_elements(public.schedule(now(), now() + interval '7 days')) x where x ->> 'slug' = 'test-klas'), 3, 'anon sees the schedule');
select throws_ok($$ select public.book('33333333-3333-3333-3333-333333333331') $$, '42501', null, 'anon cannot book');
select throws_ok($$ select public.admin_list('rooms') $$, '42501', null, 'anon cannot call admin functions');
select throws_ok($$ select app.audit('x') $$, '42501', null, 'anon cannot write the audit log directly');
select lives_ok($$ select public.contact_send('Гост', 'guest@example.com', null, 'obshto', 'Здравейте, имам въпрос.') $$, 'anon can send a contact message');
reset role;
select is((select count(*)::int from app.email_outbox where template = 'contact_message'), 0, 'no studio e-mail without studio_email setting');
insert into app.settings values ('studio_email', 'studio@example.com') on conflict (key) do update set value = excluded.value;
select pg_temp.as_anon();
select lives_ok($$ select public.contact_send('Гост', 'guest@example.com', null, 'obshto', 'Още един въпрос тук.') $$, 'second message');
select throws_ok($$ select public.contact_send('Г', 'guest@example.com', null, 'obshto', 'Здравейте, имам въпрос.') $$, 'P0001', 'Име: между 2 и 100 знака.', 'contact form validates the name');
reset role;
select is((select count(*)::int from app.email_outbox where template = 'contact_message'), 1, 'studio is e-mailed');

-- ----------------------------------------------------------------- booking
select pg_temp.as_user(:'ana');
select is(public.book('33333333-3333-3333-3333-333333333331') ->> 'status', 'confirmed', 'Ana gets the only place');
select throws_ok($$ select public.book('33333333-3333-3333-3333-333333333331') $$, 'P0001', 'Вече сте записани за този час.', 'no double booking');
select throws_ok($$ select public.book('33333333-3333-3333-3333-333333333333') $$, 'P0001', null, 'no overlapping classes for one customer');
select is((select x ->> 'my_status' from jsonb_array_elements(public.schedule(now(), now() + interval '7 days')) x where x ->> 'id' = '33333333-3333-3333-3333-333333333332'), null, 'other sessions are not marked');
select ok(exists (select 1 from jsonb_array_elements(public.schedule(now(), now() + interval '7 days')) x where x ->> 'my_status' = 'confirmed'), 'my_status shows the booking');
select pg_temp.as_user(:'boris');
select is(public.book('33333333-3333-3333-3333-333333333331') ->> 'status', 'waitlisted', 'Boris goes on the waiting list');
select pg_temp.as_user(:'vera');
select is((public.book('33333333-3333-3333-3333-333333333331') ->> 'position')::int, 2, 'Vera is second on the waiting list');
select throws_ok($$ select app.bookings_guard() $$, '42501', null, 'customers cannot call internal functions');
select is(jsonb_array_length(public.my_bookings()), 1, 'my_bookings shows only own bookings');

-- Boris cannot cancel Ana's booking
reset role;
select id as ana_booking from app.bookings where user_id = :'ana' and status = 'confirmed' \gset
select pg_temp.as_user(:'boris');
select throws_ok(format('select public.cancel_booking(%L)', :'ana_booking'), 'P0001', 'Резервацията не е намерена.', 'cannot cancel someone else''s booking');
select pg_temp.as_user(:'ana');
select is((public.cancel_booking(:'ana_booking') ->> 'late')::boolean, false, 'Ana cancels in time');
reset role;
select is((select status from app.bookings where user_id = :'boris' and session_id = '33333333-3333-3333-3333-333333333331'), 'confirmed', 'Boris is promoted from the waiting list');
select is((select status from app.bookings where user_id = :'vera' and session_id = '33333333-3333-3333-3333-333333333331'), 'waitlisted', 'Vera still waits');
select ok(exists (select 1 from app.email_outbox where to_email = 'boris@example.com' and template = 'booking_promoted'), 'Boris gets the promotion e-mail');

-- capacity cannot be exceeded even by a direct insert
select throws_ok($$ insert into app.bookings (session_id, user_id, status, during) values ('33333333-3333-3333-3333-333333333331', '$$ || :'vera' || $$', 'confirmed', '[2020-01-01,2020-01-02)') $$,
  'P0001', 'session_full', 'the database refuses overbooking');

-- ----------------------------------------------------------------- visit cards
select pg_temp.as_user(:'ana');
select lives_ok($$ select public.request_membership('44444444-4444-4444-4444-444444444444') $$, 'Ana requests a card');
select throws_ok($$ select public.request_membership('44444444-4444-4444-4444-444444444444') $$, 'P0001', null, 'one open request per card');
select is(public.my_memberships() -> 0 ->> 'status', 'requested', 'card waits for payment');
reset role;
select id as card from app.memberships where user_id = :'ana' \gset
select pg_temp.as_user(:'adm', 'aal1');
select throws_ok(format('select public.admin_activate_membership(%L)', :'card'), 'P0001', null, 'admin without 2FA cannot activate');
select pg_temp.as_user(:'adm', 'aal2');
select lives_ok(format('select public.admin_activate_membership(%L)', :'card'), 'admin with 2FA activates the card');
select pg_temp.as_user(:'ana');
select is(public.book('33333333-3333-3333-3333-333333333332') ->> 'status', 'confirmed', 'Ana books the 6h class');
reset role;
select is((select visits_used from app.memberships where id = :'card'), 1, 'one visit is used from the card');
select id as late_booking from app.bookings where user_id = :'ana' and session_id = '33333333-3333-3333-3333-333333333332' \gset
select pg_temp.as_user(:'ana');
select is((public.cancel_booking(:'late_booking') ->> 'refunded')::boolean, false, 'late cancel (under 12h) keeps the visit used');
reset role;
select is((select visits_used from app.memberships where id = :'card'), 1, 'visit still counted');

-- ----------------------------------------------------------------- admin
select pg_temp.as_user(:'ana', 'aal2');
select throws_ok($$ select public.admin_list('rooms') $$, 'P0001', null, 'customer with 2FA is still not an admin');
select pg_temp.as_user(:'adm', 'aal2');
select ok(jsonb_array_length(public.admin_list('rooms')) >= 2, 'admin lists rooms');
select ok(public.admin_save('rooms', null, '{"name":"Нова зала","capacity":12,"equipment":["постелки"],"active":true,"id":"11111111-1111-1111-1111-111111111111"}') is not null, 'admin creates a room (id in data ignored)');
select throws_ok($$ select public.admin_save('rooms', null, '{"name":"X","capacity":12}') $$, 'P0001', 'Някоя от стойностите е извън позволеното. Проверете полетата.', 'table limits are enforced');
select throws_ok($$ select public.admin_save('users', null, '{"role":"admin"}') $$, 'P0001', 'Непознат раздел.', 'only catalogue tables can be edited');
select throws_ok($$ select public.admin_save('class_types', null, '{"name":"Дубликат","slug":"test-klas","category":"dance"}') $$, 'P0001', 'Този адрес (slug) вече се използва. Изберете друг.', 'duplicate slug is explained');
select throws_ok($$ select public.admin_save('instructors', null, '{"name":"Снимка","photo_path":"instructors/2026-12/aaaaaaaaaaaaaaaaaaaaaaaa.jpg"}') $$, 'P0001', 'Файлът не е намерен. Качете го отново.', 'image must be an uploaded file');
select throws_ok($$ select public.admin_delete('rooms', '11111111-1111-1111-1111-111111111111') $$, 'P0001', null, 'a room in use cannot be deleted');
select throws_ok($$ select public.admin_create_sessions('22222222-2222-2222-2222-222222222222', null, '11111111-1111-1111-1111-111111111111', null,
  ((now() + interval '2 days') at time zone 'Europe/Sofia')::date, ((now() + interval '2 days') at time zone 'Europe/Sofia')::time, 60, 10, 1) $$,
  'P0001', 'Залата вече е заета по това време.', 'room double booking is refused');
select is(cardinality(public.admin_create_sessions('22222222-2222-2222-2222-222222222222', null, '11111111-1111-1111-1111-111111111111', null,
  current_date + 40, '10:00', 60, 10, 3)), 3, 'weekly sessions are created');
select is((public.admin_book('33333333-3333-3333-3333-333333333332', 'vera@example.com') ->> 'status'), 'confirmed', 'admin books a customer by e-mail');
select is(public.admin_cancel_session('33333333-3333-3333-3333-333333333332', 'Болест'), 1, 'admin cancels a session and its booking');
select ok((public.admin_dashboard() ->> 'requestedCards') is not null, 'dashboard works');
select ok((public.admin_reports(12) -> 'totals') is not null, 'reports work');
select ok((public.admin_customer(:'ana') -> 'user' ->> 'email') = 'ana@example.com', 'customer detail');
select ok((public.admin_badges() ->> 'requestedCards') is not null, 'menu counters work');
select ok(jsonb_typeof(public.admin_list('events') -> 0 -> 'next_at') is not null or jsonb_array_length(public.admin_list('events')) = 0, 'events list has the next date');
reset role;
select ok(exists (select 1 from app.audit_log where action = 'admin.customer.viewed'), 'viewing a customer is logged');
select ok(exists (select 1 from app.audit_log where action = 'room.create' and actor_type = 'admin'), 'admin changes are logged as admin');
select pg_temp.as_user(:'adm', 'aal2');
select is((public.admin_audit_verify() ->> 'ok')::boolean, true, 'audit chain is intact');
reset role;
select throws_ok($$ update app.audit_log set action = 'x' where id = (select min(id) from app.audit_log) $$, 'P0001', 'audit_log is append-only', 'audit rows cannot be changed');

-- ----------------------------------------------------------------- recovery codes
select pg_temp.as_user(:'ana', 'aal1');
select throws_ok($$ select public.recovery_codes_create() $$, 'P0001', null, 'recovery codes need 2FA first');
select pg_temp.as_user(:'ana', 'aal2');
select public.recovery_codes_create() as codes \gset
select is(cardinality(:'codes'::text[]), 10, 'ten recovery codes');
select pg_temp.as_user(:'ana', 'aal1');
select is(public.recovery_code_use('WRONG-CODE0'), false, 'wrong recovery code fails');
select is(public.recovery_code_use((:'codes'::text[])[1]), true, 'right recovery code works');
select is(public.recovery_code_use((:'codes'::text[])[1]), false, 'a recovery code works once');
select is(public.verify_password('correct horse battery'), true, 'password check works');
select ok(jsonb_array_length(public.my_security_events()) > 0, 'own security events are listed');
select ok(not exists (select 1 from jsonb_array_elements(public.my_security_events()) e where e ->> 'action' like 'admin.%'), 'only own auth/profile events');
select pg_temp.as_anon();
select throws_ok($$ select public.my_security_events() $$, '42501', null, 'guests cannot read security events');

-- ----------------------------------------------------------------- admin rights from the panel
reset role;
update auth.users set email_confirmed_at = null where id = :'vera';
select pg_temp.as_user(:'adm', 'aal1');
select throws_ok(format('select public.admin_set_role(%L, %L, %L)', :'boris', 'admin', 'correct horse battery'), 'P0001', null, 'giving admin rights needs 2FA');
select pg_temp.as_user(:'ana', 'aal2');
select throws_ok(format('select public.admin_set_role(%L, %L, %L)', :'ana', 'admin', 'correct horse battery'), 'P0001', null, 'a customer cannot make anyone admin');
select pg_temp.as_user(:'adm', 'aal2');
select throws_ok(format('select public.admin_set_role(%L, %L, %L)', :'adm', 'customer', 'correct horse battery'), 'P0001', 'Не можете да променяте собствените си права. Помолете друг администратор.', 'an admin cannot change their own role');
select is(public.admin_set_role(:'boris', 'admin', 'wrong'), false, 'giving admin rights needs the admin''s password');
select throws_ok(format('select public.admin_set_role(%L, %L, %L)', :'vera', 'admin', 'correct horse battery'), 'P0001', 'Профилът трябва първо да потвърди имейла си.', 'only confirmed e-mails can become admin');
select lives_ok(format('select public.admin_set_role(%L, %L, %L)', :'boris', 'admin', 'correct horse battery'), 'an admin can make a customer admin');
reset role;
select is((select role from app.users where id = :'boris'), 'admin', 'the new admin has the role');
select ok(exists (select 1 from app.audit_log where action = 'admin.role.granted' and target_id = :'boris' and actor_id = :'adm'), 'granting admin rights is logged');
select ok(exists (select 1 from app.audit_log where action = 'admin.role.changed' and result = 'failure' and target_id = :'boris'), 'a wrong password is logged');
select pg_temp.as_user(:'boris', 'aal2');
select lives_ok(format('select public.admin_set_role(%L, %L, %L)', :'adm', 'customer', 'correct horse battery'), 'one admin can remove another');
reset role;
select is((select role from app.users where id = :'adm'), 'customer', 'removed admin is a customer again');
select pg_temp.as_anon();
select throws_ok(format('select public.admin_set_role(%L, %L, %L)', :'ana', 'admin', 'x'), '42501', null, 'guests cannot change roles');
reset role;

select * from finish();
rollback;
