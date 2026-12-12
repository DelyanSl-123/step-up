import type { Metadata } from "next";
import { Suspense } from "react";
import { ContactView } from "@/components/pages/ContactView";

export const metadata: Metadata = {
  title: "Контакти",
  description: "Адрес, телефон, работно време и форма за контакт на Step Up with Plamy.",
  alternates: { canonical: "/kontakti/" },
};

export default function ContactPage() {
  return (
    <Suspense>
      <ContactView />
    </Suspense>
  );
}
