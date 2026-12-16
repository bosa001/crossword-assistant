"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart2,
  Bell,
  BookOpen,
  Flag,
  FolderKanban,
  Languages,
  Lock,
  Menu,
  Settings,
  Sparkles,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { Header } from "@/app/components/layout/Header";
import { Footer } from "@/app/components/layout/Footer";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { TableResultsSkeleton } from "@/app/components/common/Skeletons";
import { UserAvatar } from "@/app/components/common/UserAvatar";
import {
  DASHBOARD_ROUTE_RELOAD_EVENT,
  shouldTriggerDashboardRouteReload,
  triggerDashboardRouteReload,
} from "@/lib/dashboard/navigation";
import {
  getUnreadNotificationsCountForUser,
  isForumModerator,
} from "@/lib/forum/store";
import {
  refreshForumReportsFromServer,
  useForumCategoriesSync,
  useForumStore,
} from "@/lib/forum/useForumStore";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, isHydrated } = useAuth();
  const { t } = useI18n();
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [contentResetNonce, setContentResetNonce] = useState(0);
  useForumCategoriesSync();
  const forumState = useForumStore();
  const unreadNotifCount = getUnreadNotificationsCountForUser(
    forumState,
    user?.id,
    user?.nickname
  );
  const canModerateForum = isForumModerator(user);
  const openReportsCount = canModerateForum
    ? forumState.postFlags.filter((f) => f.status === "open").length
    : 0;

  useEffect(() => {
    if (!canModerateForum) return;
    void refreshForumReportsFromServer();
  }, [canModerateForum]);

  useEffect(() => {
    const handleRouteReload = (event: Event) => {
      const custom = event as CustomEvent<{ pathname?: string }>;
      if (custom.detail?.pathname === pathname) {
        setContentResetNonce((prev) => prev + 1);
        if (typeof window !== "undefined") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    };
    window.addEventListener(DASHBOARD_ROUTE_RELOAD_EVENT, handleRouteReload);
    return () => {
      window.removeEventListener(
        DASHBOARD_ROUTE_RELOAD_EVENT,
        handleRouteReload
      );
    };
  }, [pathname]);

  const navItems: Array<{
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
    badge?: number;
  }> = [
    {
      href: "/dashboard/manage-dictionary",
      label: t.dashboard.nav.manageDictionary,
      icon: BookOpen,
      visible: true,
    },
    {
      href: "/dashboard/groups",
      label: t.dashboard.nav.groups,
      icon: UsersRound,
      visible: true,
    },
    {
      href: "/dashboard/languages",
      label: t.dashboard.nav.languages,
      icon: Languages,
      visible: Boolean(user?.isSuperadmin),
    },
    {
      href: "/dashboard/forum-categories",
      label: t.dashboard.nav.forumCategories,
      icon: FolderKanban,
      visible: Boolean(user?.isSuperadmin),
    },
    {
      href: "/dashboard/reports",
      label: t.dashboard.nav.reports,
      icon: Flag,
      visible: canModerateForum,
      badge: openReportsCount,
    },
    {
      href: "/dashboard/users",
      label: t.dashboard.nav.users,
      icon: Users,
      visible: Boolean(user?.isSuperadmin),
    },
    {
      href: "/dashboard/notifications",
      label: t.dashboard.nav.notifications,
      icon: Bell,
      visible: true,
      badge: unreadNotifCount,
    },
    {
      href: "/dashboard/stats",
      label: t.dashboard.nav.stats,
      icon: BarChart2,
      visible: true,
    },
    {
      href: "/dashboard/settings",
      label: t.dashboard.nav.settings,
      icon: Settings,
      visible: true,
    },
  ].filter((item) => item.visible);

  const activeItem =
    navItems.find((item) => item.href === pathname) ?? navItems[0];
  const ActiveIcon = activeItem?.icon ?? BookOpen;

  return (
    <div className="flex min-h-screen flex-col">
      <Header />

      {!isHydrated ? (
        <main className="mx-auto flex w-full max-w-[1440px] flex-1 px-4 sm:px-6 lg:px-8 py-6">
          <div className="w-full">
            <TableResultsSkeleton
              rows={5}
              statusText={t.loading.loadingDashboard}
            />
          </div>
        </main>
      ) : !user ? (
        <main className="mx-auto flex w-full max-w-[1440px] flex-1 items-center justify-center px-4 py-12">
          <div className="w-full max-w-md rounded-2xl border border-primary/25 bg-surface-light dark:bg-surface-dark p-8 text-center shadow-sm">
            <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-primary/15 text-amber-700 dark:text-primary">
              <Lock className="size-6" />
            </div>
            <h1 className="text-xl font-bold text-ink-light dark:text-ink-dark">
              {t.dashboard.authRequiredTitle}
            </h1>
            <p className="mt-2 text-sm text-ink-light/70 dark:text-ink-dark/70">
              {t.dashboard.authRequiredDesc}
            </p>
            <Link
              href="/login"
              className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-primary hover:bg-primary-hover px-6 text-sm font-bold text-primary-foreground shadow-sm transition-all"
            >
              {t.dashboard.goToLogin}
            </Link>
          </div>
        </main>
      ) : (
        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col lg:flex-row">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:flex lg:w-64 shrink-0 flex-col border-r border-primary/15 bg-surface-light/60 dark:bg-surface-dark/40 p-5">
            {/* User Summary */}
            <div className="flex items-center gap-3 pb-5 mb-4 border-b border-primary/15">
              <UserAvatar
                nickname={user.nickname}
                avatarUrl={user.avatarUrl}
                size="lg"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-ink-light dark:text-ink-dark">
                  {user.nickname}
                </p>
                <p className="text-[11px] font-semibold tracking-wider text-amber-700 dark:text-primary">
                  {user.planTier === "paid"
                    ? t.dashboard.proMember
                    : t.dashboard.freeMember}
                </p>
                {user.planTier === "free" && (
                  <Link
                    href="/dashboard/settings#plan-tier"
                    className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-bold text-amber-800 dark:text-primary hover:bg-primary/20 transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="size-3.5 shrink-0" />
                    <span>{t.dashboard.upgradeAction}</span>
                  </Link>
                )}
              </div>
            </div>

            {/* Sidebar Nav */}
            <nav className="flex flex-col gap-1.5" aria-label="Dashboard navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => {
                      if (shouldTriggerDashboardRouteReload(pathname, item.href)) {
                        triggerDashboardRouteReload(item.href);
                      }
                    }}
                    className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm transition-colors whitespace-nowrap ${
                      active
                        ? "bg-primary text-primary-foreground font-bold shadow-sm"
                        : "font-medium text-ink-light/80 dark:text-ink-dark/80 hover:bg-primary/10 hover:text-ink-light dark:hover:text-ink-dark"
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badge === "number" && item.badge > 0 && (
                      <span
                        className={`inline-flex min-w-5 h-5 items-center justify-center rounded-md px-1.5 text-[11px] font-bold tabular-nums ${
                          active
                            ? "bg-primary-foreground/20 text-primary-foreground"
                            : "bg-primary/18 text-amber-800 dark:text-primary"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </aside>

          {/* Mobile Dashboard Hamburger Bar & Collapsible Drawer */}
          <div className="lg:hidden border-b border-primary/15 bg-surface-light/90 dark:bg-surface-dark/80">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-amber-800 dark:text-primary">
                  <ActiveIcon className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-light/55 dark:text-ink-dark/55">
                    {t.nav.dashboard}
                  </p>
                  <p className="truncate text-sm font-bold text-ink-light dark:text-ink-dark">
                    {activeItem?.label}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-dashboard-nav-drawer"
                aria-label={
                  mobileMenuOpen
                    ? t.dashboard.closeMenu
                    : t.dashboard.mobileMenuToggle
                }
                className="inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 text-xs font-bold text-ink-light dark:text-ink-dark hover:border-primary cursor-pointer shrink-0"
              >
                {mobileMenuOpen ? (
                  <X className="size-5" />
                ) : (
                  <Menu className="size-5" />
                )}
                <span className="hidden xs:inline">
                  {mobileMenuOpen
                    ? t.dashboard.closeMenu
                    : t.dashboard.mobileMenuToggle}
                </span>
              </button>
            </div>

            {mobileMenuOpen && (
              <div
                id="mobile-dashboard-nav-drawer"
                className="border-t border-primary/15 bg-surface-light dark:bg-surface-dark px-4 py-4 space-y-4"
              >
                <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 p-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      nickname={user.nickname}
                      avatarUrl={user.avatarUrl}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-ink-light dark:text-ink-dark">
                        {user.nickname}
                      </p>
                      <p className="text-[11px] font-semibold tracking-wider text-amber-700 dark:text-primary">
                        {user.planTier === "paid"
                          ? t.dashboard.proMember
                          : t.dashboard.freeMember}
                      </p>
                    </div>
                  </div>
                  {user.planTier === "free" && (
                    <Link
                      href="/dashboard/settings#plan-tier"
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-3 text-xs font-bold text-amber-800 dark:text-primary hover:bg-primary/20 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="size-3.5 shrink-0" />
                      <span>{t.dashboard.upgradeAction}</span>
                    </Link>
                  )}
                </div>

                <nav
                  className="flex flex-col gap-1.5"
                  aria-label="Dashboard navigation"
                >
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => {
                          setMobileMenuOpen(false);
                          if (
                            shouldTriggerDashboardRouteReload(pathname, item.href)
                          ) {
                            triggerDashboardRouteReload(item.href);
                          }
                        }}
                        className={`flex min-h-12 items-center justify-between gap-3 rounded-xl px-4 text-sm transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground font-bold shadow-xs"
                            : "font-medium text-ink-light/85 dark:text-ink-dark/85 hover:bg-primary/10"
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className="size-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {typeof item.badge === "number" && item.badge > 0 && (
                          <span
                            className={`inline-flex min-w-5 h-5 items-center justify-center rounded-md px-1.5 text-[11px] font-bold tabular-nums ${
                              active
                                ? "bg-primary-foreground/20 text-primary-foreground"
                                : "bg-primary/18 text-amber-800 dark:text-primary"
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </nav>
              </div>
            )}
          </div>

          {/* Main Dashboard Content */}
          <div
            key={`${pathname}-${contentResetNonce}`}
            className="min-w-0 flex-1 px-4 sm:px-6 lg:px-8 py-6"
          >
            {children}
          </div>
        </main>
      )}

      <Footer />
    </div>
  );
}
