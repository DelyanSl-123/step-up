import type { Metadata } from "next";
import Link from "next/link";
import { requestMembershipAction } from "@/app/actions/booking";
import { PageHero } from "@/components/site/PageHero";
import { ActionButton } from "@/components/ui/ActionButton";
import { Icon } from "@/components/ui/Icon";
import { Reveal } from "@/components/ui/Reveal";
import { listPlans } from "@/lib/booking/memberships";
import { db } from "@/lib/db";
import { fmtEur } from "@/lib/format";
import { currentUser } from "@/lib/request";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Цени и карти",
  description: "Единично посещение, карти за 8 и 12 посещения и неограничен месец. Първият клас е безплатен.",
  alternates: { canonical: "/tseni" },
};

const FAQ = [
  ["Как плащам?", "На рецепцията в студиото, в брой или с карта. Заяви картата онлайн и я активираме веднага щом платиш."],
  ["Какво става, ако не мога да дойда?", "Откажи резервацията от профила си поне 12 часа преди началото и посещението се връща в картата."],
  ["Първият клас наистина ли е безплатен?", "Да – първото ти посещение на групов клас е подарък от нас."],
  ["Мога ли да ползвам картата за събития?", "Картите важат за редовните групови класове. Цената на събитията е посочена отделно."],
];

export default async function PricingPage() {
  const [plans, user] = await Promise.all([listPlans(db()), currentUser()]);
  return (
    <>
      <PageHero eyebrow="Без скрити такси" title="Цени и карти" intro="Плащаш на място в студиото. Заяви карта онлайн – активираме я при плащане." />
      <div className="container-x py-14 md:py-20">
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {plans.map((p, i) => (
            <li key={p.id}>
              <Reveal className="h-full">
                <article className={`relative flex h-full flex-col rounded-[var(--radius-lg)] p-7 shadow-card ${p.highlight ? "bg-plum-900 text-white" : "bg-white"}`}>
                  {p.highlight && <span className="chip absolute -top-3 left-7 bg-mint-500 text-plum-900">Най-избирана</span>}
                  <h2 className={`text-xl font-bold ${p.highlight ? "text-white" : ""}`}>{p.name}</h2>
                  <p className={`mt-4 font-display text-5xl font-bold ${p.highlight ? "text-mint-300" : "text-plum-900"}`}>{fmtEur(p.price_cents)}</p>
                  <p className={`mt-1 text-sm ${p.highlight ? "text-lavender-200" : "text-muted"}`}>
                    {p.kind === "unlimited" ? "неограничени посещения" : `${p.visits} ${p.visits === 1 ? "посещение" : "посещения"}`} · {p.validity_days} дни
                  </p>
                  {p.kind === "pack" && p.visits && <p className={`mt-1 text-sm font-semibold ${p.highlight ? "text-mint-300" : "text-mint-700"}`}>{fmtEur(Math.round(p.price_cents / p.visits))} на посещение</p>}
                  <p className={`mt-5 flex-1 ${p.highlight ? "text-lavender-100" : "text-muted"}`}>{p.description}</p>
                  <div className="mt-6">
                    {user ? (
                      <ActionButton action={requestMembershipAction} fields={{ planId: p.id }} label="Заяви" pendingLabel="Изпращане…" className={p.highlight ? "btn-primary w-full" : "btn-dark w-full"} messageClassName={p.highlight ? "text-mint-300!" : ""} />
                    ) : (
                      <Link href="/vhod?next=/tseni" className={p.highlight ? "btn-primary w-full" : "btn-dark w-full"}>Заяви</Link>
                    )}
                  </div>
                  <span className="sr-only">{i + 1} от {plans.length}</span>
                </article>
              </Reveal>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-muted">Цените са в евро и включват ДДС. Сумите на сайта са примерни, докато студиото не ги потвърди.</p>

        <section aria-labelledby="faq-title" className="mt-20 grid gap-10 md:grid-cols-[1fr_1.4fr]">
          <div>
            <h2 id="faq-title" className="text-[32px] font-bold md:text-[40px]">Често задавани въпроси</h2>
            <Link href="/kontakti" className="btn-outline mt-6">Друг въпрос? Пиши ни <Icon name="arrow" size={16} /></Link>
          </div>
          <div className="space-y-3">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group card open:shadow-card">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 font-display text-lg font-bold text-plum-900">
                  {q}
                  <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-lavender-100 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-muted">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
