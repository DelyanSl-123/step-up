import { describe, expect, it } from "vitest";
import { parseEntity, slugify } from "@/lib/admin/entities";
import { sniffMedia } from "@/lib/admin/media";
import { csvCell } from "@/lib/csv";
import { addDays, fmtEur, isIsoDay, sofiaDay, weekStart } from "@/lib/format";

describe("dates in Europe/Sofia", () => {
  it("weekStart is Monday", () => {
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // Sunday
    expect(weekStart("2026-12-14")).toBe("2026-12-14"); // Monday
  });
  it("addDays crosses months and the DST change", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
  });
  it("sofiaDay uses Sofia time, not UTC", () => {
    expect(sofiaDay(new Date("2026-12-11T22:30:00Z"))).toBe("2026-12-12");
  });
  it.each(["2026-02-30", "2026-13-01", "26-12-01", "", "2026-12-1"])("rejects %s", (d) => expect(isIsoDay(d)).toBe(false));
  it("formats euro", () => expect(fmtEur(6500)).toMatch(/65.*€/));
});

describe("upload sniffing (content, not file name)", () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(32).fill(0)]);
  it("recognises JPEG and PNG", () => {
    expect(sniffMedia(bytes(0xff, 0xd8, 0xff, 0xe0))?.mime).toBe("image/jpeg");
    expect(sniffMedia(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.mime).toBe("image/png");
  });
  it("refuses HTML/SVG/scripts dressed as images", () => {
    expect(sniffMedia(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffMedia(new TextEncoder().encode("<!doctype html><script>"))).toBeNull();
    expect(sniffMedia(new Uint8Array(0))).toBeNull();
  });
});

describe("admin validation", () => {
  it("slugify transliterates Bulgarian", () => {
    expect(slugify("Латино парти")).toBe("latino-parti");
    expect(slugify("Щастие и жар!")).toBe("shtastie-i-zhar");
    expect(slugify("!!!")).toBe("item");
  });
  it("rooms: capacity boundaries 1..500", () => {
    const base = { name: "Зала", capacity: "1" };
    expect(parseEntity("rooms", base, true).ok).toBe(true);
    expect(parseEntity("rooms", { ...base, capacity: "500" }, true).ok).toBe(true);
    expect(parseEntity("rooms", { ...base, capacity: "0" }, true).ok).toBe(false);
    expect(parseEntity("rooms", { ...base, capacity: "501" }, true).ok).toBe(false);
    expect(parseEntity("rooms", { ...base, capacity: "abc" }, true).ok).toBe(false);
    expect(parseEntity("rooms", { ...base, capacity: "2.5" }, true).ok).toBe(false);
  });
  it("euro input with comma becomes cents; negative refused", () => {
    const r = parseEntity("plans", { name: "Карта", kind: "pack", visits: "8", validity_days: "30", price_cents: "65,50" }, true);
    expect(r.ok && r.data.price_cents).toBe(6550);
    expect(parseEntity("plans", { name: "Карта", kind: "pack", visits: "8", validity_days: "30", price_cents: "-1" }, true).ok).toBe(false);
  });
  it("plans: unlimited has no visits, single is exactly 1", () => {
    expect(parseEntity("plans", { name: "Безлимит", kind: "unlimited", visits: "", validity_days: "30", price_cents: "89" }, true).ok).toBe(true);
    expect(parseEntity("plans", { name: "Безлимит", kind: "unlimited", visits: "5", validity_days: "30", price_cents: "89" }, true).ok).toBe(false);
    expect(parseEntity("plans", { name: "Едно", kind: "single", visits: "2", validity_days: "30", price_cents: "12" }, true).ok).toBe(false);
  });
  it("names: too short, too long, whitespace only; enum values", () => {
    expect(parseEntity("instructors", { name: "А" }, true).ok).toBe(false);
    expect(parseEntity("instructors", { name: "   " }, true).ok).toBe(false);
    expect(parseEntity("instructors", { name: "Я".repeat(81) }, true).ok).toBe(false);
    expect(parseEntity("class_types", { name: "Йога", category: "hacking", level: "all", duration_min: "60", color: "green" }, true).ok).toBe(false);
  });
  it("a new row gets a slug from its title; an edit keeps the stored one", () => {
    const created = parseEntity("events", { title: "Латино парти", slug: "" }, true);
    expect(created.ok && created.data.slug).toBe("latino-parti");
    const edited = parseEntity("events", { title: "Латино парти", slug: "" }, false);
    expect(edited.ok && "slug" in edited.data).toBe(false);
  });
  it("slug must be latin; empty means auto", () => {
    expect(parseEntity("events", { title: "Парти", slug: "" }, true).ok).toBe(true);
    expect(parseEntity("events", { title: "Парти", slug: "парти" }, true).ok).toBe(false);
    expect(parseEntity("events", { title: "Парти", slug: "../etc" }, true).ok).toBe(false);
  });
  it("first validation message is Bulgarian and names the field", () => {
    const r = parseEntity("rooms", { name: "Зала", capacity: "0" }, true);
    expect(!r.ok && r.field).toBe("capacity");
    expect(!r.ok && r.message).toMatch(/Места/);
  });
});

describe("CSV export", () => {
  it("quotes separators and stops formula injection", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+359")).toBe("'+359");
    expect(csvCell(null)).toBe("");
  });
});
