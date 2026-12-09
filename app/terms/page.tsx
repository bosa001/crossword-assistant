import type { Metadata } from "next";
import { LegalDocumentView } from "@/app/components/legal/LegalDocumentView";

export const metadata: Metadata = {
  title: "Terms of Service — Crossword-assistant",
  description:
    "Terms of Service, usage quotas, dictionary contribution rules, and community forum guidelines for Crossword-assistant.",
};

export default function TermsOfServicePage() {
  return <LegalDocumentView docType="terms" />;
}
