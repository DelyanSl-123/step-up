"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ActionButton } from "@/components/ui/ActionButton";
import { PhotoTile, type Tone } from "@/components/ui/PhotoTile";
import { bookAction } from "@/lib/actions/booking";
import { useAuth } from "@/lib/auth";
import { CATEGORY_LABEL, fmtDayShort, fmtTime } from "@/lib/format";
import type { SessionView } from "@/lib/types";

export function toneFor(color: string | null | undefined): Tone {
  const known: Tone[] = ["lavender", "green", "purple", "mint"];
  return known.includes(color as Tone) ? (color as Tone) : "purple";
}

export function spotsText(s: Pick<SessionView, "capacity" | "confirmed" | "waitlisted">): string {
  const left = s.capacity - s.confirmed;
  if (left <= 0) return s.waitlisted > 0 ? `Пълен · ${s.waitlisted} чакащи` : "Пълен · запиши се в чакащи";
  if (left === 1) return "Остава 1 място";
  return `Остават ${left} места`;
}

/** "Now" that moves on every minute, so a class shows as started without a reload. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function BookControl({ s, compact = false }: { s: SessionView; compact?: boolean }) {
  const { status } = useAuth();
  const path = usePathname();
  const now = useNow();
  const full = s.capacity - s.confirmed <= 0;
  const cls = compact ? "btn-sm" : "";
  if (s.my_status === "confirmed") return <span className={`chip bg-mint-100 text-mint-900 ${compact ? "" : "py-2"}`}>✓ Записан/а</span>;
  if (s.my_status === "waitlisted") return <span className="chip bg-lavender-100 text-plum-800">В чакащи</span>;
  if (new Date(s.ends_at).getTime() <= now) return <span className="chip bg-lavender-100 text-muted">Приключил</span>;
  if (new Date(s.starts_at).getTime() <= now) return <span className="chip bg-lavender-100 text-muted">Започнал</span>;
  if (status !== "user") {
    return (
      <Link href={`/vhod/?next=${encodeURIComponent(path)}`} className={`${full ? "btn-outline" : "btn-primary"} ${cls}`} aria-label={`${full ? "Чакай" : "Запиши се"}: ${s.title} в ${fmtTime(s.starts_at)}`}>
        {full ? "Чакай" : "Запиши"}
      </Link>
    );
  }
  return (
    <ActionButton
      action={bookAction}
      fields={{ sessionId: s.id }}
      label={full ? "Чакай" : "Запиши"}
      pendingLabel="Записване…"
      className={`${full ? "btn-outline" : "btn-primary"} ${cls}`}
    />
  );
}

/** Tall photo card from "Днес в студиото". */
export function SessionCard({ s, showDay = false }: { s: SessionView; showDay?: boolean }) {
  return (
    <article className="group flex flex-col gap-3" aria-label={`${s.title}, ${fmtTime(s.starts_at)}`}>
      <PhotoTile tone={toneFor(s.color)} label={`Снимка: ${s.title}`} className="aspect-[4/5] rounded-[var(--radius-md)] shadow-card transition duration-300 group-hover:-translate-y-1.5 group-hover:shadow-pop">
        <span className="absolute top-3 left-3 rounded-full bg-white px-3 py-1.5 font-display text-sm font-bold text-plum-900">
          {showDay && <span className="mr-1 capitalize">{fmtDayShort(s.starts_at)}</span>}
          {fmtTime(s.starts_at)}
        </span>
        {s.category && (
          <span className="chip absolute bottom-3 left-3 bg-white/90 text-plum-900">{CATEGORY_LABEL[s.category] ?? (s.category === "events" ? "Събитие" : s.category)}</span>
        )}
      </PhotoTile>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-bold">{s.title}</h3>
          <p className={`text-sm font-medium ${s.capacity - s.confirmed <= 0 ? "text-muted" : "text-mint-800"}`}>{spotsText(s)}</p>
        </div>
        <BookControl s={s} compact />
      </div>
    </article>
  );
}
