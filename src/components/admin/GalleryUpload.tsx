"use client";
import { useState } from "react";
import { uploadGalleryAction } from "@/app/actions/admin";
import { StateForm } from "@/components/ui/StateForm";
import { ACheck, AInput, ASelect } from "./ui";

export const GALLERY_CATEGORIES = [["dance", "Танци"], ["fitness", "Фитнес"], ["kids", "Деца"], ["events", "Събития"], ["studio", "Студиото"]] as const;

/** Reads the picture's size in the browser so the gallery can reserve space (no layout jump). */
export function GalleryUpload() {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  return (
    <StateForm action={uploadGalleryAction} submitLabel="Качи" pendingLabel="Качване…" resetOnSuccess className="grid gap-4 md:grid-cols-2">
      <AInput
        id="up-file" name="file" label="Снимка или видео" type="file" required
        accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm"
        hint="Снимки до 5 MB, видео до 5,5 MB (за по-дълги видеа – YouTube/Instagram)."
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          setSize(null);
          if (!f || !f.type.startsWith("image/")) return;
          const url = URL.createObjectURL(f);
          const img = new Image();
          img.onload = () => { setSize({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(url); };
          img.src = url;
        }}
      />
      <AInput id="up-alt" name="alt" label="Описание (за незрящи и Google)" required minLength={3} maxLength={200} placeholder="напр. Групата по латино на сцената" />
      <ASelect id="up-cat" name="category" label="Категория" options={GALLERY_CATEGORIES} />
      <AInput id="up-sort" name="sort" label="Подредба" type="number" min={-1000} max={1000} defaultValue={0} />
      <input type="hidden" name="width" value={size?.w ?? ""} />
      <input type="hidden" name="height" value={size?.h ?? ""} />
      <ACheck id="up-pub" name="published" label="Публикувано" defaultChecked />
    </StateForm>
  );
}
