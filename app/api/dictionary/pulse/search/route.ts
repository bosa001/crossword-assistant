import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  recordDictionarySearchInDb,
  validatePulseSearchInput,
} from "@/lib/supabase/pulse";
import { createClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function buildGuestFingerprint(request: NextRequest): string | null {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const ua = request.headers.get("user-agent") ?? "";
  if (!forwarded && !ua) return null;
  return crypto
    .createHash("sha256")
    .update(`${forwarded}|${ua}`)
    .digest("hex")
    .slice(0, 32);
}

export async function POST(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const validated = validatePulseSearchInput({
    languageCode: body.languageCode,
    queryText: body.queryText,
    resultCount: body.resultCount,
    pulseLanguageCode: body.pulseLanguageCode,
  });

  if (!validated.ok) {
    return NextResponse.json(
      { ok: false, error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: false,
        recorded: false,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const result = await recordDictionarySearchInDb(supabase, {
      ...validated.value,
      guestFingerprint: buildGuestFingerprint(request),
    });

    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: true,
        recorded: result.recorded,
        stats: result.stats,
        needsMigration: Boolean(result.needsMigration),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message.toLowerCase() : "";
    if (message.includes("invalid or inactive dictionary language")) {
      return NextResponse.json(
        { ok: false, error: "invalid_language" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
