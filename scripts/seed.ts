/**
 * Demo data so every page has something to show. Names, prices and times are
 * PLACEHOLDERS for the studio to replace in the admin panel.
 * Runs only on an empty catalogue (safe to call twice). Usage: npm run db:seed
 */
import { createSql } from "../src/lib/db";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const sql = createSql(url, 1);

try {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from app.class_types`;
  if (n > 0) {
    console.log("Catalogue already has data – nothing to do.");
  } else {
    await sql.begin(async (tx) => {
      const rooms = await tx<{ id: string; name: string }[]>`
        insert into app.rooms (name, description, area_m2, capacity, equipment, hourly_price_cents, sort) values
          ('Зала „Слънце“', 'Голяма светла зала с огледала и дървен под.', 120, 30, '{огледала,озвучаване,климатик}', 2000, 1),
          ('Зала „Луна“', 'Уютна зала за йога, пилатес и малки групи.', 60, 14, '{постелки,огледала,климатик}', 1200, 2)
        returning id, name`;
      const [big, small] = rooms;
      const ins = await tx<{ id: string; name: string }[]>`
        insert into app.instructors (name, bio, styles, sort) values
          ('Пламена', 'Основател на студиото. Хип-хоп и комерсиални танци.', '{Хип-хоп,K-pop}', 1),
          ('Мария', 'Пилатес и функционален фитнес.', '{Пилатес,Фитнес}', 2),
          ('Ива', 'Латино танци и зумба.', '{Латино,Зумба}', 3),
          ('Алекс', 'K-pop и детски танци.', '{K-pop,Деца}', 4)
        returning id, name`;
      const by = (name: string) => ins.find((i) => i.name === name)!.id;
      const types = await tx<{ id: string; slug: string }[]>`
        insert into app.class_types (name, slug, category, level, description, duration_min, color) values
          ('Хип-хоп', 'hip-hop', 'dance', 'all', 'Енергична хореография и груув за всички нива.', 60, 'purple'),
          ('Зумба', 'zumba', 'dance', 'all', 'Танцова кардио парти тренировка на латино ритми.', 55, 'green'),
          ('Латино', 'latino', 'dance', 'beginner', 'Салса, бачата и меренге – стъпка по стъпка.', 60, 'mint'),
          ('K-pop', 'k-pop', 'dance', 'intermediate', 'Хореографии на любими K-pop парчета.', 60, 'lavender'),
          ('Пилатес', 'pilates', 'fitness', 'all', 'Сила в центъра, стойка и гъвкавост.', 55, 'lavender'),
          ('Функционален фитнес', 'funkcionalen-fitnes', 'fitness', 'intermediate', 'Кръгова тренировка със собствено тегло.', 50, 'green'),
          ('Йога и стречинг', 'yoga-stretching', 'wellness', 'all', 'Спокойна практика за гъвкавост и баланс.', 60, 'mint'),
          ('Детски танци', 'detski-tanci', 'kids', 'beginner', 'Игри, ритъм и танци за деца 5–10 г.', 45, 'purple')
        returning id, slug`;
      const t = (slug: string) => types.find((x) => x.slug === slug)!.id;

      // Weekly timetable: [weekday 1=Mon, time, class, room, instructor, capacity]
      const week: [number, string, string, string, string, number][] = [
        [1, "09:30", "pilates", small.id, "Мария", 12], [1, "17:00", "detski-tanci", big.id, "Алекс", 16], [1, "18:30", "zumba", big.id, "Ива", 25], [1, "20:00", "hip-hop", big.id, "Пламена", 20],
        [2, "18:00", "yoga-stretching", small.id, "Мария", 12], [2, "19:00", "k-pop", big.id, "Алекс", 20], [2, "20:15", "latino", big.id, "Ива", 20],
        [3, "09:30", "pilates", small.id, "Мария", 12], [3, "17:00", "detski-tanci", big.id, "Алекс", 16], [3, "18:30", "zumba", big.id, "Ива", 25], [3, "20:00", "hip-hop", big.id, "Пламена", 20],
        [4, "18:00", "funkcionalen-fitnes", big.id, "Мария", 18], [4, "19:15", "k-pop", big.id, "Алекс", 20], [4, "19:15", "yoga-stretching", small.id, "Ива", 12],
        [5, "18:00", "latino", big.id, "Ива", 20], [5, "19:30", "hip-hop", big.id, "Пламена", 20],
        [6, "10:30", "detski-tanci", big.id, "Алекс", 16], [6, "11:00", "yoga-stretching", small.id, "Мария", 12], [6, "12:00", "zumba", big.id, "Ива", 25],
        [0, "11:00", "pilates", small.id, "Мария", 12],
      ];
      const durations = Object.fromEntries((await tx<{ slug: string; duration_min: number }[]>`select slug, duration_min from app.class_types`).map((r) => [r.slug, r.duration_min]));
      for (let day = 0; day < 21; day++) {
        const [{ d, dow }] = await tx<{ d: string; dow: number }[]>`
          select (current_date + ${day}::int)::text as d, extract(dow from current_date + ${day}::int)::int as dow`;
        for (const [wd, time, slug, room, who, cap] of week) {
          if (wd !== dow) continue;
          await tx`
            insert into app.class_sessions (class_type_id, room_id, instructor_id, starts_at, ends_at, capacity)
            select ${t(slug)}, ${room}, ${by(who)}, s, s + make_interval(mins => ${durations[slug]}), ${cap}
            from (select (${d}::date + ${time}::time) at time zone 'Europe/Sofia' as s) x`;
        }
      }

      const events = await tx<{ id: string; slug: string }[]>`
        insert into app.events (title, slug, description, price_cents) values
          ('Хип-хоп уъркшоп с гост-хореограф', 'hip-hop-workshop', 'Три часа хореография, груув и фрийстайл. За всички, които вече имат основа.', 3500),
          ('Step Up Night – отчетно шоу', 'step-up-night', 'Учениците на студиото на сцена. Елате да ги подкрепите!', null),
          ('Латино социално парти', 'latino-party', 'Салса и бачата до късно, с кратък урок за начинаещи в началото.', 1000)
        returning id, slug`;
      const ev = (slug: string) => events.find((e) => e.slug === slug)!.id;
      const evSessions: [string, number, string, number, number][] = [
        ["hip-hop-workshop", 9, "14:00", 180, 25],
        ["step-up-night", 16, "15:00", 120, 30],
        ["latino-party", 12, "21:30", 150, 30],
      ];
      for (const [slug, inDays, time, mins, cap] of evSessions) {
        await tx`
          insert into app.class_sessions (event_id, room_id, instructor_id, starts_at, ends_at, capacity)
          select ${ev(slug)}, ${big.id}, null, s, s + make_interval(mins => ${mins}), ${cap}
          from (select ((current_date + ${inDays}::int) + ${time}::time) at time zone 'Europe/Sofia' as s) x`;
      }

      await tx`
        insert into app.plans (name, kind, visits, validity_days, price_cents, description, highlight, sort) values
          ('Единично посещение', 'single', 1, 30, 1200, 'Едно посещение на клас по избор.', false, 1),
          ('Карта 8 посещения', 'pack', 8, 45, 6500, 'Осем посещения за 45 дни, на всички групови класове.', true, 2),
          ('Карта 12 посещения', 'pack', 12, 60, 8900, 'Дванадесет посещения за 60 дни.', false, 3),
          ('Неограничен месец', 'unlimited', null, 30, 11000, 'Колкото класове искаш за 30 дни.', false, 4)`;
    });
    console.log("Demo data added.");
  }
} finally {
  await sql.end();
}
