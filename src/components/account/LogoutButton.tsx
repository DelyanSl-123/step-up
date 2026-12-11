"use client";
import { Icon } from "@/components/ui/Icon";
import { broadcastLogout } from "./SessionWarning";

export function LogoutButton({ className = "btn-ghost btn-sm" }: { className?: string }) {
  return (
    <form action="/api/logout" method="post" onSubmit={() => broadcastLogout()}>
      <button type="submit" className={className}><Icon name="logout" size={18} /> Изход</button>
    </form>
  );
}
