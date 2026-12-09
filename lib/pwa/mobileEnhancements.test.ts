import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import {
  resolveSwipeOutcome,
  SWIPE_COMMIT_DELETE_THRESHOLD,
  SWIPE_OPEN_OFFSET,
  SWIPE_SNAP_OPEN_THRESHOLD,
} from "@/app/components/common/SwipeToDeleteRow";

describe("PWA Manifest", () => {
  it("provides valid standalone install metadata and required icon sizes", () => {
    const m = manifest();
    expect(m.id).toBe("/");
    expect(m.name).toBe("Crossword-assistant");
    expect(m.short_name).toBe("Crossword");
    expect((m.short_name ?? "").length).toBeLessThanOrEqual(12);
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");

    const icons = m.icons ?? [];
    expect(
      icons.some(
        (icon) =>
          icon.src === "/pwa-192x192.png" &&
          icon.sizes === "192x192" &&
          icon.type === "image/png" &&
          icon.purpose === "any"
      )
    ).toBe(true);
    expect(
      icons.some(
        (icon) =>
          icon.src === "/pwa-512x512.png" &&
          icon.sizes === "512x512" &&
          icon.type === "image/png" &&
          icon.purpose === "any"
      )
    ).toBe(true);
    expect(
      icons.some(
        (icon) =>
          icon.src === "/pwa-maskable-512x512.png" &&
          icon.sizes === "512x512" &&
          icon.type === "image/png" &&
          icon.purpose === "maskable"
      )
    ).toBe(true);
  });
});

describe("SwipeToDeleteRow gesture resolution", () => {
  it("keeps row closed on small or rightward swipes from closed state", () => {
    expect(resolveSwipeOutcome(0, false)).toBe("closed");
    expect(resolveSwipeOutcome(-(SWIPE_SNAP_OPEN_THRESHOLD - 1), false)).toBe(
      "closed"
    );
    expect(resolveSwipeOutcome(36, false)).toBe("closed");
  });

  it("snaps row open when swiped left past open threshold", () => {
    expect(resolveSwipeOutcome(-SWIPE_SNAP_OPEN_THRESHOLD, false)).toBe("open");
    expect(
      resolveSwipeOutcome(-(SWIPE_COMMIT_DELETE_THRESHOLD - 1), false)
    ).toBe("open");
  });

  it("commits delete when swiped left past delete threshold", () => {
    expect(resolveSwipeOutcome(-SWIPE_COMMIT_DELETE_THRESHOLD, false)).toBe(
      "delete"
    );
    expect(
      resolveSwipeOutcome(
        -(SWIPE_COMMIT_DELETE_THRESHOLD + SWIPE_OPEN_OFFSET),
        true
      )
    ).toBe("delete");
  });

  it("closes an open row when swiped right", () => {
    expect(resolveSwipeOutcome(60, true)).toBe("closed");
  });
});
