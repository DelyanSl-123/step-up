"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PageHero } from "@/components/site/PageHero";
import { GalleryGrid } from "@/components/site/GalleryGrid";
import { Icon } from "@/components/ui/Icon";
import { PhotoTile, type Tone } from "@/components/ui/PhotoTile";
import { mediaUrl } from "@/lib/config";
import { useCatalog } from "@/lib/live";
import { STUDIO } from "@/lib/studio";
import type { Catalog } from "@/lib/types";

const CATS = [["", "Всички"], ["dance", "Танци"], ["fitness", "Фитнес"], ["kids", "Деца"], ["events", "Събития"], ["studio", "Студиото"]] as const;

export function GalleryView({ initial }: { initial: Catalog }) {
  const kategoriya = useSearchParams().get("kategoriya");
  const category = CATS.some(([k]) => k && k === kategoriya) ? kategoriya! : null;
  const { gallery } = useCatalog(initial);
  const items = gallery
    .filter((g) => !category || g.category === category)
    .map((g) => ({ ...g, url: mediaUrl(g.storage_path) ?? "" }))
    .filter((g) => g.url);
  const photos = items.filter((i) => i.kind === "image");
  const video = items.find((i) => i.kind === "video");
  const tones: Tone[] = ["purple", "green", "lavender", "mint", "dark"];

  return (
    <>
      <PageHero eyebrow="#stepupwithplamy" title="Галерия" intro="Моменти от залата, сцената и купоните. Виж ни в движение." />
      <div className="container-x py-14 md:py-20">
        <section id="video" aria-labelledby="video-title" className="mb-14 scroll-mt-6">
          <h2 id="video-title" className="sr-only">Видео от студиото</h2>
          {video ? (
            <video controls preload="none" className="aspect-video w-full rounded-[var(--radius-lg)] bg-plum-900 shadow-pop" aria-label={video.alt}>
              <source src={video.url} type="video/mp4" />
            </video>
          ) : (
            <PhotoTile tone="purple" showLabel={false} className="grid aspect-video place-items-center rounded-[var(--radius-lg)] shadow-pop">
              <span className="relative flex flex-col items-center gap-4 p-6 text-center text-white">
                <span className="grid size-20 place-items-center rounded-full bg-white text-plum-900"><Icon name="play" size={28} /></span>
                <span className="font-display text-xl font-bold">Видеото от студиото идва скоро</span>
                <a href={STUDIO.social[0].href} target="_blank" rel="noopener noreferrer" className="btn-primary btn-sm">Междувременно – Instagram</a>
              </span>
            </PhotoTile>
          )}
        </section>

        <nav aria-label="Категории снимки" className="-mx-5 mb-8 overflow-x-auto px-5 md:mx-0 md:px-0">
          <ul className="flex gap-2">
            {CATS.map(([k, l]) => {
              const active = (k || null) === category;
              return (
                <li key={k}>
                  <Link href={k ? `/galeriya/?kategoriya=${k}` : "/galeriya/"} scroll={false} aria-current={active ? "true" : undefined} className={`chip whitespace-nowrap py-2.5 text-[13px] ${active ? "bg-plum-800 text-white" : "bg-lavender-100 text-plum-800 hover:bg-lavender-200"}`}>{l}</Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {photos.length ? (
          <GalleryGrid items={photos.map((p) => ({ id: p.id, url: p.url, alt: p.alt }))} />
        ) : (
          <>
            <p className="mb-6 text-muted">Снимките от студиото предстоят. Ето как ще изглежда галерията:</p>
            <ul className="columns-2 gap-4 md:columns-3 [&>li]:mb-4">
              {Array.from({ length: 9 }, (_, i) => (
                <li key={i} className="break-inside-avoid">
                  <PhotoTile tone={tones[i % tones.length]} label="Снимка" className={`rounded-[var(--radius-md)] ${["aspect-[4/5]", "aspect-square", "aspect-[3/4]"][i % 3]}`} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
}
