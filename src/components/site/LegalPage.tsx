import type { ReactNode } from "react";
import { PageHero } from "./PageHero";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <>
      <PageHero title={title} intro={`Последна промяна: ${updated}`} />
      <article className="container-x max-w-3xl py-14 md:py-20 [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-2xl [&_h2]:font-bold [&_li]:mt-1.5 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6">
        <p className="rounded-[var(--radius-sm)] bg-warn-bg p-4 text-sm">Чернова – текстът трябва да бъде прегледан от юрист и допълнен с данните на фирмата (наименование, ЕИК, адрес) преди пускане.</p>
        {children}
      </article>
    </>
  );
}
