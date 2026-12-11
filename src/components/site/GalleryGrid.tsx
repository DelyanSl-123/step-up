"use client";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";

type Item = { id: string; url: string; alt: string };

/** Masonry grid with an accessible lightbox (Esc closes, arrows move, focus returns). */
export function GalleryGrid({ items }: { items: Item[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => {
    dialog.current?.close();
    setOpen(null);
    opener.current?.focus();
  }, []);
  const move = useCallback((d: number) => setOpen((i) => (i === null ? i : (i + d + items.length) % items.length)), [items.length]);

  useEffect(() => {
    if (open !== null && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (open === null) return;
      if (e.key === "ArrowRight") move(1);
      if (e.key === "ArrowLeft") move(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, move]);

  return (
    <>
      <ul className="columns-2 gap-4 md:columns-3 [&>li]:mb-4">
        {items.map((it, i) => (
          <li key={it.id} className="break-inside-avoid">
            <button
              type="button"
              className="group block w-full overflow-hidden rounded-[var(--radius-md)] bg-lavender-200"
              onClick={(e) => {
                opener.current = e.currentTarget;
                setOpen(i);
              }}
              aria-label={`Отвори снимка: ${it.alt}`}
            >
              <Image src={it.url} alt={it.alt} width={600} height={750} sizes="(max-width: 768px) 50vw, 33vw" className="h-auto w-full transition duration-500 group-hover:scale-105" />
            </button>
          </li>
        ))}
      </ul>
      <dialog ref={dialog} onClose={() => setOpen(null)} onCancel={(e) => { e.preventDefault(); close(); }} className="m-auto max-h-[92dvh] w-[min(92vw,1100px)] overflow-visible bg-transparent p-0 backdrop:bg-plum-900/90" aria-label="Снимка от галерията">
        {open !== null && items[open] && (
          <figure className="relative">
            <Image src={items[open].url} alt={items[open].alt} width={1400} height={1000} sizes="92vw" className="max-h-[80dvh] w-full rounded-[var(--radius-md)] object-contain" />
            <figcaption className="mt-3 text-center text-white">{items[open].alt} <span className="text-lavender-300">({open + 1}/{items.length})</span></figcaption>
            <button type="button" onClick={close} className="absolute -top-3 -right-3 grid size-12 place-items-center rounded-full bg-white text-plum-900 shadow-pop" aria-label="Затвори"><Icon name="close" /></button>
            {items.length > 1 && (
              <>
                <button type="button" onClick={() => move(-1)} className="absolute top-1/2 left-2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-plum-900" aria-label="Предишна снимка"><Icon name="arrow" className="rotate-180" /></button>
                <button type="button" onClick={() => move(1)} className="absolute top-1/2 right-2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-plum-900" aria-label="Следваща снимка"><Icon name="arrow" /></button>
              </>
            )}
          </figure>
        )}
      </dialog>
    </>
  );
}
