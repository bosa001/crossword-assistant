import React from "react";
import { Header } from "@/app/components/layout/Header";
import { Footer } from "@/app/components/layout/Footer";
import { SearchWorkspaceSkeleton } from "@/app/components/common/Skeletons";

export default function SearchLoading() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 lg:px-8 py-4">
        <SearchWorkspaceSkeleton />
      </main>
      <Footer />
    </div>
  );
}
