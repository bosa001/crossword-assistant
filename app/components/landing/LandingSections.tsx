"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Filter,
  Puzzle,
  Star,
  Users,
  Zap,
} from "lucide-react";
import { UpgradePlanModal } from "@/app/components/dashboard/UpgradePlanModal";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";

export function LandingSections() {
  const { user } = useAuth();
  const { t } = useI18n();
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [upgradedBanner, setUpgradedBanner] = useState(false);

  const featureIcons = [Puzzle, Filter, Users, Zap];
  const featureItems = [
    {
      title: t.landing.features.patternTitle,
      desc: t.landing.features.patternDesc,
    },
    {
      title: t.landing.features.filtersTitle,
      desc: t.landing.features.filtersDesc,
    },
    {
      title: t.landing.features.communityTitle,
      desc: t.landing.features.communityDesc,
    },
    {
      title: t.landing.features.speedTitle,
      desc: t.landing.features.speedDesc,
    },
  ];

  return (
    <div className="space-y-16 sm:space-y-20 pt-14 pb-16">
      {/* App Features */}
      <section className="text-center">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
          {t.landing.featuresTitle}
        </h2>
        <p className="mt-2.5 mx-auto max-w-xl text-sm sm:text-base text-ink-light/70 dark:text-ink-dark/70">
          {t.landing.featuresSubtitle}
        </p>

        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {featureItems.map((feat, idx) => {
            const Icon = featureIcons[idx];
            return (
              <div
                key={feat.title}
                className="rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-6 text-center shadow-sm hover:border-primary/50 hover:-translate-y-0.5 transition-all"
              >
                <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-primary/15 text-amber-700 dark:text-primary">
                  <Icon className="size-6" />
                </div>
                <h3 className="text-base font-bold text-ink-light dark:text-ink-dark">
                  {feat.title}
                </h3>
                <p className="mt-2 text-xs sm:text-sm leading-relaxed text-ink-light/70 dark:text-ink-dark/70">
                  {feat.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Free vs Pro Comparison Table */}
      <section>
        <div className="overflow-hidden rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-primary text-primary-foreground">
                  <th className="px-6 py-3.5 text-xs font-bold uppercase tracking-wider w-1/4">
                    {t.landing.comparison.categoryHeader}
                  </th>
                  <th className="px-6 py-3.5 text-xs font-bold uppercase tracking-wider w-3/8">
                    {t.landing.comparison.freeHeader}
                  </th>
                  <th className="px-6 py-3.5 text-xs font-bold uppercase tracking-wider w-3/8">
                    {t.landing.comparison.proHeader}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-primary/15">
                {t.landing.comparison.rows.map((row) => (
                  <tr
                    key={row.category}
                    className="hover:bg-primary/5 dark:hover:bg-primary/5 transition-colors"
                  >
                    <td className="px-6 py-5 align-top text-sm font-bold text-ink-light dark:text-ink-dark">
                      {row.category}
                    </td>
                    <td className="px-6 py-5 align-top">
                      <p className="text-sm font-bold text-ink-light dark:text-ink-dark">
                        {row.freeTitle}
                      </p>
                      <p className="mt-1 text-xs sm:text-sm leading-relaxed text-ink-light/70 dark:text-ink-dark/70">
                        {row.freeDesc}
                      </p>
                    </td>
                    <td className="px-6 py-5 align-top bg-primary/5 dark:bg-primary/5">
                      <p className="text-sm font-bold text-ink-light dark:text-ink-dark">
                        {row.proTitle}
                      </p>
                      <p className="mt-1 text-xs sm:text-sm leading-relaxed text-ink-light/70 dark:text-ink-dark/70">
                        {row.proDesc}
                      </p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Testimonials */}
      <section className="text-center">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
          {t.landing.testimonialsTitle}
        </h2>
        <p className="mt-2.5 mx-auto max-w-xl text-sm sm:text-base text-ink-light/70 dark:text-ink-dark/70">
          {t.landing.testimonialsSubtitle}
        </p>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-5 text-left">
          {t.landing.testimonials.map((item) => (
            <div
              key={item.name}
              className="flex flex-col justify-between rounded-2xl border border-primary/20 dark:border-primary/15 bg-surface-light dark:bg-surface-dark p-6 shadow-sm"
            >
              <div>
                <div className="flex items-center gap-1 text-primary mb-3">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} className="size-4 fill-primary text-primary" />
                  ))}
                </div>
                <p className="text-sm leading-relaxed text-ink-light/85 dark:text-ink-dark/85">
                  &ldquo;{item.quote}&rdquo;
                </p>
              </div>
              <div className="mt-5 flex items-center gap-3 pt-4 border-t border-primary/10">
                <div className="flex size-9 items-center justify-center rounded-full bg-primary/20 text-xs font-bold text-ink-light dark:text-primary">
                  {item.initials}
                </div>
                <div>
                  <p className="text-sm font-bold text-ink-light dark:text-ink-dark">
                    {item.name}
                  </p>
                  <p className="text-xs text-ink-light/60 dark:text-ink-dark/60">
                    {item.role}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Choose Your Plan */}
      <section id="pricing" className="text-center">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink-light dark:text-ink-dark">
          {t.landing.pricingTitle}
        </h2>
        <p className="mt-2 mx-auto max-w-lg text-sm sm:text-base text-ink-light/70 dark:text-ink-dark/70">
          {t.landing.pricingSubtitle}
        </p>

        <div className="mt-8 mx-auto grid max-w-3xl grid-cols-1 md:grid-cols-2 gap-6 text-left">
          {/* Free Tier */}
          <div className="flex flex-col justify-between rounded-2xl border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark p-7 shadow-sm">
            <div>
              <h3 className="text-lg font-bold text-ink-light dark:text-ink-dark">
                {t.landing.freeTier.name}
              </h3>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-4xl font-bold text-ink-light dark:text-ink-dark tabular-nums">
                  {t.landing.freeTier.price}
                </span>
                <span className="text-sm text-ink-light/60 dark:text-ink-dark/60">
                  {t.landing.freeTier.period}
                </span>
              </div>
              <ul className="mt-6 space-y-3">
                {t.landing.freeTier.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm text-ink-light/85 dark:text-ink-dark/85">
                    <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Link
              href="#demo-search"
              className="mt-8 inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary/20 hover:bg-primary/30 text-sm font-bold text-ink-light dark:text-primary transition-colors"
            >
              {t.landing.freeTier.cta}
            </Link>
          </div>

          {/* Pro Tier (Monetization Hook) */}
          <div className="flex flex-col justify-between rounded-2xl border-2 border-primary bg-primary/8 dark:bg-primary/10 p-7 shadow-md">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-bold text-ink-light dark:text-ink-dark">
                  {t.landing.proTier.name}
                </h3>
                <span className="rounded-md bg-primary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-primary-foreground">
                  {t.landing.proTier.badge}
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-4xl font-bold text-amber-700 dark:text-primary tabular-nums">
                  {t.landing.proTier.price}
                </span>
                <span className="text-sm text-ink-light/60 dark:text-ink-dark/60">
                  {t.landing.proTier.period}
                </span>
              </div>
              <ul className="mt-6 space-y-3">
                {t.landing.proTier.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm text-ink-light/85 dark:text-ink-dark/85">
                    <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              {!user ? (
                <Link
                  href="/signup"
                  className="mt-8 inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary hover:bg-primary-hover text-sm font-bold text-primary-foreground shadow-sm transition-all"
                >
                  {t.landing.proTier.cta}
                </Link>
              ) : user.planTier === "paid" ? (
                <button
                  type="button"
                  disabled
                  className="mt-8 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-sm font-bold text-emerald-800 dark:text-emerald-300 cursor-default"
                >
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>{t.landing.proTier.alreadyProCta}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setUpgradedBanner(false);
                    setUpgradeModalOpen(true);
                  }}
                  className="mt-8 inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary hover:bg-primary-hover text-sm font-bold text-primary-foreground shadow-sm transition-all cursor-pointer"
                >
                  {t.dashboard.settings.upgradeToPro}
                </button>
              )}

              {upgradedBanner && (
                <p
                  role="status"
                  className="mt-2.5 text-center text-xs font-medium text-emerald-800 dark:text-emerald-300"
                >
                  {t.dashboard.settings.upgradedSuccess}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      <UpgradePlanModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        onUpgraded={() => setUpgradedBanner(true)}
      />
    </div>
  );
}
