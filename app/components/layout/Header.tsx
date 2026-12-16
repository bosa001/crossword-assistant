"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, Languages, LogOut, Menu, Moon, Sun, X } from "lucide-react";
import { useTheme } from "@/app/components/providers/ThemeProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { UserAvatar } from "@/app/components/common/UserAvatar";
import { PWAInstallButton } from "@/app/components/pwa/PWAInstallPrompt";
import {
  shouldTriggerDashboardRouteReload,
  triggerDashboardRouteReload,
} from "@/lib/dashboard/navigation";
import { getUnreadNotificationsCountForUser } from "@/lib/forum/store";
import { useForumStore } from "@/lib/forum/useForumStore";

export function Header() {
  const { theme, toggleTheme } = useTheme();
  const { locale, toggleLocale, t } = useI18n();
  const { user, logout } = useAuth();
  const forumState = useForumStore();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const unreadNotifCount = user
    ? getUnreadNotificationsCountForUser(forumState, user.id, user.nickname)
    : 0;
  const formattedUnreadCount =
    unreadNotifCount > 99 ? "99+" : String(unreadNotifCount);
  const notificationsLabel =
    unreadNotifCount > 0
      ? t.nav.notificationsUnread.replace("{count}", String(unreadNotifCount))
      : t.nav.notifications;

  const handleLogout = () => {
    logout();
    setMobileOpen(false);
    router.push("/");
  };

  const navLinkClass = (active: boolean) =>
    `text-[15px] font-medium transition-colors ${
      active
        ? "text-amber-700 dark:text-primary font-bold"
        : "text-ink-light/80 dark:text-ink-dark/80 hover:text-ink-light dark:hover:text-primary"
    }`;

  return (
    <header className="sticky top-0 z-50 border-b border-primary/20 dark:border-primary/15 bg-bg-light/85 dark:bg-bg-dark/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-4 sm:px-6 lg:px-8 py-2 sm:py-3">
        {/* Brand */}
        <Link
          href={user ? "/search" : "/"}
          className="flex min-w-0 min-h-12 sm:min-h-0 items-center gap-2 sm:gap-3 text-ink-light dark:text-ink-dark group"
        >
          <span className="flex size-8 sm:size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 dark:bg-primary/20 p-1.5 transition-transform group-hover:scale-105">
            <svg
              viewBox="0 0 48 48"
              fill="currentColor"
              className="size-full text-primary"
              aria-hidden="true"
            >
              <path d="M4 4H17.3334V17.3334H30.6666V30.6666H44V44H4V4Z" />
            </svg>
          </span>
          <span className="truncate text-base sm:text-2xl font-bold tracking-tight whitespace-nowrap">
            {t.brand.name}
          </span>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden md:flex items-center md:gap-4 lg:gap-6">
          {user ? (
            <>
              <Link href="/" className={navLinkClass(pathname === "/")}>
                {t.nav.home}
              </Link>
              <Link href="/search" className={navLinkClass(pathname === "/search")}>
                {t.nav.search}
              </Link>
              <Link href="/forum" className={navLinkClass(pathname.startsWith("/forum"))}>
                {t.nav.forum}
              </Link>
              <Link
                href="/dashboard/manage-dictionary"
                onClick={() => {
                  if (
                    shouldTriggerDashboardRouteReload(
                      pathname,
                      "/dashboard/manage-dictionary"
                    )
                  ) {
                    triggerDashboardRouteReload("/dashboard/manage-dictionary");
                  }
                }}
                className={`whitespace-nowrap ${navLinkClass(pathname.startsWith("/dashboard"))}`}
              >
                {t.nav.dashboard}
              </Link>
            </>
          ) : (
            <>
              <Link href="/" className={navLinkClass(pathname === "/")}>
                {t.nav.home}
              </Link>
              <Link
                href="/search"
                className="inline-flex items-center justify-center rounded-xl h-10 px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-[15px] font-bold shadow-sm hover:shadow transition-all"
              >
                {t.nav.startSolving}
              </Link>
              <Link href="/forum" className={navLinkClass(pathname.startsWith("/forum"))}>
                {t.nav.forum}
              </Link>
              <Link href="/#pricing" className={navLinkClass(false)}>
                {t.nav.pricing}
              </Link>
            </>
          )}
        </nav>

        {/* Right Actions */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t.nav.toggleLanguage}
            title={t.nav.toggleLanguage}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 sm:h-10 px-2.5 sm:px-3 border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark text-sm font-bold text-ink-light dark:text-ink-dark hover:border-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <Languages className="size-4 text-primary" />
            <span>{locale.toUpperCase()}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={t.nav.toggleTheme}
            title={t.nav.toggleTheme}
            className="inline-flex items-center justify-center rounded-xl size-11 sm:size-10 border border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark hover:border-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            {theme === "dark" ? (
              <Sun className="size-4 text-primary" />
            ) : (
              <Moon className="size-4" />
            )}
          </button>

          {user && (
            <Link
              href="/dashboard/notifications"
              aria-label={notificationsLabel}
              title={notificationsLabel}
              className={`relative hidden md:inline-flex items-center justify-center rounded-xl size-10 border transition-colors ${
                pathname === "/dashboard/notifications"
                  ? "border-primary bg-primary/15 text-amber-800 dark:text-primary"
                  : "border-primary/25 dark:border-primary/20 bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark hover:border-primary"
              }`}
            >
              <Bell
                className={`size-4 ${
                  unreadNotifCount > 0 ? "text-amber-700 dark:text-primary" : ""
                }`}
              />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-md bg-primary px-1 text-[10px] font-bold leading-none tabular-nums text-primary-foreground ring-2 ring-bg-light dark:ring-bg-dark">
                  {formattedUnreadCount}
                </span>
              )}
            </Link>
          )}

          {user ? (
            <div className="hidden md:flex items-center gap-2 pl-2 ml-1 border-l border-primary/20">
              <Link
                href="/dashboard/settings"
                onClick={() => {
                  if (
                    shouldTriggerDashboardRouteReload(
                      pathname,
                      "/dashboard/settings"
                    )
                  ) {
                    triggerDashboardRouteReload("/dashboard/settings");
                  }
                }}
                aria-label={user.nickname}
                title={user.nickname}
                className="inline-flex items-center gap-2 text-sm font-bold text-ink-light dark:text-ink-dark hover:text-amber-700 dark:hover:text-primary transition-colors whitespace-nowrap"
              >
                <UserAvatar
                  nickname={user.nickname}
                  avatarUrl={user.avatarUrl}
                  size="sm"
                />
                <span className="hidden lg:inline">{user.nickname}</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                aria-label={t.nav.logout}
                title={t.nav.logout}
                className="inline-flex items-center gap-1.5 rounded-xl h-10 px-2.5 lg:px-3.5 border border-primary/40 hover:bg-primary/10 text-sm font-bold text-ink-light dark:text-ink-dark transition-colors cursor-pointer"
              >
                <LogOut className="size-3.5" />
                <span className="hidden lg:inline">{t.nav.logout}</span>
              </button>
            </div>
          ) : (
            <div className="hidden md:flex items-center gap-2 ml-1">
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-xl h-10 px-4 border border-primary/40 hover:bg-primary/10 text-sm font-bold text-ink-light dark:text-ink-dark transition-colors"
              >
                {t.nav.login}
              </Link>
              <Link
                href="/signup"
                className="inline-flex items-center justify-center rounded-xl h-10 px-4 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-bold shadow-sm hover:shadow transition-all"
              >
                {t.nav.signup}
              </Link>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle menu"
            aria-expanded={mobileOpen}
            className="md:hidden inline-flex items-center justify-center rounded-xl size-11 border border-primary/25 bg-surface-light dark:bg-surface-dark text-ink-light dark:text-ink-dark hover:border-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-primary/15 bg-surface-light dark:bg-surface-dark px-4 py-4 space-y-3">
          <div className="flex flex-col gap-2">
            <Link
              href="/"
              onClick={() => setMobileOpen(false)}
              className={`flex min-h-12 items-center rounded-xl px-3.5 text-sm ${
                pathname === "/"
                  ? "font-bold text-amber-700 dark:text-primary bg-primary/10"
                  : "font-medium hover:bg-primary/10"
              }`}
            >
              {t.nav.home}
            </Link>
            <Link
              href="/search"
              onClick={() => setMobileOpen(false)}
              className="flex min-h-12 items-center rounded-xl px-3.5 text-sm font-bold bg-primary text-primary-foreground"
            >
              {user ? t.nav.search : t.nav.startSolving}
            </Link>
            <Link
              href="/forum"
              onClick={() => setMobileOpen(false)}
              className={`flex min-h-12 items-center rounded-xl px-3.5 text-sm ${
                pathname.startsWith("/forum")
                  ? "font-bold text-amber-700 dark:text-primary bg-primary/10"
                  : "font-medium hover:bg-primary/10"
              }`}
            >
              {t.nav.forum}
            </Link>
            {user && (
              <Link
                href="/dashboard/manage-dictionary"
                onClick={() => {
                  setMobileOpen(false);
                  if (
                    shouldTriggerDashboardRouteReload(
                      pathname,
                      "/dashboard/manage-dictionary"
                    )
                  ) {
                    triggerDashboardRouteReload("/dashboard/manage-dictionary");
                  }
                }}
                className={`flex min-h-12 items-center rounded-xl px-3.5 text-sm ${
                  pathname.startsWith("/dashboard")
                    ? "font-bold text-amber-700 dark:text-primary bg-primary/10"
                    : "font-medium hover:bg-primary/10"
                }`}
              >
                {t.nav.dashboard}
              </Link>
            )}
            {!user && (
              <Link
                href="/#pricing"
                onClick={() => setMobileOpen(false)}
                className="flex min-h-12 items-center rounded-xl px-3.5 text-sm font-medium hover:bg-primary/10"
              >
                {t.nav.pricing}
              </Link>
            )}
          </div>
          <PWAInstallButton
            variant="drawer"
            onActionComplete={() => setMobileOpen(false)}
          />
          {user ? (
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-primary/15">
              <Link
                href="/dashboard/settings"
                onClick={() => {
                  setMobileOpen(false);
                  if (
                    shouldTriggerDashboardRouteReload(
                      pathname,
                      "/dashboard/settings"
                    )
                  ) {
                    triggerDashboardRouteReload("/dashboard/settings");
                  }
                }}
                className="inline-flex min-h-12 items-center gap-2 text-sm font-bold min-w-0"
              >
                <UserAvatar
                  nickname={user.nickname}
                  avatarUrl={user.avatarUrl}
                  size="sm"
                />
                <span className="truncate">{user.nickname}</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex min-h-12 items-center gap-1.5 rounded-xl px-4 border border-primary/40 text-sm font-bold cursor-pointer"
              >
                <LogOut className="size-4" />
                <span>{t.nav.logout}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-primary/15">
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-primary/40 text-sm font-bold"
              >
                {t.nav.login}
              </Link>
              <Link
                href="/signup"
                onClick={() => setMobileOpen(false)}
                className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary text-primary-foreground text-sm font-bold"
              >
                {t.nav.signup}
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
