export const PULL_REFRESH_THRESHOLD_PX = 72;
export const PULL_REFRESH_MAX_PX = 128;

export function estimateSearchOperationMs(params: {
  query: string;
  includeFuzzy: boolean;
  hasFilters: boolean;
  dictionarySize: number;
}): number {
  const trimmed = params.query.trim();
  let ms = 220;
  if (trimmed.includes("*") || trimmed.includes("?")) {
    ms += 140;
  }
  if (params.includeFuzzy) {
    ms += 110;
  }
  if (params.hasFilters) {
    ms += 90;
  }
  if (params.dictionarySize > 500) {
    ms += Math.min(200, Math.round((params.dictionarySize - 500) * 0.08));
  }
  return Math.min(900, ms);
}

export function estimateBulkOperationMs(itemCount: number): number {
  if (itemCount <= 0) return 200;
  return Math.min(1800, 260 + itemCount * 95);
}

export function computeProgressPercent(
  elapsedMs: number,
  totalMs: number
): number {
  if (totalMs <= 0) return 100;
  if (elapsedMs >= totalMs) return 100;
  if (elapsedMs <= 0) return 8;
  const eased = 1 - Math.pow(1 - elapsedMs / totalMs, 1.4);
  return Math.min(98, Math.max(8, Math.round(eased * 100)));
}

export function formatEstimatedSeconds(remainingMs: number): string {
  const clamped = Math.max(100, remainingMs);
  return (clamped / 1000).toFixed(1);
}

export function calculatePullDistance(
  rawDeltaY: number,
  maxPull: number = PULL_REFRESH_MAX_PX
): number {
  if (rawDeltaY <= 0) return 0;
  const damped = maxPull * (1 - Math.exp(-rawDeltaY / 150));
  return Math.min(maxPull, Math.round(damped));
}

export function resolvePullAction(
  pullDistance: number,
  threshold: number = PULL_REFRESH_THRESHOLD_PX
): "refresh" | "cancel" {
  return pullDistance >= threshold ? "refresh" : "cancel";
}
