import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import {
  safeJsonParse,
  validateLoginIdentifierInput,
} from "@/lib/security/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  mapSupabaseProfileToUserProfile,
  type SupabaseProfileRow,
} from "@/lib/supabase/profile";

const MAX_BODY_BYTES = 4096;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function POST(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    const raw = await request.text();
    if (!raw || raw.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    parsed = safeJsonParse<Record<string, unknown>>(raw, "api-login");
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!parsed || typeof parsed !== "object") {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const identifier =
    typeof parsed.identifier === "string" ? parsed.identifier : "";
  const password = typeof parsed.password === "string" ? parsed.password : "";

  const idCheck = validateLoginIdentifierInput(identifier, "api-login");
  if (!idCheck.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          idCheck.errorCode === "unsafe_input"
            ? "unsafe_input"
            : idCheck.errorCode === "required_identifier"
              ? "required_identifier"
              : "invalid_identifier",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!password) {
    return NextResponse.json(
      { ok: false, error: "invalid_credentials" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "supabase_not_configured" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    let loginEmail = idCheck.value.toLowerCase();

    if (!idCheck.value.includes("@")) {
      const { data: nickMatches, error: nickError } = await supabase
        .from("profiles")
        .select("email, deleted_at")
        .ilike("nickname", escapeLikePattern(idCheck.value))
        .limit(1);

      if (nickError) {
        return NextResponse.json(
          { ok: false, error: "profile_missing" },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }
      const matched = nickMatches?.[0] as
        | { email: string; deleted_at: string | null }
        | undefined;
      if (!matched) {
        return NextResponse.json(
          { ok: false, error: "invalid_credentials" },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }
      if (matched.deleted_at) {
        return NextResponse.json(
          { ok: false, error: "account_deleted" },
          { status: 423, headers: NO_STORE_HEADERS }
        );
      }
      loginEmail = matched.email.trim().toLowerCase();
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: loginEmail,
      password,
    });

    if (error || !data.user || !data.session) {
      const msg = error?.message.toLowerCase() ?? "";
      if (msg.includes("email not confirmed")) {
        return NextResponse.json(
          { ok: false, error: "email_not_confirmed" },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }
      if (error?.status === 429 || msg.includes("rate")) {
        return NextResponse.json(
          { ok: false, error: "rate_limited" },
          { status: 429, headers: NO_STORE_HEADERS }
        );
      }
      if (
        (typeof error?.status === "number" && error.status >= 500) ||
        msg.includes("fetch failed") ||
        msg.includes("network") ||
        msg.includes("api key")
      ) {
        return NextResponse.json(
          { ok: false, error: "auth_service_unavailable" },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { ok: false, error: "invalid_credentials" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select(
        "id, nickname, email, avatar_url, default_language_code, plan_tier, dictionary_role, forum_role, is_superadmin, deleted_at"
      )
      .eq("id", data.user.id)
      .single<SupabaseProfileRow>();

    if (profileRow?.deleted_at) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { ok: false, error: "account_deleted" },
        { status: 423, headers: NO_STORE_HEADERS }
      );
    }

    if (profileError || !profileRow) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { ok: false, error: "profile_missing" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        user: mapSupabaseProfileToUserProfile(profileRow),
        token: data.session.access_token,
        hasPassword: true,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error(
      "[api/auth/login] Unexpected error:",
      err instanceof Error ? err.message : "unknown"
    );
    return NextResponse.json(
      { ok: false, error: "auth_service_unavailable" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
