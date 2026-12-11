import Link from "next/link";
import { messageHandledAction } from "@/app/actions/admin";
import { AdminHead, Empty } from "@/components/admin/ui";
import { ActionButton } from "@/components/ui/ActionButton";
import { listMessages } from "@/lib/admin/queries";
import { TOPICS } from "@/lib/contact";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Съобщения" };

export default async function MessagesAdmin({ searchParams }: { searchParams: Promise<{ arhiv?: string }> }) {
  await requireAdmin("/admin/saobshteniya");
  const archive = (await searchParams).arhiv === "1";
  const rows = await listMessages(db(), !archive);
  return (
    <>
      <AdminHead title="Съобщения" intro="Запитвания от формата за контакт. Отговорете по имейл или телефон и отбележете като обработено." />
      <nav aria-label="Списък" className="mb-6 flex gap-2">
        <Link href="/admin/saobshteniya" aria-current={!archive ? "page" : undefined} className={`chip min-h-11 px-4 ${!archive ? "bg-plum-900 text-white" : "bg-lavender-100 text-plum-900"}`}>Нови</Link>
        <Link href="?arhiv=1" aria-current={archive ? "page" : undefined} className={`chip min-h-11 px-4 ${archive ? "bg-plum-900 text-white" : "bg-lavender-100 text-plum-900"}`}>Обработени</Link>
      </nav>
      {rows.length === 0 ? <Empty>{archive ? "Няма обработени съобщения." : "Няма нови съобщения. 🎉"}</Empty> : (
        <ul className="grid gap-4">
          {rows.map((m) => (
            <li key={m.id} className="card">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-plum-900">{m.name} <span className="chip ml-1 bg-lavender-100 text-plum-800">{TOPICS[m.topic] ?? m.topic}</span></p>
                  <p className="text-sm text-muted">
                    <a className="underline" href={`mailto:${m.email}`}>{m.email}</a>{m.phone && <> · <a className="underline" href={`tel:${m.phone.replace(/\s/g, "")}`}>{m.phone}</a></>} · {fmtDateTime(m.created_at)}
                  </p>
                </div>
                <ActionButton action={messageHandledAction} fields={{ id: m.id, handled: archive ? "0" : "1" }} label={archive ? "Върни в нови" : "Обработено ✓"} className={archive ? "btn-ghost btn-sm" : "btn-primary btn-sm"} />
              </div>
              <p className="whitespace-pre-line">{m.message}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
