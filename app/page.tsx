"use client";

import React, { useState } from "react";
import { Header } from "./components/layout/Header";
import { Footer } from "./components/layout/Footer";
import { RecentForumSidebar } from "./components/layout/RecentForumSidebar";
import { StatsAndAdSidebar } from "./components/layout/StatsAndAdSidebar";
import { LandingDemoCard } from "./components/landing/LandingDemoCard";
import { LandingSections } from "./components/landing/LandingSections";
import { useI18n } from "./components/providers/LanguageProvider";

export default function HomePage() {
  const { t } = useI18n();
  const [searchLanguageCode, setSearchLanguageCode] = useState<
    string | undefined
  >(undefined);

  return (
    <div className="flex min-h-screen flex-col">
      <Header />

      <main className="mx-auto flex w-full max-w-[1440px] flex-1">
        <RecentForumSidebar />

        <div className="min-w-0 flex-1 px-4 sm:px-6 lg:px-8 py-6">
          {/* Hero Banner */}
          <section className="relative overflow-hidden rounded-3xl bg-hero-bg crossword-grid-bg px-6 pt-14 pb-24 sm:px-12 sm:pt-16 sm:pb-28 text-center shadow-lg ring-1 ring-inset ring-primary/20">
            {/* Warm Radial Spotlight & Vignette */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_68%_62%_at_50%_42%,rgba(247,209,85,0.22)_0%,rgba(247,209,85,0.07)_48%,transparent_76%)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_105%,rgba(16,13,7,0.5)_0%,transparent_62%)]"
            />

            {/* Subtle Left Crossword Tile Cluster */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-3 top-5 hidden sm:grid grid-cols-4 gap-1.5 opacity-70 md:left-6 md:top-7 -rotate-6"
            >
              <span className="size-6 md:size-7 rounded-md border border-primary/30 bg-primary/15" />
              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />
              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />
              <span className="size-6 md:size-7 rounded-md border border-white/10 bg-black/35" />

              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />
              <span className="size-6 md:size-7 rounded-md border border-white/10 bg-black/35" />
              <span className="size-6 md:size-7 rounded-md border border-primary/25 bg-primary/10" />
              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />

              <span className="size-6 md:size-7 rounded-md border border-primary/25 bg-primary/10" />
              <span className="size-6 md:size-7 rounded-md border border-primary/35 bg-primary/20" />
              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />
              <span className="size-6 md:size-7 rounded-md border border-white/10 bg-black/35" />

              <span className="size-6 md:size-7 rounded-md border border-white/10 bg-black/35" />
              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />
              <span className="opacity-0 size-6 md:size-7" />
              <span className="opacity-0 size-6 md:size-7" />
            </div>

            {/* Subtle Right Crossword Tile Cluster */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-3 bottom-10 hidden sm:grid grid-cols-4 gap-1.5 opacity-70 md:right-6 md:bottom-12 rotate-6"
            >
              <span className="opacity-0 size-6 md:size-7" />
              <span className="opacity-0 size-6 md:size-7" />
              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />
              <span className="size-6 md:size-7 rounded-md border border-primary/35 bg-primary/20" />

              <span className="size-6 md:size-7 rounded-md border border-white/10 bg-black/35" />
              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />
              <span className="size-6 md:size-7 rounded-md border border-primary/25 bg-primary/10" />
              <span className="size-6 md:size-7 rounded-md border border-white/10 bg-black/35" />

              <span className="size-6 md:size-7 rounded-md border border-primary/25 bg-primary/10" />
              <span className="size-6 md:size-7 rounded-md border border-primary/30 bg-primary/15" />
              <span className="size-6 md:size-7 rounded-md border border-white/10 bg-black/35" />
              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />

              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />
              <span className="size-6 md:size-7 rounded-md border border-white/10 bg-black/35" />
              <span className="size-6 md:size-7 rounded-md border border-primary/20 bg-white/[0.04]" />
              <span className="size-6 md:size-7 rounded-md border border-primary/25 bg-primary/10" />
            </div>

            <div className="relative z-10 mx-auto max-w-2xl">
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.12] text-balance">
                {t.landing.heroTitle}
              </h1>
              <p className="mt-4 text-sm sm:text-lg leading-relaxed text-white/80">
                {t.landing.heroSubtitle}
              </p>
            </div>
          </section>

          {/* Floating Demo Search + Word of the Day */}
          <LandingDemoCard onLanguageChange={setSearchLanguageCode} />

          {/* Features, Comparison, Testimonials, Pricing */}
          <LandingSections />
        </div>

        <StatsAndAdSidebar searchLanguageCode={searchLanguageCode} />
      </main>

      <Footer />
    </div>
  );
}
