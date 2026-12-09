import Link from "next/link";
import { Home, Search } from "lucide-react";

export default function NotFoundPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-light dark:bg-bg-dark px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-primary/25 bg-surface-light dark:bg-surface-dark p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-primary/15 text-amber-700 dark:text-primary">
          <Search className="size-6" />
        </div>
        <p className="text-xs font-bold uppercase tracking-widest text-amber-700 dark:text-primary tabular-nums">
          404
        </p>
        <h1 className="mt-2 text-2xl font-bold text-ink-light dark:text-ink-dark">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-ink-light/70 dark:text-ink-dark/70 leading-relaxed">
          The page you requested does not exist or may have moved.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/search"
            className="inline-flex h-12 sm:h-10 items-center gap-2 rounded-xl bg-primary hover:bg-primary-hover px-5 text-sm font-bold text-primary-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <Search className="size-4" />
            <span>Open Search</span>
          </Link>
          <Link
            href="/"
            className="inline-flex h-12 sm:h-10 items-center gap-2 rounded-xl border border-primary/25 px-4 text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <Home className="size-4" />
            <span>Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
