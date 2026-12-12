import { SessionWarning } from "@/components/account/SessionWarning";
import { LogoutButton } from "@/components/account/LogoutButton";
import { AccountNav } from "@/components/account/AccountNav";
import { requireUser } from "@/lib/request";

export const dynamic = "force-dynamic";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  return (
    <>
      <SessionWarning />
      <section className="rounded-b-[var(--radius-xl)] bg-lavender-400 pb-10">
        <div className="container-x flex flex-wrap items-end justify-between gap-4 pt-4">
          <div>
            <p className="eyebrow text-plum-900">Моят профил</p>
            <p className="font-display text-[32px] font-bold text-plum-900 md:text-5xl">Здравей, {user.full_name.split(" ")[0]}!</p>
          </div>
          <LogoutButton className="btn-light btn-sm" />
        </div>
        <div className="container-x mt-6"><AccountNav /></div>
      </section>
      <div className="container-x py-10 md:py-14">{children}</div>
    </>
  );
}
