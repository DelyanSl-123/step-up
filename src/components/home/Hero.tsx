import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { PhotoTile } from "@/components/ui/PhotoTile";
import { Tilt } from "@/components/ui/Reveal";
import { Logo } from "@/components/site/Logo";
import { HeroHeadline } from "./HeroHeadline";

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden rounded-b-[var(--radius-xl)] bg-lavender-400 pb-20 md:pb-28">
      <div aria-hidden="true" className="absolute -top-40 -right-24 size-[420px] rounded-full bg-lavender-300/70" />
      <div aria-hidden="true" className="absolute -bottom-24 -left-28 size-[300px] rounded-full bg-mint-500" />
      <svg aria-hidden="true" className="absolute bottom-8 left-1/2 hidden w-56 text-mint-300 md:block" viewBox="0 0 220 40" fill="none">
        <path d="M2 20c18-24 36 24 54 0s36 24 54 0 36 24 54 0 36 24 54 0" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      </svg>

      <div className="container-x relative grid items-center gap-8 pt-2 lg:grid-cols-[1fr_300px] lg:gap-6">
        <div className="relative overflow-hidden rounded-[var(--radius-lg)] bg-[linear-gradient(160deg,#3b2a7a_0%,#6a5fc8_55%,#2a1f5c_100%)] p-6 shadow-pop md:p-12">
          <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_70%_30%,rgb(145_142_228/0.55),transparent_55%)]" />
          <div className="relative">
            <Logo size="lg" href={null} />
            <div className="mt-6 flex flex-wrap items-center gap-4 md:mt-2 md:ml-[38%]">
              <Link href="/galeriya#video" className="group grid size-20 place-items-center rounded-full bg-white text-plum-900 shadow-pop transition hover:scale-105 md:size-24" aria-label="Гледай 30 секунди от студиото">
                <Icon name="play" size={30} />
              </Link>
              <span className="rounded-full bg-plum-900/80 px-4 py-2 text-xs font-bold tracking-[0.15em] text-mint-300 uppercase">Гледай 30 сек. от студиото</span>
            </div>
            <HeroHeadline />
            <div className="mt-8 flex flex-wrap items-center gap-3 md:justify-end">
              <Link href="/grafik" className="btn-primary">
                Запази час <Icon name="arrow" size={18} />
              </Link>
              <Link href="/tseni" className="btn btn-ghost text-white hover:bg-white/10">
                Виж цените
              </Link>
            </div>
          </div>
        </div>

        <div className="relative hidden h-[560px] lg:block" aria-hidden="true">
          <div className="absolute -top-2 right-6 z-10 grid size-40 animate-spin-slow place-items-center">
            <svg viewBox="0 0 100 100" className="absolute inset-0 text-mint-500"><path fill="currentColor" d="M50 0l8 14 15-7 2 16 16 1-6 15 14 9-12 11 9 13-15 5 2 16-16-2-5 15-13-9-11 12-9-14-15 6-1-16-16-2 7-15-14-8 12-11-9-13 15-6-2-16 16 2 5-15 13 9z" /></svg>
          </div>
          <p className="absolute top-12 right-14 z-20 w-24 rotate-12 text-center font-display text-[11px] leading-tight font-bold text-plum-900 uppercase">Първият клас безплатно</p>
          <Tilt rotate={6} className="absolute top-8 right-0 w-[260px]">
            <PhotoTile tone="green" label="Зумба" className="aspect-[4/5] rounded-[var(--radius-md)] border-[6px] border-white shadow-pop" />
          </Tilt>
          <Tilt rotate={-7} className="absolute top-[280px] right-10 w-[230px]">
            <PhotoTile tone="lavender" label="Йога / стречинг" className="aspect-[4/5] rounded-[var(--radius-md)] border-[6px] border-white shadow-pop" />
          </Tilt>
        </div>
      </div>
    </section>
  );
}
