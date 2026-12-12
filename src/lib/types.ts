/** Shapes of the JSON the database functions return (dates are ISO strings). */

export interface SessionView {
  id: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  status: "scheduled" | "cancelled";
  note: string | null;
  class_type_id: string | null;
  event_id: string | null;
  title: string;
  slug: string | null;
  category: string | null;
  level: string | null;
  color: string;
  room_id: string;
  room_name: string;
  instructor_id: string | null;
  instructor_name: string | null;
  confirmed: number;
  waitlisted: number;
  my_status: "confirmed" | "waitlisted" | null;
  my_booking_id: string | null;
}

export interface Room { id: string; name: string; description: string; area_m2: number | null; capacity: number; equipment: string[]; hourly_price_cents: number | null; active: boolean; sort: number }
export interface Instructor { id: string; name: string; bio: string; styles: string[]; photo_path: string | null; active: boolean; sort: number }
export interface ClassType { id: string; name: string; slug: string; category: string; level: string; description: string; duration_min: number; color: string; image_path: string | null; active: boolean }
export interface Plan { id: string; name: string; kind: "single" | "pack" | "unlimited"; visits: number | null; validity_days: number; price_cents: number; description: string; highlight: boolean; active: boolean; sort: number }
export interface GalleryItem { id: string; kind: "image" | "video"; storage_path: string; alt: string; category: string; width: number | null; height: number | null; published: boolean; sort: number }
export interface EventItem {
  id: string; title: string; slug: string; description: string; image_path: string | null; price_cents: number | null;
  session_id: string | null; starts_at: string | null; ends_at: string | null; capacity: number | null; session_status: string | null;
  confirmed: number; waitlisted: number; room_name: string | null; instructor_name: string | null;
}

export interface Catalog {
  rooms: Room[];
  instructors: Instructor[];
  classTypes: ClassType[];
  plans: Plan[];
  gallery: GalleryItem[];
  events: EventItem[];
  generated_at?: string;
}

export const EMPTY_CATALOG: Catalog = { rooms: [], instructors: [], classTypes: [], plans: [], gallery: [], events: [] };

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: "customer" | "admin";
  created_at: string;
  recovery_codes_left: number;
}

export interface MyBooking {
  id: string; status: string; session_id: string; starts_at: string; ends_at: string; title: string; room_name: string;
  instructor_name: string | null; session_status: string; membership_name: string | null; position: number | null;
}

export interface MembershipView {
  id: string; user_id?: string; plan_id: string; plan_name: string; kind: Plan["kind"];
  status: "requested" | "active" | "expired" | "cancelled";
  visits_total: number | null; visits_used: number; price_cents: number; starts_on: string | null; ends_on: string | null;
  created_at: string; user_name?: string; user_email?: string;
}

export interface Device { id: string; created_at: string; last_seen_at: string; user_agent: string | null; ip: string | null; aal: string; current: boolean }

/** Result of a form action in the browser (same shape the forms already use). */
export interface FormState {
  ok: boolean;
  message: string;
  field?: string;
  values?: Record<string, string>;
  /** Where to go after success (the form navigates). */
  redirect?: string;
  at?: number;
}
