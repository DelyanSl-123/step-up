"use client";
import { Icon } from "@/components/ui/Icon";
import { sitePath } from "@/lib/config";
import { useAuth } from "@/lib/auth";

export function LogoutButton({ className = "btn-ghost btn-sm" }: { className?: string }) {
  const { signOut } = useAuth();
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        await signOut();
        // Full page load on purpose: drops all client state of the ended session.
        window.location.assign(sitePath("/vhod/?msg=logout"));
      }}
    >
      <Icon name="logout" size={18} /> Изход
    </button>
  );
}
