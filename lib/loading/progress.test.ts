import { describe, expect, it } from "vitest";
import {
  calculatePullDistance,
  computeProgressPercent,
  estimateBulkOperationMs,
  estimateSearchOperationMs,
  formatEstimatedSeconds,
  PULL_REFRESH_MAX_PX,
  PULL_REFRESH_THRESHOLD_PX,
  resolvePullAction,
} from "@/lib/loading/progress";

describe("Loading progress & timing utilities", () => {
  it("estimates search duration based on complexity and caps maximum delay", () => {
    const simple = estimateSearchOperationMs({
      query: "cat",
      includeFuzzy: false,
      hasFilters: false,
      dictionarySize: 200,
    });
    const complex = estimateSearchOperationMs({
      query: "c*t?",
      includeFuzzy: true,
      hasFilters: true,
      dictionarySize: 1500,
    });

    expect(simple).toBeGreaterThanOrEqual(200);
    expect(complex).toBeGreaterThan(simple);
    expect(complex).toBeLessThanOrEqual(900);
  });

  it("estimates bulk moderation operation duration proportionally", () => {
    expect(estimateBulkOperationMs(0)).toBe(200);
    expect(estimateBulkOperationMs(5)).toBeGreaterThan(estimateBulkOperationMs(1));
    expect(estimateBulkOperationMs(100)).toBeLessThanOrEqual(1800);
  });

  it("computes bounded progress percentages and formats ETA seconds", () => {
    expect(computeProgressPercent(0, 500)).toBe(8);
    const mid = computeProgressPercent(250, 500);
    expect(mid).toBeGreaterThan(8);
    expect(mid).toBeLessThan(99);
    expect(computeProgressPercent(500, 500)).toBe(100);

    expect(formatEstimatedSeconds(420)).toBe("0.4");
    expect(formatEstimatedSeconds(15)).toBe("0.1");
  });
});

describe("Pull-to-refresh gesture helpers", () => {
  it("ignores upward/zero drags and applies rubber-band damping downward", () => {
    expect(calculatePullDistance(0)).toBe(0);
    expect(calculatePullDistance(-40)).toBe(0);

    const smallPull = calculatePullDistance(50);
    const hugePull = calculatePullDistance(900);
    expect(smallPull).toBeGreaterThan(0);
    expect(smallPull).toBeLessThan(50);
    expect(hugePull).toBeLessThanOrEqual(PULL_REFRESH_MAX_PX);
  });

  it("resolves refresh action only once pull threshold is met", () => {
    expect(resolvePullAction(PULL_REFRESH_THRESHOLD_PX - 1)).toBe("cancel");
    expect(resolvePullAction(PULL_REFRESH_THRESHOLD_PX)).toBe("refresh");
    expect(resolvePullAction(PULL_REFRESH_MAX_PX)).toBe("refresh");
  });
});
