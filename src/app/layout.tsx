import type { Metadata, Viewport } from "next";
import "./globals.css";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  metadataBase: new URL(env().siteUrl),
  title: { default: "Step Up with Plamy – танци и фитнес в София", template: "%s | Step Up with Plamy" },
  description: "Танци, фитнес, йога и уъркшопи за всички възрасти. Виж графика, запази място онлайн и ела на първия клас безплатно.",
  applicationName: "Step Up with Plamy",
  // Opt-out signals for AI training (not a standard; the proxy is the real block). No "noindex".
  robots: "noai, noimageai",
  openGraph: {
    type: "website",
    locale: "bg_BG",
    siteName: "Step Up with Plamy",
    images: [{ url: "/brand/logo.webp", width: 760, height: 392, alt: "Step Up with Plamy" }],
  },
  alternates: { canonical: "/" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#918ee4",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bg">
      <body className="flex min-h-dvh flex-col overflow-x-clip">
        <a href="#main" className="sr-only z-50 rounded-full bg-plum-900 px-5 py-3 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
          Към съдържанието
        </a>
        {children}
      </body>
    </html>
  );
}
