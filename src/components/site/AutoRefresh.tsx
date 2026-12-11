"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Keeps free places up to date while the page is open (pauses in background tabs). */
export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => window.clearInterval(id);
  }, [router, seconds]);
  return null;
}
