import Link from "next/link";
import { Icon } from "@/components/ui/Icon";

/** Mobile-only bar from the Figma design: always one tap from booking. */
export function StickyCta() {
  return (
    <div className="fixed inset-x-3 bottom-3 z-30 flex items-center justify-between gap-3 rounded-full bg-white p-2 pl-5 shadow-pop lg:hidden">
      <p className="text-sm leading-tight font-semibold text-plum-900">
        <span className="block text-xs font-medium text-muted">Първият клас</span>е безплатен
      </p>
      <Link href="/grafik" className="btn-primary btn-sm">
        Запиши се <Icon name="arrow" size={16} />
      </Link>
    </div>
  );
}
