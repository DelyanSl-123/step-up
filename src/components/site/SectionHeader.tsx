import Link from "next/link";
import { Icon } from "@/components/ui/Icon";

export function SectionHeader({ title, href, linkLabel, eyebrow, id, light = false }: { title: string; href?: string; linkLabel?: string; eyebrow?: string; id?: string; light?: boolean }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4 md:mb-10">
      <div>
        {eyebrow && <p className={`eyebrow mb-2 ${light ? "text-mint-300" : "text-mint-700"}`}>{eyebrow}</p>}
        <h2 id={id} className={`text-[28px] font-bold md:text-[40px] ${light ? "text-white" : ""}`}>{title}</h2>
      </div>
      {href && linkLabel && (
        <Link href={href} className={light ? "btn-primary btn-sm" : "btn-outline btn-sm"}>
          {linkLabel} <Icon name="arrow" size={16} />
        </Link>
      )}
    </div>
  );
}
