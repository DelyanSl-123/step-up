-- Demo data so every page has something to show (local development and the preview).
-- Names, prices and times are PLACEHOLDERS for the studio to replace in the admin panel.
-- Runs only on an empty catalogue, so it is safe to run twice.
do $$
declare
  big uuid; small uuid;
  d date; dow int;
  w record;
  ev record;
begin
  if exists (select 1 from app.class_types) then
    raise notice 'Catalogue already has data - nothing to do.';
    return;
  end if;

  insert into app.rooms (name, description, area_m2, capacity, equipment, hourly_price_cents, sort) values
    ('Зала „Слънце“', 'Голяма светла зала с огледала и дървен под.', 120, 30, '{огледала,озвучаване,климатик}', 2000, 1)
    returning id into big;
  insert into app.rooms (name, description, area_m2, capacity, equipment, hourly_price_cents, sort) values
    ('Зала „Луна“', 'Уютна зала за йога, пилатес и малки групи.', 60, 14, '{постелки,огледала,климатик}', 1200, 2)
    returning id into small;

  insert into app.instructors (name, bio, styles, sort) values
    ('Пламена', 'Основател на студиото. Хип-хоп и комерсиални танци.', '{Хип-хоп,K-pop}', 1),
    ('Мария', 'Пилатес и функционален фитнес.', '{Пилатес,Фитнес}', 2),
    ('Ива', 'Латино танци и зумба.', '{Латино,Зумба}', 3),
    ('Алекс', 'K-pop и детски танци.', '{K-pop,Деца}', 4);

  insert into app.class_types (name, slug, category, level, description, duration_min, color) values
    ('Хип-хоп', 'hip-hop', 'dance', 'all', 'Енергична хореография и груув за всички нива.', 60, 'purple'),
    ('Зумба', 'zumba', 'dance', 'all', 'Танцова кардио парти тренировка на латино ритми.', 55, 'green'),
    ('Латино', 'latino', 'dance', 'beginner', 'Салса, бачата и меренге – стъпка по стъпка.', 60, 'mint'),
    ('K-pop', 'k-pop', 'dance', 'intermediate', 'Хореографии на любими K-pop парчета.', 60, 'lavender'),
    ('Пилатес', 'pilates', 'fitness', 'all', 'Сила в центъра, стойка и гъвкавост.', 55, 'lavender'),
    ('Функционален фитнес', 'funkcionalen-fitnes', 'fitness', 'intermediate', 'Кръгова тренировка със собствено тегло.', 50, 'green'),
    ('Йога и стречинг', 'yoga-stretching', 'wellness', 'all', 'Спокойна практика за гъвкавост и баланс.', 60, 'mint'),
    ('Детски танци', 'detski-tanci', 'kids', 'beginner', 'Игри, ритъм и танци за деца 5–10 г.', 45, 'purple');

  -- Weekly timetable: weekday (0 = Sunday), time, class, room, instructor, places
  create temp table week_plan (wd int, t time, slug text, room text, who text, cap int) on commit drop;
  insert into week_plan values
    (1, '09:30', 'pilates', 'small', 'Мария', 12), (1, '17:00', 'detski-tanci', 'big', 'Алекс', 16), (1, '18:30', 'zumba', 'big', 'Ива', 25), (1, '20:00', 'hip-hop', 'big', 'Пламена', 20),
    (2, '18:00', 'yoga-stretching', 'small', 'Мария', 12), (2, '19:00', 'k-pop', 'big', 'Алекс', 20), (2, '20:15', 'latino', 'big', 'Ива', 20),
    (3, '09:30', 'pilates', 'small', 'Мария', 12), (3, '17:00', 'detski-tanci', 'big', 'Алекс', 16), (3, '18:30', 'zumba', 'big', 'Ива', 25), (3, '20:00', 'hip-hop', 'big', 'Пламена', 20),
    (4, '18:00', 'funkcionalen-fitnes', 'big', 'Мария', 18), (4, '19:15', 'k-pop', 'big', 'Алекс', 20), (4, '19:15', 'yoga-stretching', 'small', 'Ива', 12),
    (5, '18:00', 'latino', 'big', 'Ива', 20), (5, '19:30', 'hip-hop', 'big', 'Пламена', 20),
    (6, '10:30', 'detski-tanci', 'big', 'Алекс', 16), (6, '11:00', 'yoga-stretching', 'small', 'Мария', 12), (6, '12:00', 'zumba', 'big', 'Ива', 25),
    (0, '11:00', 'pilates', 'small', 'Мария', 12);

  for i in 0..27 loop
    d := app.sofia_today() + i;
    dow := extract(dow from d)::int;
    for w in select wp.*, ct.id as ct_id, ct.duration_min, ins.id as ins_id from week_plan wp
      join app.class_types ct on ct.slug = wp.slug join app.instructors ins on ins.name = wp.who where wp.wd = dow
    loop
      insert into app.class_sessions (class_type_id, room_id, instructor_id, starts_at, ends_at, capacity)
      values (w.ct_id, case when w.room = 'big' then big else small end, w.ins_id,
        (d + w.t) at time zone 'Europe/Sofia', ((d + w.t) at time zone 'Europe/Sofia') + make_interval(mins => w.duration_min), w.cap);
    end loop;
  end loop;

  insert into app.events (title, slug, description, price_cents) values
    ('Хип-хоп уъркшоп с гост-хореограф', 'hip-hop-workshop', 'Три часа хореография, груув и фрийстайл. За всички, които вече имат основа.', 3500),
    ('Step Up Night – отчетно шоу', 'step-up-night', 'Учениците на студиото на сцена. Елате да ги подкрепите!', null),
    ('Латино социално парти', 'latino-party', 'Салса и бачата до късно, с кратък урок за начинаещи в началото.', 1000);
  for ev in select * from (values ('hip-hop-workshop', 9, time '14:00', 180, 25), ('step-up-night', 16, time '15:00', 120, 30),
      ('latino-party', 12, time '21:30', 150, 30)) v(slug, in_days, t, mins, cap)
  loop
    insert into app.class_sessions (event_id, room_id, starts_at, ends_at, capacity)
    select e.id, big, ((app.sofia_today() + ev.in_days) + ev.t) at time zone 'Europe/Sofia',
      ((app.sofia_today() + ev.in_days) + ev.t) at time zone 'Europe/Sofia' + make_interval(mins => ev.mins), ev.cap
    from app.events e where e.slug = ev.slug;
  end loop;

  insert into app.plans (name, kind, visits, validity_days, price_cents, description, highlight, sort) values
    ('Единично посещение', 'single', 1, 30, 1200, 'Едно посещение на клас по избор.', false, 1),
    ('Карта 8 посещения', 'pack', 8, 45, 6500, 'Осем посещения за 45 дни, на всички групови класове.', true, 2),
    ('Карта 12 посещения', 'pack', 12, 60, 8900, 'Дванадесет посещения за 60 дни.', false, 3),
    ('Неограничен месец', 'unlimited', null, 30, 11000, 'Колкото класове искаш за 30 дни.', false, 4);
end $$;

insert into app.settings (key, value) values ('site_url', 'http://localhost:3000'), ('studio_email', 'studio@example.com')
on conflict (key) do nothing;
