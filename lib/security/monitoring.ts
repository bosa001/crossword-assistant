export type SecurityEventType =
  | "injection_blocked"
  | "invalid_input"
  | "unsafe_url"
  | "unsafe_redirect"
  | "invalid_upload"
  | "storage_tamper"
  | "csp_violation"
  | "rate_limit"
  | "runtime_error";

export type SecurityEventSeverity = "low" | "medium" | "high";

export interface SecurityEventInput {
  type: SecurityEventType;
  severity?: SecurityEventSeverity;
  source: string;
  detail: string;
  path?: string;
}

export interface SecurityEventRecord {
  type: SecurityEventType;
  severity: SecurityEventSeverity;
  source: string;
  detail: string;
  path?: string;
  timestamp: string;
}

const MAX_BUFFERED_EVENTS = 50;
const DEDUPE_WINDOW_MS = 2000;

const recentEventsBuffer: SecurityEventRecord[] = [];
const recentDedupeMap = new Map<string, number>();

function defaultSeverityForType(type: SecurityEventType): SecurityEventSeverity {
  switch (type) {
    case "injection_blocked":
    case "csp_violation":
    case "storage_tamper":
      return "high";
    case "unsafe_url":
    case "unsafe_redirect":
    case "invalid_upload":
    case "rate_limit":
    case "runtime_error":
      return "medium";
    case "invalid_input":
    default:
      return "low";
  }
}

function sanitizeEventField(raw: string, maxLength: number): string {
  return raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function recordSecurityEvent(input: SecurityEventInput): void {
  const source = sanitizeEventField(input.source || "unknown", 64);
  const detail = sanitizeEventField(input.detail || "blocked", 240);
  const path = input.path
    ? sanitizeEventField(input.path, 120)
    : typeof window !== "undefined" && window.location?.pathname
      ? sanitizeEventField(window.location.pathname, 120)
      : undefined;

  const dedupeKey = `${input.type}|${source}|${detail}`;
  const nowMs = Date.now();
  const prevMs = recentDedupeMap.get(dedupeKey);
  if (prevMs !== undefined && nowMs - prevMs < DEDUPE_WINDOW_MS) {
    return;
  }
  recentDedupeMap.set(dedupeKey, nowMs);
  if (recentDedupeMap.size > 200) {
    const oldestKey = recentDedupeMap.keys().next().value;
    if (oldestKey) recentDedupeMap.delete(oldestKey);
  }

  const record: SecurityEventRecord = {
    type: input.type,
    severity: input.severity ?? defaultSeverityForType(input.type),
    source,
    detail,
    path,
    timestamp: new Date(nowMs).toISOString(),
  };

  recentEventsBuffer.unshift(record);
  if (recentEventsBuffer.length > MAX_BUFFERED_EVENTS) {
    recentEventsBuffer.length = MAX_BUFFERED_EVENTS;
  }

  if (typeof window === "undefined") {
    if (process.env.NODE_ENV !== "test") {
      console.warn("[security-monitor]", JSON.stringify(record));
    }
    return;
  }

  const origin = window.location?.origin ?? "";
  if (!origin.startsWith("http")) {
    return;
  }

  try {
    const body = JSON.stringify(record);
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      const sent = navigator.sendBeacon("/api/security/events", blob);
      if (sent) return;
    }
    if (typeof fetch === "function") {
      void fetch("/api/security/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {
        // Never disrupt user workflows if monitoring endpoint is unreachable
      });
    }
  } catch {
    // Ignore client telemetry transport errors
  }
}

export function getRecentSecurityEvents(): readonly SecurityEventRecord[] {
  return [...recentEventsBuffer];
}

export function clearSecurityEventsForTests(): void {
  recentEventsBuffer.length = 0;
  recentDedupeMap.clear();
}
