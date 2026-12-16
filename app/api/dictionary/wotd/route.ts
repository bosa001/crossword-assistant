import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  fetchWordOfTheDayFromDb,
  parseWotdLanguageCode,
} from "@/lib/supabase/search";
import { createClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsedLang = parseWotdLanguageCode(searchParams.get("lang"));
  if (!parsedLang.ok) {
    return NextResponse.json(
      { ok: false, error: parsedLang.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: false,
        languageCode: parsedLang.languageCode,
        wordOfTheDay: null,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const wordOfTheDay = await fetchWordOfTheDayFromDb(
      supabase,
      parsedLang.languageCode
    );
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: true,
        languageCode: parsedLang.languageCode,
        wordOfTheDay,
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
