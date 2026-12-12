import Image from "next/image";
import Link from "next/link";
import { sitePath } from "@/lib/config";

export function Logo({ size = "md", href = "/" }: { size?: "sm" | "md" | "lg" | "xl"; href?: string | null }) {
  const w = { sm: 110, md: 140, lg: 260, xl: 380 }[size];
  const img = (
    <Image
      src={sitePath(size === "lg" || size === "xl" ? "/brand/logo.webp" : "/brand/logo-sm.webp")}
      alt="Step Up with Plamy"
      width={w}
      height={Math.round((w * 392) / 760)}
      priority={size !== "sm"}
      className="h-auto drop-shadow-[0_8px_18px_rgb(33_24_72/0.35)]"
    />
  );
  return href ? (
    <Link href={href} className="inline-block shrink-0" aria-label="Step Up with Plamy – начало">
      {img}
    </Link>
  ) : (
    img
  );
}
