import { Suspense } from "react";
import { GalleryAdminView } from "@/components/admin/views/Gallery";

export const metadata = { title: "Галерия" };

export default function Page() {
  return <Suspense><GalleryAdminView /></Suspense>;
}
