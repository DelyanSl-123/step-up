"use client";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";

/** Google Maps loads only after a click, so no third-party request happens without consent. */
export function MapEmbed({ query }: { query: string }) {
  const [show, setShow] = useState(false);
  const src = `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=15&output=embed`;
  return (
    <div className="overflow-hidden rounded-[var(--radius-md)] bg-lavender-200">
      {show ? (
        <iframe title="Карта до студиото" src={src} className="aspect-[4/3] w-full border-0" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <button type="button" onClick={() => setShow(true)} className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 bg-[linear-gradient(150deg,#d6d4f7,#86e5ac)] text-plum-900">
          <Icon name="pin" size={36} />
          <span className="btn-dark btn-sm">Покажи картата</span>
          <span className="max-w-xs px-4 text-xs">Картата се зарежда от Google Maps.</span>
        </button>
      )}
    </div>
  );
}
