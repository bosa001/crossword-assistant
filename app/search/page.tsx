"use client";

import React, { Suspense, useState } from "react";
import { SectionErrorBoundary } from "@/app/components/common/LoadingIndicators";
import { SearchWorkspaceSkeleton } from "@/app/components/common/Skeletons";
import { Header } from "@/app/components/layout/Header";
import { Footer } from "@/app/components/layout/Footer";
import { RecentForumSidebar } from "@/app/components/layout/RecentForumSidebar";
import { StatsAndAdSidebar } from "@/app/components/layout/StatsAndAdSidebar";
import { SearchWorkspace } from "@/app/components/search/SearchWorkspace";

export default function SearchPage() {
  const [searchLanguageCode, setSearchLanguageCode] = useState<
    string | undefined
  >(undefined);

  return (
    <div className="flex min-h-screen flex-col">
      <Header />

      <main className="mx-auto flex w-full max-w-[1440px] flex-1">
        <RecentForumSidebar />
        <div className="min-w-0 flex-1 px-4 sm:px-6 lg:px-8 py-6">
          <SectionErrorBoundary>
            <Suspense fallback={<SearchWorkspaceSkeleton />}>
              <SearchWorkspace onLanguageChange={setSearchLanguageCode} />
            </Suspense>
          </SectionErrorBoundary>
        </div>
        <StatsAndAdSidebar searchLanguageCode={searchLanguageCode} />
      </main>

      <Footer />
    </div>
  );
}
