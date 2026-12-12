import { DeleteButton, EntityForm, type FieldDef } from "@/components/admin/EntityEditor";
import { GALLERY_CATEGORIES, GalleryUpload } from "@/components/admin/GalleryUpload";
import { AdminHead, Empty } from "@/components/admin/ui";
import { listGallery } from "@/lib/catalog";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Галерия" };

const FIELDS: FieldDef[] = [
  { name: "alt", label: "Описание", type: "text", required: true, maxLength: 200 },
  { name: "category", label: "Категория", type: "select", options: GALLERY_CATEGORIES },
  { name: "sort", label: "Подредба", type: "number", min: -1000, max: 1000 },
  { name: "published", label: "Публикувано", type: "checkbox" },
];

export default async function GalleryAdmin() {
  await requireAdmin("/admin/galeriya");
  const items = await listGallery(db(), { onlyPublished: false, limit: 500 });
  return (
    <>
      <AdminHead title="Галерия" intro="Снимки и кратки видеа за галерията и началната страница. Файловете се проверяват по съдържание, не по име." />
      <section className="card mb-8" aria-labelledby="up"><h2 id="up" className="mb-4 text-lg font-bold">Качи нов файл</h2><GalleryUpload /></section>
      {items.length === 0 ? <Empty>Галерията е празна. Качете първите снимки от студиото.</Empty> : (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {items.map((g) => (
            <li key={g.id} className="card grid gap-4 p-4">
              <div className="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-sm)] bg-lavender-100">
                {g.kind === "video"
                  ? <video src={g.url} className="size-full object-cover" muted playsInline controls preload="metadata" aria-label={g.alt} />
                  // eslint-disable-next-line @next/next/no-img-element
                  : <img src={g.url} alt={g.alt} className="size-full object-cover" loading="lazy" />}
                {!g.published && <span className="chip absolute top-2 left-2 bg-white text-muted">Скрита</span>}
              </div>
              <EntityForm entity="gallery_items" row={g as unknown as Record<string, unknown>} fields={FIELDS} />
              <DeleteButton entity="gallery_items" id={g.id} what={g.alt} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
