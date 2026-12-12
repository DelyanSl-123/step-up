/** Read models for public pages and admin lists. */
import type { Sql } from "@/lib/db";
import { publicUrl } from "@/lib/storage";

export interface Instructor { id: string; name: string; bio: string; styles: string[]; photo_path: string | null; photo_url: string | null; active: boolean; sort: number }
export interface Room { id: string; name: string; description: string; area_m2: number | null; capacity: number; equipment: string[]; hourly_price_cents: number | null; active: boolean; sort: number }
export interface ClassType { id: string; name: string; slug: string; category: string; level: string; description: string; duration_min: number; color: string; image_path: string | null; active: boolean }
export interface GalleryItem { id: string; kind: "image" | "video"; storage_path: string; url: string; alt: string; category: string; width: number | null; height: number | null; published: boolean; sort: number }
export interface EventItem {
  id: string; title: string; slug: string; description: string; image_path: string | null; image_url: string | null;
  price_cents: number | null; published: boolean;
  session_id: string | null; starts_at: Date | null; ends_at: Date | null; capacity: number | null; confirmed: number; waitlisted: number;
  room_name: string | null; instructor_name: string | null; session_status: string | null;
}

export async function listInstructors(sql: Sql, onlyActive = true): Promise<Instructor[]> {
  const rows = await sql<Omit<Instructor, "photo_url">[]>`
    select id, name, bio, styles, photo_path, active, sort from app.instructors where ${!onlyActive} or active order by sort, name`;
  return rows.map((r) => ({ ...r, photo_url: r.photo_path ? publicUrl(r.photo_path) : null }));
}

export async function listRooms(sql: Sql, onlyActive = true): Promise<Room[]> {
  return sql<Room[]>`select id, name, description, area_m2, capacity, equipment, hourly_price_cents, active, sort from app.rooms where ${!onlyActive} or active order by sort, name`;
}

export async function listClassTypes(sql: Sql, onlyActive = true): Promise<ClassType[]> {
  return sql<ClassType[]>`select id, name, slug, category, level, description, duration_min, color, image_path, active from app.class_types where ${!onlyActive} or active order by category, name`;
}

export async function listGallery(sql: Sql, opts: { onlyPublished?: boolean; category?: string | null; limit?: number } = {}): Promise<GalleryItem[]> {
  const rows = await sql<Omit<GalleryItem, "url">[]>`
    select id, kind, storage_path, alt, category, width, height, published, sort from app.gallery_items
    where (${!(opts.onlyPublished ?? true)} or published)
      and (${opts.category ?? null}::text is null or category = ${opts.category ?? null})
    order by sort, created_at desc limit ${opts.limit ?? 200}`;
  return rows.map((r) => ({ ...r, url: publicUrl(r.storage_path) }));
}

export async function listEvents(sql: Sql, opts: { upcomingOnly?: boolean; onlyPublished?: boolean; limit?: number } = {}): Promise<EventItem[]> {
  const rows = await sql<Omit<EventItem, "image_url">[]>`
    select e.id, e.title, e.slug, e.description, e.image_path, e.price_cents, e.published,
      s.id as session_id, s.starts_at, s.ends_at, s.capacity, s.status as session_status,
      coalesce((select count(*)::int from app.bookings b where b.session_id = s.id and b.status = 'confirmed'), 0) as confirmed,
      coalesce((select count(*)::int from app.bookings b where b.session_id = s.id and b.status = 'waitlisted'), 0) as waitlisted,
      r.name as room_name, i.name as instructor_name
    from app.events e
    left join lateral (
      select * from app.class_sessions cs where cs.event_id = e.id order by cs.starts_at limit 1
    ) s on true
    left join app.rooms r on r.id = s.room_id
    left join app.instructors i on i.id = s.instructor_id
    where (${!(opts.onlyPublished ?? true)} or e.published)
      and (${!(opts.upcomingOnly ?? true)} or (s.ends_at > now() and s.status = 'scheduled'))
    order by s.starts_at nulls last
    limit ${opts.limit ?? 100}`;
  return rows.map((r) => ({ ...r, image_url: r.image_path ? publicUrl(r.image_path) : null }));
}
