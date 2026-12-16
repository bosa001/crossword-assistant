import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import {
  fetchAdminLanguagesRegistry,
  mapPgLanguageError,
  parseStrictPositiveInt,
  requireSuperadminContext,
} from "@/lib/supabase/languages";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const auth = await requireSuperadminContext();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  const { id: rawId } = await context.params;
  const languageId = parseStrictPositiveInt(rawId);
  if (languageId === null) {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { data: target, error: targetErr } = await auth.supabase
      .from("languages")
      .select("id, code")
      .eq("id", languageId)
      .is("deleted_at", null)
      .maybeSingle<{ id: number; code: string }>();

    if (targetErr) {
      const mapped = mapPgLanguageError(targetErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (!target) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // Delete word-of-the-day entries for this language
    const { count: clearedWotdCount, error: wotdDelErr } = await auth.supabase
      .from("word_of_the_day")
      .delete({ count: "exact" })
      .eq("language_code", target.code);

    if (wotdDelErr) {
      const mapped = mapPgLanguageError(wotdDelErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    // Delete live words for this language (word_meanings cascades via ON DELETE CASCADE).
    // dictionary_submissions, languages, search_logs, and forum_categories remain intact.
    const { count: clearedWordCount, error: wordsDelErr } = await auth.supabase
      .from("words")
      .delete({ count: "exact" })
      .eq("language_code", target.code);

    if (wordsDelErr) {
      const mapped = mapPgLanguageError(wordsDelErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    const registry = await fetchAdminLanguagesRegistry(auth.supabase);
    return NextResponse.json(
      {
        ok: true,
        clearedCode: target.code,
        clearedWordCount: clearedWordCount ?? 0,
        clearedWotdCount: clearedWotdCount ?? 0,
        registry,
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
