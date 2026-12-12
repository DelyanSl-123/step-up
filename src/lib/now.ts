"use client";
import { useSyncExternalStore } from "react";

/**
 * The current time for rendering, updated every 30 seconds while the page is open.
 * Static pages are pre-rendered with the build time and switch to the real clock in
 * the browser.
 */
const BUILD_TIME = Date.now();
let now = BUILD_TIME;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
  now = Date.now();
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (!timer) {
    now = Date.now();
    timer = setInterval(tick, 30_000);
  }
  return () => {
    listeners.delete(l);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now, () => BUILD_TIME);
}
