import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import { SITE_URL } from "@/lib/config";

export const metadata: Metadata = {
  metadataBase: new URL(`${SITE_URL}/`),
  title: { default: "Step Up with Plamy – танци и фитнес в София", template: "%s | Step Up with Plamy" },
  description: "Танци, фитнес, йога и уъркшопи за всички възрасти. Виж графика, запази място онлайн и ела на първия клас безплатно.",
  applicationName: "Step Up with Plamy",
  // Opt-out signals for AI training (robots.txt is the other one; a static site cannot block by User-Agent).
  robots: "noai, noimageai",
  referrer: "strict-origin-when-cross-origin",
  openGraph: {
    type: "website",
    locale: "bg_BG",
    siteName: "Step Up with Plamy",
    images: [{ url: `${SITE_URL}/brand/logo.webp`, width: 760, height: 392, alt: "Step Up with Plamy" }],
  },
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
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
