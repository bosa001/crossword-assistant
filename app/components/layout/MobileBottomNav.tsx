"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, LayoutDashboard, MessageSquare, Search } from "lucide-react";
import { useAuth } from "@/app/components/providers/AuthProvider";
import { useI18n } from "@/app/components/providers/LanguageProvider";
import {
  shouldTriggerDashboardRouteReload,
  triggerDashboardRouteReload,
} from "@/lib/dashboard/navigation";
import { getUnreadNotificationsCountForUser } from "@/lib/forum/store";
import { useForumStore } from "@/lib/forum/useForumStore";

export function MobileBottomNav() {
  const { user } = useAuth();
  const { t } = useI18n();
  const forumState = useForumStore();
  const pathname = usePathname();

  if (!user || pathname === "/login" || pathname === "/signup") {
    return null;
  }

  const unreadNotifCount = getUnreadNotificationsCountForUser(
    forumState,
    user.id,
    user.nickname
  );
  const formattedUnreadCount =
    unreadNotifCount > 99 ? "99+" : String(unreadNotifCount);
  const notificationsLabel =
    unreadNotifCount > 0
      ? t.nav.notificationsUnread.replace("{count}", String(unreadNotifCount))
      : t.nav.notifications;

  const isSearchActive = pathname === "/search";
  const isForumActive = pathname.startsWith("/forum");
  const isNotificationsActive = pathname === "/dashboard/notifications";
  const isDashboardActive =
    pathname.startsWith("/dashboard") && !isNotificationsActive;

  const tabs = [
    {
      href: "/search",
      label: t.nav.search,
      ariaLabel: t.nav.search,
      icon: Search,
      active: isSearchActive,
      badge: 0,
    },
    {
      href: "/forum",
      label: t.nav.forum,
      ariaLabel: t.nav.forum,
      icon: MessageSquare,
      active: isForumActive,
      badge: 0,
    },
    {
      href: "/dashboard/manage-dictionary",
      label: t.nav.dashboardShort,
      ariaLabel: t.nav.dashboard,
      icon: LayoutDashboard,
      active: isDashboardActive,
      badge: 0,
    },
    {
      href: "/dashboard/notifications",
      label: t.nav.notifications,
      ariaLabel: notificationsLabel,
      icon: Bell,
      active: isNotificationsActive,
      badge: unreadNotifCount,
    },
  ];

  return (
    <nav
      aria-label={t.nav.mobileBottomNav}
      className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t border-primary/20 dark:border-primary/15 bg-bg-light/95 dark:bg-bg-dark/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] print:hidden"
    >
      <div className="grid grid-cols-4 items-stretch">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              onClick={() => {
                if (shouldTriggerDashboardRouteReload(pathname, tab.href)) {
                  triggerDashboardRouteReload(tab.href);
                }
              }}
              aria-label={tab.ariaLabel}
              aria-current={tab.active ? "page" : undefined}
              className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1.5 py-1.5 text-[11px] transition-colors ${
                tab.active
                  ? "text-amber-800 dark:text-primary font-bold"
                  : "text-ink-light/70 dark:text-ink-dark/70 font-medium hover:text-ink-light dark:hover:text-ink-dark"
              }`}
            >
              {tab.active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-0.5 rounded-b-sm bg-primary"
                />
              )}
              <span className="relative inline-flex items-center justify-center">
                <Icon className="size-5 shrink-0" />
                {tab.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 inline-flex min-w-[17px] h-[17px] items-center justify-center rounded-md bg-primary px-1 text-[10px] font-bold leading-none tabular-nums text-primary-foreground ring-2 ring-bg-light dark:ring-bg-dark">
                    {formattedUnreadCount}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate leading-tight">
                {tab.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
