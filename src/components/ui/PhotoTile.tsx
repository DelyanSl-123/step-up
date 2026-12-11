import Image from "next/image";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

export type Tone = "lavender" | "green" | "purple" | "mint" | "dark";

export const TONES: Record<Tone, string> = {
  lavender: "bg-[linear-gradient(150deg,#d6d4f7_0%,#b5b2ee_45%,#918ee4_100%)]",
  green: "bg-[linear-gradient(150deg,#2dc86f_0%,#86e5ac_55%,#d2f7e0_100%)]",
  purple: "bg-[linear-gradient(160deg,#3b2a7a_0%,#6a5fc8_60%,#918ee4_100%)]",
  mint: "bg-[linear-gradient(150deg,#86e5ac_0%,#b5b2ee_100%)]",
  dark: "bg-[linear-gradient(160deg,#211848_0%,#13884a_120%)]",
};

/**
 * A photo slot. With `src` it shows the real image; without, a branded gradient
 * placeholder that clearly says which photo belongs here (no stock photos invented).
 */
export function PhotoTile({
  tone = "lavender",
  label,
  src,
  alt,
  className = "",
  children,
  priority = false,
  sizes = "(max-width: 768px) 100vw, 50vw",
  showLabel = true,
}: {
  tone?: Tone;
  label?: string;
  src?: string | null;
  alt?: string;
  className?: string;
  children?: ReactNode;
  priority?: boolean;
  sizes?: string;
  showLabel?: boolean;
}) {
  return (
    <div className={`${/(^|\s)(absolute|fixed)(\s|$)/.test(className) ? "" : "relative"} overflow-hidden ${src ? "bg-lavender-200" : TONES[tone]} ${className}`}>
      {src ? (
        <Image src={src} alt={alt ?? ""} fill sizes={sizes} priority={priority} className="object-cover" />
      ) : (
        showLabel && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-white/85" aria-hidden="true">
            <Icon name="camera" size={28} />
            {label && <span className="max-w-[80%] text-xs font-medium tracking-wide">{label}</span>}
          </div>
        )
      )}
      {children}
    </div>
  );
}
