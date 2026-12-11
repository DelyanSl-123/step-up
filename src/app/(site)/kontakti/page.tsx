import type { Metadata } from "next";
import { ContactForm } from "@/components/forms/ContactForm";
import { MapEmbed } from "@/components/site/MapEmbed";
import { PageHero } from "@/components/site/PageHero";
import { Icon } from "@/components/ui/Icon";
import { TOPICS } from "@/lib/contact";
import { env } from "@/lib/env";
import { STUDIO } from "@/lib/studio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Контакти",
  description: "Адрес, телефон, работно време и форма за контакт на Step Up with Plamy.",
  alternates: { canonical: "/kontakti" },
};

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ tema?: string }> }) {
  const { tema } = await searchParams;
  const c = env();
  const initialTopic = tema && tema in TOPICS ? tema : "obshto";
  return (
    <>
      <PageHero eyebrow="Ела да се запознаем" title="Контакти" intro="Пиши ни за класове, персонални тренировки, наем на зала или рожден ден в студиото." />
      <div className="container-x grid gap-10 py-14 md:py-20 lg:grid-cols-[1fr_1.3fr]">
        <div className="space-y-5">
          <ul className="grid gap-4">
            <InfoCard icon="pin" title="Адрес">{STUDIO.address}</InfoCard>
            <InfoCard icon="phone" title="Телефон"><a className="underline-offset-4 hover:underline" href={`tel:${STUDIO.phoneHref}`}>{STUDIO.phone}</a></InfoCard>
            <InfoCard icon="mail" title="Имейл"><a className="underline-offset-4 hover:underline" href={`mailto:${STUDIO.email}`}>{STUDIO.email}</a></InfoCard>
            <InfoCard icon="clock" title="Работно време">
              {STUDIO.hours.map((h) => <span key={h.days} className="block">{h.days}: {h.time}</span>)}
            </InfoCard>
          </ul>
          {STUDIO.placeholder && <p className="text-xs text-muted">Адресът и телефонът са примерни – ще бъдат заменени с истинските.</p>}
          <MapEmbed query={STUDIO.mapQuery} />
        </div>
        <section aria-labelledby="form-title" className="card p-6 md:p-10">
          <h2 id="form-title" className="mb-6 text-[28px] font-bold">Пиши ни</h2>
          <ContactForm siteKey={c.turnstileSiteKey} fake={c.turnstileFake && !c.production} topics={TOPICS} initialTopic={initialTopic} />
        </section>
      </div>
    </>
  );
}

function InfoCard({ icon, title, children }: { icon: "pin" | "phone" | "mail" | "clock"; title: string; children: React.ReactNode }) {
  return (
    <li className="card flex items-start gap-4">
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-mint-100 text-mint-900"><Icon name={icon} size={22} /></span>
      <div>
        <h3 className="font-sans text-sm font-bold tracking-wider text-muted uppercase">{title}</h3>
        <p className="mt-1 font-semibold text-plum-900">{children}</p>
      </div>
    </li>
  );
}
