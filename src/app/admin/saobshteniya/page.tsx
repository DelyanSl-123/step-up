import { Suspense } from "react";
import { MessagesView } from "@/components/admin/views/Office";

export const metadata = { title: "Съобщения" };

export default function Page() {
  return <Suspense><MessagesView /></Suspense>;
}
