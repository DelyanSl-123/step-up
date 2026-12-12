import type { ReactNode } from "react";

/** Lavender band under the header, continuing the home hero's look on inner pages. */
export function PageHero({ eyebrow, title, intro, children }: { eyebrow?: string; title: string; intro?: string; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden rounded-b-[var(--radius-xl)] bg-lavender-400 pb-14 md:pb-20">
      <div aria-hidden="true" className="absolute -top-24 -right-20 size-72 rounded-full bg-lavender-300/60" />
      <div aria-hidden="true" className="absolute -bottom-16 -left-16 size-56 rounded-full bg-mint-500" />
      <div className="container-x relative pt-6 md:pt-10">
        {eyebrow && <p className="eyebrow mb-3 text-plum-900">{eyebrow}</p>}
        <h1 className="max-w-4xl text-[40px] font-bold text-plum-900 md:text-[64px]">{title}</h1>
        {intro && <p className="mt-4 max-w-2xl text-lg font-medium text-plum-900">{intro}</p>}
        {children}
      </div>
    </section>
  );
}
