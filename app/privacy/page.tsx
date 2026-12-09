import type { Metadata } from "next";
import { LegalDocumentView } from "@/app/components/legal/LegalDocumentView";

export const metadata: Metadata = {
  title: "Privacy Policy — Crossword-assistant",
  description:
    "How Crossword-assistant handles account details, search preferences, local browser storage, and community discussions.",
};

export default function PrivacyPolicyPage() {
  return <LegalDocumentView docType="privacy" />;
}
