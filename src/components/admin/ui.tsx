import Link from "next/link";
import type { ReactNode } from "react";

export function AdminHead({ title, intro, actions }: { title: string; intro?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[32px] leading-tight font-bold text-plum-900 md:text-[40px]">{title}</h1>
        {intro && <p className="mt-2 max-w-2xl text-muted">{intro}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Stat({ label, value, note, tone = "white", href }: { label: string; value: ReactNode; note?: ReactNode; tone?: "white" | "mint" | "lavender" | "plum"; href?: string }) {
  const tones = { white: "bg-white", mint: "bg-mint-100", lavender: "bg-lavender-100", plum: "bg-plum-900 text-white" };
  const body = (
    <>
      <p className={`text-sm font-semibold ${tone === "plum" ? "text-lavender-200" : "text-muted"}`}>{label}</p>
      <p className="mt-1 font-display text-[34px] leading-none font-bold">{value}</p>
      {note && <p className={`mt-2 text-sm ${tone === "plum" ? "text-lavender-200" : "text-muted"}`}>{note}</p>}
    </>
  );
  const cls = `block rounded-[var(--radius-md)] p-5 shadow-card ${tones[tone]}`;
  return href ? <Link href={href} className={`${cls} transition hover:-translate-y-0.5 hover:shadow-pop`}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-[var(--radius-md)] border-2 border-dashed border-lavender-200 p-8 text-center text-muted">{children}</p>;
}

export function Pager({ page, total, pageSize, href }: { page: number; total: number; pageSize: number; href: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label="Страници" className="mt-6 flex items-center justify-between gap-3">
      {page > 1 ? <Link className="btn-outline btn-sm" href={href(page - 1)} rel="prev">← Предишна</Link> : <span />}
      <span className="text-sm text-muted">Страница {page} от {pages} · {total} записа</span>
      {page < pages ? <Link className="btn-outline btn-sm" href={href(page + 1)} rel="next">Следваща →</Link> : <span />}
    </nav>
  );
}

export const STATUS_LABEL: Record<string, [string, string]> = {
  confirmed: ["Записан/а", "bg-mint-100 text-mint-900"],
  waitlisted: ["Чакащ/а", "bg-lavender-100 text-plum-800"],
  cancelled: ["Отказана", "bg-danger-bg text-danger"],
  attended: ["Дошъл/а", "bg-mint-500 text-plum-900"],
  no_show: ["Не дойде", "bg-warn-bg text-ink"],
  requested: ["Заявена", "bg-warn-bg text-ink"],
  active: ["Активна", "bg-mint-100 text-mint-900"],
  expired: ["Изтекла", "bg-lavender-100 text-muted"],
  scheduled: ["Предстои", "bg-mint-100 text-mint-900"],
};

export function StatusChip({ status }: { status: string }) {
  const [label, cls] = STATUS_LABEL[status] ?? [status, "bg-lavender-100"];
  return <span className={`chip ${cls}`}>{label}</span>;
}

/* ---------- form controls with explicit ids (many forms share a page) ---------- */

type Base = { id: string; name: string; label: string; hint?: string };

export function AInput({ id, name, label, hint, ...rest }: Base & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <input id={id} name={name} className="field-input" aria-describedby={hint ? `${id}-hint` : undefined} {...rest} />
      {hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
    </div>
  );
}

export function ATextarea({ id, name, label, hint, ...rest }: Base & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <div className="md:col-span-2">
      <label htmlFor={id} className="field-label">{label}</label>
      <textarea id={id} name={name} className="field-input min-h-28 py-3" aria-describedby={hint ? `${id}-hint` : undefined} {...rest} />
      {hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
    </div>
  );
}

export function ASelect({ id, name, label, hint, options, ...rest }: Base & { options: readonly (readonly [string, string])[] } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <select id={id} name={name} className="field-input" aria-describedby={hint ? `${id}-hint` : undefined} {...rest}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
    </div>
  );
}

export function ACheck({ id, name, label, defaultChecked }: { id: string; name: string; label: string; defaultChecked?: boolean }) {
  return (
    <label htmlFor={id} className="flex min-h-11 items-center gap-3 font-semibold">
      <input id={id} name={name} type="checkbox" defaultChecked={defaultChecked} className="size-5 accent-plum-800" />
      {label}
    </label>
  );
}

export function centsToEur(c: unknown): string {
  return typeof c === "number" ? (c / 100).toFixed(2).replace(/\.00$/, "") : "";
}
