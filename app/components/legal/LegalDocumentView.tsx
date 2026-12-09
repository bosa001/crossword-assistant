"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, FileText, Mail, ShieldCheck } from "lucide-react";
import { Header } from "@/app/components/layout/Header";
import { Footer } from "@/app/components/layout/Footer";
import { useI18n } from "@/app/components/providers/LanguageProvider";

interface LegalDocumentViewProps {
  docType: "privacy" | "terms";
}

export function LegalDocumentView({ docType }: LegalDocumentViewProps) {
  const { t } = useI18n();
  const doc = docType === "privacy" ? t.legal.privacy : t.legal.terms;

  return (
    <div className="min-h-screen flex flex-col bg-bg-light dark:bg-bg-dark text-ink-light dark:text-ink-dark">
      <Header />

      <main className="flex-1 mx-auto w-full max-w-[1160px] px-4 sm:px-8 py-8 sm:py-12">
        {/* Top Navigation & Document Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-primary/20 dark:border-primary/15">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-bold text-ink-light/75 dark:text-ink-dark/75 hover:text-amber-700 dark:hover:text-primary transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="size-4" />
            <span>{t.legal.backHome}</span>
          </Link>

          <nav
            aria-label="Legal documents"
            className="inline-flex items-center rounded-xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-1 gap-1"
          >
            <Link
              href="/privacy"
              aria-current={docType === "privacy" ? "page" : undefined}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                docType === "privacy"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-ink-light/75 dark:text-ink-dark/75 hover:text-ink-light dark:hover:text-ink-dark hover:bg-primary/10"
              }`}
            >
              <ShieldCheck className="size-4 shrink-0" />
              <span>{t.legal.privacy.title}</span>
            </Link>
            <Link
              href="/terms"
              aria-current={docType === "terms" ? "page" : undefined}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                docType === "terms"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-ink-light/75 dark:text-ink-dark/75 hover:text-ink-light dark:hover:text-ink-dark hover:bg-primary/10"
              }`}
            >
              <FileText className="size-4 shrink-0" />
              <span>{t.legal.terms.title}</span>
            </Link>
          </nav>
        </div>

        {/* Document Header */}
        <header className="pt-8 pb-8 border-b border-primary/15">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-primary tabular-nums">
            {t.legal.lastUpdatedLabel}: {t.legal.lastUpdatedDate}
          </p>
          <h1 className="mt-2.5 text-3xl sm:text-4xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
            {doc.title}
          </h1>
          <p className="mt-3 max-w-[70ch] text-base sm:text-lg leading-relaxed text-ink-light/75 dark:text-ink-dark/75">
            {doc.subtitle}
          </p>
        </header>

        {/* Two-Column Editorial Layout */}
        <div className="pt-8 lg:grid lg:grid-cols-[220px_1fr] lg:gap-12 items-start">
          {/* Sticky Desktop Table of Contents */}
          <aside className="hidden lg:block sticky top-24">
            <p className="text-xs font-bold uppercase tracking-wider text-ink-light/60 dark:text-ink-dark/60 pb-3 border-b border-primary/15">
              {t.legal.onThisPage}
            </p>
            <nav aria-label={t.legal.onThisPage} className="mt-3 space-y-1">
              {doc.sections.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  className="block rounded-lg px-2.5 py-2 text-sm font-medium text-ink-light/75 dark:text-ink-dark/75 hover:text-amber-700 dark:hover:text-primary hover:bg-primary/10 transition-colors tabular-nums"
                >
                  {section.heading}
                </a>
              ))}
            </nav>
          </aside>

          {/* Main Reading Column */}
          <article className="max-w-[70ch]">
            {/* Mobile / Tablet Compact Table of Contents */}
            <div className="lg:hidden mb-8 rounded-2xl border border-primary/20 bg-surface-light dark:bg-surface-dark p-4 sm:p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-light/60 dark:text-ink-dark/60 mb-2.5">
                {t.legal.onThisPage}
              </p>
              <nav aria-label={t.legal.onThisPage} className="grid sm:grid-cols-2 gap-1.5">
                {doc.sections.map((section) => (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-ink-light/80 dark:text-ink-dark/80 hover:text-amber-700 dark:hover:text-primary hover:bg-primary/10 transition-colors tabular-nums"
                  >
                    {section.heading}
                  </a>
                ))}
              </nav>
            </div>

            {/* Numbered Sections */}
            <div className="space-y-8">
              {doc.sections.map((section, index) => (
                <section
                  key={section.id}
                  id={section.id}
                  className={`scroll-mt-24 ${
                    index > 0 ? "pt-8 border-t border-primary/15" : ""
                  }`}
                >
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-light dark:text-ink-dark tabular-nums">
                    {section.heading}
                  </h2>
                  <div className="mt-3.5 space-y-4">
                    {section.paragraphs.map((paragraph, pIdx) => (
                      <p
                        key={pIdx}
                        className="text-[15px] sm:text-base leading-relaxed text-ink-light/85 dark:text-ink-dark/85"
                      >
                        {paragraph}
                      </p>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            {/* Contact Callout */}
            <aside className="mt-12 rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-6">
              <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-amber-800 dark:text-primary">
                  <Mail className="size-5" />
                </span>
                <div className="space-y-2">
                  <h2 className="text-base sm:text-lg font-bold text-ink-light dark:text-ink-dark">
                    {t.legal.questionsTitle}
                  </h2>
                  <p className="text-sm leading-relaxed text-ink-light/75 dark:text-ink-dark/75">
                    {t.legal.questionsDesc}
                  </p>
                  <a
                    href={`mailto:${t.footer.contact}`}
                    className="inline-flex items-center gap-2 text-sm font-bold text-amber-700 dark:text-primary hover:underline"
                  >
                    <span>{t.footer.contact}</span>
                  </a>
                </div>
              </div>
            </aside>
          </article>
        </div>
      </main>

      <Footer />
    </div>
  );
}
