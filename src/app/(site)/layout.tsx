import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { StickyCta } from "@/components/site/StickyCta";
import { Toaster } from "@/components/ui/Toaster";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="bg-lavender-400">
        <SiteHeader />
      </div>
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
      <StickyCta />
      <Toaster />
    </>
  );
}
