import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  parsePulseLanguageCode,
  recordDictionarySearchInDb,
} from "@/lib/supabase/pulse";
import {
  searchSupabaseApprovedWords,
  validatePublicSearchRequest,
} from "@/lib/supabase/search";
import { createClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function buildGuestFingerprint(request: NextRequest): string | null {
  const forwarded =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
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

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "supabase_not_configured" },
      { status: 500, headers: NO_STORE_HEADERS }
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

  const validated = validatePublicSearchRequest({
    query: body.query,
    languageCode: body.languageCode,
    exactLength: body.exactLength,
    minFreq: body.minFreq,
    maxFreq: body.maxFreq,
    excludeTerms: body.excludeTerms,
    includeFuzzy: body.includeFuzzy,
    limit: body.limit,
  });

  if (!validated.ok) {
    return NextResponse.json(
      { ok: false, error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const pulseLangParsed = parsePulseLanguageCode(
    body.pulseLanguageCode ?? validated.value.languageCode
  );
  if (!pulseLangParsed.ok) {
    return NextResponse.json(
      { ok: false, error: pulseLangParsed.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const searchRes = await searchSupabaseApprovedWords(
      supabase,
      validated.value
    );

    if (!searchRes.ok) {
      return NextResponse.json(
        { ok: false, error: searchRes.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    let pulseStats = null;
    if (body.logSearch === true) {
      const logQueryText =
        validated.value.query ||
        [
          validated.value.exactLength
            ? `len=${validated.value.exactLength}`
            : "",
          validated.value.minFreq !== undefined
            ? `min=${validated.value.minFreq}`
            : "",
          validated.value.maxFreq !== undefined
            ? `max=${validated.value.maxFreq}`
            : "",
          validated.value.excludeTerms.length > 0
            ? `excl=${validated.value.excludeTerms.join(",")}`
            : "",
        ]
          .filter(Boolean)
          .join(" ")
          .slice(0, 120) ||
        "[filters]";

      try {
        const logged = await recordDictionarySearchInDb(supabase, {
          languageCode: validated.value.languageCode,
          queryText: logQueryText,
          resultCount: searchRes.totalCount,
          pulseLanguageCode: pulseLangParsed.languageCode,
          guestFingerprint: buildGuestFingerprint(request),
        });
        pulseStats = logged.stats;
      } catch {
        // Search results still succeed even if search log RPC is pending migration
      }
    }

    return NextResponse.json(
      {
        ok: true,
        results: searchRes.results,
        totalCount: searchRes.totalCount,
        rollingWindowDays: searchRes.rollingWindowDays,
        pulseStats,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
