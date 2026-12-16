import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import {
  isPasswordStrong,
  safeJsonParse,
  validateEmailInput,
  validateNicknameInput,
} from "@/lib/security/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  mapSupabaseProfileToUserProfile,
  type SupabaseProfileRow,
} from "@/lib/supabase/profile";

const MAX_BODY_BYTES = 4096;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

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
    parsed = safeJsonParse<Record<string, unknown>>(raw, "api-signup");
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

    const rawNickname =
      typeof parsed.nickname === "string" ? parsed.nickname : "";
    const rawEmail = typeof parsed.email === "string" ? parsed.email : "";
    const password = typeof parsed.password === "string" ? parsed.password : "";

    const nickCheck = validateNicknameInput(rawNickname, "api-signup");
    if (!nickCheck.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            nickCheck.errorCode === "unsafe_input"
              ? "unsafe_input"
              : nickCheck.errorCode === "nickname_min"
                ? "nickname_min"
                : "nickname_invalid",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const emailCheck = validateEmailInput(rawEmail, "api-signup");
    if (!emailCheck.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            emailCheck.errorCode === "unsafe_input"
              ? "unsafe_input"
              : "invalid_email",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!isPasswordStrong(password)) {
      return NextResponse.json(
        { ok: false, error: "password_complexity" },
        { status: 400, headers: NO_STORE_HEADERS }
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
    const { data, error } = await supabase.auth.signUp({
      email: emailCheck.value,
      password,
      options: {
        data: {
          nickname: nickCheck.value,
        },
      },
    });

    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes("already registered") || msg.includes("already exists")) {
        return NextResponse.json(
          { ok: false, error: "email_taken" },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }
      if (error.status === 429 || msg.includes("rate")) {
        return NextResponse.json(
          { ok: false, error: "rate_limited" },
          { status: 429, headers: NO_STORE_HEADERS }
        );
      }
      if (msg.includes("password")) {
        return NextResponse.json(
          { ok: false, error: "password_complexity" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!data.user) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Supabase returns an empty identities array when email already exists and confirmation is on
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return NextResponse.json(
        { ok: false, error: "email_taken" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    if (!data.session) {
      return NextResponse.json(
        {
          ok: true,
          requiresEmailConfirmation: true,
          email: data.user.email ?? emailCheck.value,
          user: null,
          token: null,
          hasPassword: true,
        },
        { status: 201, headers: NO_STORE_HEADERS }
      );
    }

    const { data: profileRow } = await supabase
      .from("profiles")
      .select(
        "id, nickname, email, avatar_url, default_language_code, plan_tier, dictionary_role, forum_role, is_superadmin, deleted_at"
      )
      .eq("id", data.user.id)
      .single<SupabaseProfileRow>();

    const user = profileRow
      ? mapSupabaseProfileToUserProfile(profileRow)
      : {
          id: data.user.id,
          nickname: nickCheck.value,
          email: data.user.email ?? emailCheck.value,
          defaultLanguageCode: "en",
          planTier: "free" as const,
          dictionaryRole: "user" as const,
          forumRole: "user" as const,
          isSuperadmin: false,
        };

    return NextResponse.json(
      {
        ok: true,
        user,
        token: data.session.access_token,
        hasPassword: true,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error(
      "[api/auth/signup] Unexpected error:",
      err instanceof Error ? err.message : "unknown"
    );
    return NextResponse.json(
      { ok: false, error: "auth_service_unavailable" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
