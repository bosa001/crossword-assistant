export const DASHBOARD_ROUTE_RELOAD_EVENT = "ca-dashboard-route-reload";

export const RELOADABLE_DASHBOARD_PATHS: ReadonlySet<string> = new Set([
  "/dashboard/manage-dictionary",
  "/dashboard/settings",
]);

export function normalizeDashboardPath(href: string): string {
  return href.split("#")[0].split("?")[0];
}

export function shouldTriggerDashboardRouteReload(
  currentPathname: string | null | undefined,
  targetHref: string
): boolean {
  if (!currentPathname) return false;
  if (targetHref.includes("#")) return false;
  const targetPath = normalizeDashboardPath(targetHref);
  return (
    RELOADABLE_DASHBOARD_PATHS.has(targetPath) &&
    currentPathname === targetPath
  );
}

export function triggerDashboardRouteReload(targetHref: string): void {
  if (typeof window === "undefined") return;
  const targetPath = normalizeDashboardPath(targetHref);
  window.setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent<{ pathname: string }>(DASHBOARD_ROUTE_RELOAD_EVENT, {
        detail: { pathname: targetPath },
      })
    );
  }, 0);
}
