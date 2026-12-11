import type { ReactNode } from "react";
import { PhotoTile } from "@/components/ui/PhotoTile";

export function AuthShell({ title, intro, children, aside }: { title: string; intro?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="bg-lavender-400 pb-16">
      <div className="container-x grid items-start gap-8 pt-4 lg:grid-cols-[1fr_440px]">
        <section className="card order-1 p-6 md:p-10 lg:order-2">
          <h1 className="text-[32px] font-bold">{title}</h1>
          {intro && <div className="mt-2 mb-6 text-muted">{intro}</div>}
          {children}
        </section>
        <div className="order-2 hidden lg:order-1 lg:block">
          <PhotoTile tone="purple" label="Снимка: усмихнати танцьори" className="aspect-[5/4] rounded-[var(--radius-lg)] shadow-pop">
            <div className="absolute inset-x-8 bottom-8 font-display text-4xl font-bold text-white">{aside ?? <>Ела такъв,<br /><span className="text-mint-300">какъвто си.</span></>}</div>
          </PhotoTile>
        </div>
      </div>
    </div>
  );
}
