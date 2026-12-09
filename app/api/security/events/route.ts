import { NextRequest, NextResponse } from "next/server";
import type {
  SecurityEventSeverity,
  SecurityEventType,
} from "@/lib/security/monitoring";
import { safeJsonParse, sanitizePlainOutput } from "@/lib/security/validation";

const MAX_EVENT_BODY_BYTES = 8192;

const ALLOWED_TYPES = new Set<SecurityEventType>([
  "injection_blocked",
  "invalid_input",
  "unsafe_url",
  "unsafe_redirect",
  "invalid_upload",
  "storage_tamper",
  "csp_violation",
  "rate_limit",
  "runtime_error",
]);

const ALLOWED_SEVERITIES = new Set<SecurityEventSeverity>([
  "low",
  "medium",
  "high",
]);

interface NormalizedEvent {
  type: SecurityEventType;
  severity: SecurityEventSeverity;
  source: string;
  detail: string;
  path?: string;
  receivedAt: string;
}

function normalizeIncomingPayload(
  parsed: unknown
): NormalizedEvent | null {
  if (!parsed || typeof parsed !== "object") return null;

  // Browser Reporting API v1 array payload (`application/reports+json`)
  if (Array.isArray(parsed)) {
    const first = parsed[0];
    if (!first || typeof first !== "object") return null;
    const item = first as Record<string, unknown>;
    const body =
      item.body && typeof item.body === "object"
        ? (item.body as Record<string, unknown>)
        : {};
    const directive = sanitizePlainOutput(
      String(body.effectiveDirective ?? body.violatedDirective ?? "csp"),
      64
    );
    const blocked = sanitizePlainOutput(String(body.blockedURL ?? ""), 120);
    return {
      type: "csp_violation",
      severity: "high",
      source: "browser-reporting-api",
      detail: `${directive}${blocked ? `: ${blocked}` : ""}`.slice(0, 240),
      path: item.url ? sanitizePlainOutput(String(item.url), 120) : undefined,
      receivedAt: new Date().toISOString(),
    };
  }

  const record = parsed as Record<string, unknown>;

  // Legacy `report-uri` CSP payload
  if (record["csp-report"] && typeof record["csp-report"] === "object") {
    const report = record["csp-report"] as Record<string, unknown>;
    const directive = sanitizePlainOutput(
      String(
        report["effective-directive"] ?? report["violated-directive"] ?? "csp"
      ),
      64
    );
    const blocked = sanitizePlainOutput(
      String(report["blocked-uri"] ?? ""),
      120
    );
    return {
      type: "csp_violation",
      severity: "high",
      source: "browser-csp-report",
      detail: `${directive}${blocked ? `: ${blocked}` : ""}`.slice(0, 240),
      path: report["document-uri"]
        ? sanitizePlainOutput(String(report["document-uri"]), 120)
        : undefined,
      receivedAt: new Date().toISOString(),
    };
  }

  // Application security monitor payload
  const rawType = typeof record.type === "string" ? record.type : "";
  if (!ALLOWED_TYPES.has(rawType as SecurityEventType)) {
    return null;
  }

  const rawSeverity =
    typeof record.severity === "string" ? record.severity : "medium";
  const severity = ALLOWED_SEVERITIES.has(rawSeverity as SecurityEventSeverity)
    ? (rawSeverity as SecurityEventSeverity)
    : "medium";

  const source = sanitizePlainOutput(String(record.source ?? "client"), 64);
  const detail = sanitizePlainOutput(String(record.detail ?? ""), 240);
  if (!source || !detail) return null;

  return {
    type: rawType as SecurityEventType,
    severity,
    source,
    detail,
    path:
      typeof record.path === "string"
        ? sanitizePlainOutput(record.path, 120)
        : undefined,
    receivedAt: new Date().toISOString(),
  };
}

export async function POST(request: NextRequest) {
  try {
    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const len = Number(contentLengthHeader);
      if (Number.isFinite(len) && len > MAX_EVENT_BODY_BYTES) {
        return NextResponse.json(
          { error: "Payload too large" },
          { status: 413, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    const rawText = await request.text();
    if (!rawText || rawText.length > MAX_EVENT_BODY_BYTES) {
      return NextResponse.json(
        { error: rawText.length > MAX_EVENT_BODY_BYTES ? "Payload too large" : "Empty payload" },
        {
          status: rawText.length > MAX_EVENT_BODY_BYTES ? 413 : 400,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    const parsed = safeJsonParse<unknown>(rawText, "security-events-api");
    const normalized = normalizeIncomingPayload(parsed);
    if (!normalized) {
      return NextResponse.json(
        { error: "Invalid security event payload" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    console.warn("[security-monitor]", JSON.stringify(normalized));

    return NextResponse.json(
      { accepted: true },
      { status: 202, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to process security event" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
}
