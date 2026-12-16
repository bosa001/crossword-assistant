import { describe, expect, it, vi } from "vitest";
import {
  DASHBOARD_ROUTE_RELOAD_EVENT,
  normalizeDashboardPath,
  shouldTriggerDashboardRouteReload,
  triggerDashboardRouteReload,
} from "./navigation";

describe("dashboard navigation reload helpers", () => {
  it("normalizes query strings and hashes from hrefs", () => {
    expect(
      normalizeDashboardPath("/dashboard/manage-dictionary?action=add&word=AP")
    ).toBe("/dashboard/manage-dictionary");
    expect(normalizeDashboardPath("/dashboard/settings#plan-tier")).toBe(
      "/dashboard/settings"
    );
  });

  it("triggers reload only for matching manage-dictionary or settings paths without hash anchors", () => {
    expect(
      shouldTriggerDashboardRouteReload(
        "/dashboard/manage-dictionary",
        "/dashboard/manage-dictionary"
      )
    ).toBe(true);
    expect(
      shouldTriggerDashboardRouteReload(
        "/dashboard/settings",
        "/dashboard/settings"
      )
    ).toBe(true);
    expect(
      shouldTriggerDashboardRouteReload(
        "/dashboard/settings",
        "/dashboard/settings#plan-tier"
      )
    ).toBe(false);
    expect(
      shouldTriggerDashboardRouteReload(
        "/dashboard/stats",
        "/dashboard/manage-dictionary"
      )
    ).toBe(false);
    expect(
      shouldTriggerDashboardRouteReload("/dashboard/stats", "/dashboard/stats")
    ).toBe(false);
    expect(
      shouldTriggerDashboardRouteReload(null, "/dashboard/manage-dictionary")
    ).toBe(false);
  });

  it("dispatches the dashboard route reload custom event asynchronously", async () => {
    const target = new EventTarget();
    const listener = vi.fn();
    target.addEventListener(DASHBOARD_ROUTE_RELOAD_EVENT, listener);

    class MockCustomEvent<T = unknown> extends Event {
      detail: T;
      constructor(type: string, init?: { detail: T }) {
        super(type);
        this.detail = init?.detail as T;
      }
    }

    vi.stubGlobal("CustomEvent", MockCustomEvent);
    vi.stubGlobal("window", {
      setTimeout,
      dispatchEvent: target.dispatchEvent.bind(target),
    });

    try {
      triggerDashboardRouteReload("/dashboard/manage-dictionary?action=add");
      await new Promise((resolve) => setTimeout(resolve, 15));
      expect(listener).toHaveBeenCalledTimes(1);
      const evt = listener.mock.calls[0][0] as { detail: { pathname: string } };
      expect(evt.detail).toEqual({
        pathname: "/dashboard/manage-dictionary",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
