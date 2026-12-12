"use client";
import { DeleteButton, EntityForm, type FieldDef } from "@/components/admin/EntityEditor";
import { GALLERY_CATEGORIES, GalleryUpload } from "@/components/admin/GalleryUpload";
import { Load } from "@/components/admin/data";
import { AdminHead, Empty } from "@/components/admin/ui";
import { mediaUrl } from "@/lib/config";
import { useAdminList } from "./Catalog";

const FIELDS: FieldDef[] = [
  { name: "alt", label: "Описание", type: "text", required: true, maxLength: 200 },
  { name: "category", label: "Категория", type: "select", options: GALLERY_CATEGORIES },
  { name: "sort", label: "Подредба", type: "number", min: -1000, max: 1000 },
  { name: "published", label: "Публикувано", type: "checkbox" },
];

export function GalleryAdminView() {
  const r = useAdminList("gallery_items");
  return (
    <>
      <AdminHead title="Галерия" intro="Снимки и кратки видеа за галерията и началната страница. Файловете се проверяват по съдържание, не по име." />
      <section className="card mb-8" aria-labelledby="up"><h2 id="up" className="mb-4 text-lg font-bold">Качи нов файл</h2><GalleryUpload /></section>
      <Load state={r}>
        {(items) => items.length === 0 ? <Empty>Галерията е празна. Качете първите снимки от студиото.</Empty> : (
          <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {items.map((g) => {
              const url = mediaUrl(String(g.storage_path)) ?? "";
              const alt = String(g.alt);
              return (
                <li key={String(g.id)} className="card grid gap-4 p-4">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-sm)] bg-lavender-100">
                    {g.kind === "video"
                      ? <video src={url} className="size-full object-cover" muted playsInline controls preload="metadata" aria-label={alt} />
                      // eslint-disable-next-line @next/next/no-img-element
                      : <img src={url} alt={alt} className="size-full object-cover" loading="lazy" />}
                    {!g.published && <span className="chip absolute top-2 left-2 bg-white text-muted">Скрита</span>}
                  </div>
                  <EntityForm entity="gallery_items" row={g} fields={FIELDS} />
                  <DeleteButton entity="gallery_items" id={String(g.id)} what={alt} />
                </li>
              );
            })}
          </ul>
        )}
      </Load>
    </>
  );
}
