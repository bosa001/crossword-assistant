import { NextRequest, NextResponse } from "next/server";
import {
  findLiveDuplicateWordInDb,
  parseMeaningCountFilter,
  requireActiveDictionaryUser,
  searchLiveApprovedWordsInDb,
} from "@/lib/supabase/dictionary";
import { fetchPublicLanguagesConfig } from "@/lib/supabase/languages";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const auth = await requireActiveDictionaryUser();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  const mode = request.nextUrl.searchParams.get("mode") || "lookup";
  const lang = request.nextUrl.searchParams.get("lang") || "all";

  try {
    if (mode === "duplicate") {
      const word = request.nextUrl.searchParams.get("word") || "";
      if (!word.trim()) {
        return NextResponse.json(
          { ok: true, duplicate: null },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }

      const dictConfig = await fetchPublicLanguagesConfig(auth.supabase);
      const duplicate = await findLiveDuplicateWordInDb(
        auth.supabase,
        word,
        lang,
        dictConfig.languages
      );

      return NextResponse.json(
        { ok: true, duplicate },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    if (!auth.isModerator) {
      return NextResponse.json(
        { ok: false, error: "moderator_required" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const query = request.nextUrl.searchParams.get("q") || "";
    const rawMinMeanings = request.nextUrl.searchParams.get("minMeanings");
    const rawMaxMeanings = request.nextUrl.searchParams.get("maxMeanings");
    const range = parseMeaningCountFilter(rawMinMeanings, rawMaxMeanings);
    if (!range.ok) {
      return NextResponse.json(
        { ok: false, error: range.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const hasMeaningFilter =
      range.min !== undefined || range.max !== undefined;

    if (!query.trim() && !hasMeaningFilter) {
      return NextResponse.json(
        { ok: true, words: [] },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const words = await searchLiveApprovedWordsInDb(
      auth.supabase,
      query,
      lang,
      { minMeanings: range.min, maxMeanings: range.max }
    );

    return NextResponse.json(
      { ok: true, words },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
