import { NextRequest, NextResponse } from "next/server";
import { getInitialDictionaryConfig } from "@/lib/config/dictionaryConfig";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  fetchDictionaryPulseFromDb,
  parsePulseLanguageCode,
} from "@/lib/supabase/pulse";
import { createClient } from "@/lib/supabase/server";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const langParam = request.nextUrl.searchParams.get("lang");
  const parsedLang = parsePulseLanguageCode(langParam);

  if (!parsedLang.ok) {
    return NextResponse.json(
      { ok: false, error: parsedLang.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!isSupabaseConfigured()) {
    const fallbackConfig = getInitialDictionaryConfig();
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: false,
        stats: {
          languageCode: parsedLang.languageCode,
          totalWords: 0,
          wordsAdded30d: 0,
          searches30d: 0,
          rollingWindowDays: fallbackConfig.rollingWindowDays,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const result = await fetchDictionaryPulseFromDb(
      supabase,
      parsedLang.languageCode
    );
    return NextResponse.json(
      {
        ok: true,
        supabaseConfigured: true,
        stats: result.stats,
        needsMigration: Boolean(result.needsMigration),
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
