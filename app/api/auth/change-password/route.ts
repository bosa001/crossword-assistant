import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { isPasswordStrong, safeJsonParse } from "@/lib/security/validation";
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

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "supabase_not_configured" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user || !user.email) {
      return NextResponse.json(
        { ok: false, error: "unauthorized" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const raw = await request.text();
    if (!raw || raw.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsed = safeJsonParse<Record<string, unknown>>(
      raw,
      "api-change-password"
    );
    if (!parsed || typeof parsed !== "object") {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const currentPassword =
      typeof parsed.currentPassword === "string" ? parsed.currentPassword : "";
    const newPassword =
      typeof parsed.newPassword === "string" ? parsed.newPassword : "";

    if (!currentPassword) {
      return NextResponse.json(
        { ok: false, error: "invalid_current_password" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!isPasswordStrong(newPassword)) {
      return NextResponse.json(
        { ok: false, error: "password_complexity" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { error: verifyError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
    });
    if (verifyError) {
      return NextResponse.json(
        { ok: false, error: "invalid_current_password" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });
    if (updateError) {
      return NextResponse.json(
        { ok: false, error: "password_complexity" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data: profileRow } = await supabase
      .from("profiles")
      .select(
        "id, nickname, email, avatar_url, default_language_code, plan_tier, dictionary_role, forum_role, is_superadmin, deleted_at"
      )
      .eq("id", user.id)
      .single<SupabaseProfileRow>();

    return NextResponse.json(
      {
        ok: true,
        user: profileRow ? mapSupabaseProfileToUserProfile(profileRow) : null,
        hasPassword: true,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error(
      "[api/auth/change-password] Unexpected error:",
      err instanceof Error ? err.message : "unknown"
    );
    return NextResponse.json(
      { ok: false, error: "auth_service_unavailable" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
