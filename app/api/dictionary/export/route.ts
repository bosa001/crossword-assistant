import { NextRequest, NextResponse } from "next/server";
import {
  EXPORT_MAX_WORDS,
  attachFrequencyTierToWords,
  buildApprovedCsvExport,
  buildApprovedJsonExport,
  buildSubmissionsCsvExport,
  buildSubmissionsJsonExport,
  filterApprovedWordsForExport,
  filterSubmissionsForExport,
  flattenApprovedWordsToRows,
  parseWordLengthRange,
  sanitizeExportSearchQuery,
  type ExportColumnsMode,
  type ExportFormat,
  type ExportFrequencyFilter,
  type ExportSource,
} from "@/lib/dictionary/exportUtils";
import {
  detectInjectionAttempt,
  sanitizeTextInput,
} from "@/lib/security/validation";
import {
  fetchSubmissionsRegistryPayload,
  mapPgDictionaryError,
  mapSupabaseWordRow,
  parseMeaningCountFilter,
  requireActiveDictionaryUser,
  type SupabaseWordRow,
} from "@/lib/supabase/dictionary";
import { fetchPublicLanguagesConfig } from "@/lib/supabase/languages";
import type {
  SubmissionStatus,
  SubmissionType,
  WordEntry,
} from "@/lib/types/domain";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const LANGUAGE_CODE_REGEX = /^[a-z0-9-]{2,8}$/;
const ISO_DAY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const VALID_SOURCES = new Set<ExportSource>(["approved", "submissions"]);
const VALID_FORMATS = new Set<ExportFormat>([
  "csv_semicolon",
  "csv_comma",
  "json",
]);
const VALID_COLUMNS = new Set<ExportColumnsMode>(["standard", "extended"]);
const VALID_FREQS = new Set<ExportFrequencyFilter>([
  "all",
  "high",
  "med",
  "low",
]);
const VALID_STATUSES = new Set<"all" | SubmissionStatus>([
  "all",
  "pending",
  "approved",
  "declined",
]);
const VALID_TYPES = new Set<"all" | SubmissionType>([
  "all",
  "WORD",
  "MEANING",
  "EDIT_WORD",
  "DELETE_WORD",
  "EDIT_MEANING",
  "DELETE_MEANING",
]);

export async function GET(request: NextRequest) {
  const auth = await requireActiveDictionaryUser();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  if (!auth.isModerator) {
    return NextResponse.json(
      { ok: false, error: "moderator_required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const sp = request.nextUrl.searchParams;
  const source = (sp.get("source") || "approved") as ExportSource;
  const format = (sp.get("format") || "csv_semicolon") as ExportFormat;
  const columns = (sp.get("columns") || "standard") as ExportColumnsMode;
  const rawLang = (sp.get("lang") || "all").trim().toLowerCase();
  const freq = (sp.get("freq") || "all") as ExportFrequencyFilter;
  const status = (sp.get("status") || "all") as "all" | SubmissionStatus;
  const type = (sp.get("type") || "all") as "all" | SubmissionType;
  const dateFrom = (sp.get("dateFrom") || "").trim();
  const dateTo = (sp.get("dateTo") || "").trim();
  const isPreview = sp.get("preview") === "1";

  if (
    !VALID_SOURCES.has(source) ||
    !VALID_FORMATS.has(format) ||
    !VALID_COLUMNS.has(columns) ||
    !VALID_FREQS.has(freq) ||
    !VALID_STATUSES.has(status) ||
    !VALID_TYPES.has(type)
  ) {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (rawLang !== "all" && !LANGUAGE_CODE_REGEX.test(rawLang)) {
    return NextResponse.json(
      { ok: false, error: "invalid_language" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (
    (dateFrom && !ISO_DAY_REGEX.test(dateFrom)) ||
    (dateTo && !ISO_DAY_REGEX.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const queryCheck = sanitizeExportSearchQuery(sp.get("q"));
  if (!queryCheck.ok) {
    return NextResponse.json(
      { ok: false, error: queryCheck.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const userQueryCheck = sanitizeExportSearchQuery(sp.get("userQuery"));
  if (!userQueryCheck.ok) {
    return NextResponse.json(
      { ok: false, error: userQueryCheck.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawUsersParam = sp.get("users") ?? "";
  const userCreatedUsers: string[] = [];
  if (rawUsersParam.trim()) {
    for (const part of rawUsersParam.split(",").slice(0, 20)) {
      const cleanUser = sanitizeTextInput(part, { maxLength: 64 })
        .replace(/^@+/, "")
        .trim();
      if (!cleanUser) continue;
      if (detectInjectionAttempt(cleanUser)) {
        return NextResponse.json(
          { ok: false, error: "unsafe_input" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      userCreatedUsers.push(cleanUser);
    }
  }

  const lengthRange = parseWordLengthRange(sp.get("minLen"), sp.get("maxLen"));
  if (!lengthRange.ok) {
    return NextResponse.json(
      { ok: false, error: lengthRange.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const meaningRange = parseMeaningCountFilter(
    sp.get("minMeanings"),
    sp.get("maxMeanings")
  );
  if (!meaningRange.ok) {
    return NextResponse.json(
      { ok: false, error: meaningRange.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    if (source === "submissions") {
      const registry = await fetchSubmissionsRegistryPayload(
        auth.supabase,
        auth.user,
        auth.isModerator
      );
      const filteredRows = filterSubmissionsForExport(registry.submissions, {
        languageCode: rawLang,
        query: queryCheck.value,
        status,
        type,
        dateFrom,
        dateTo,
        userCreatedUsers,
        userCreatedQuery: userQueryCheck.value,
      });

      if (isPreview) {
        return NextResponse.json(
          {
            ok: true,
            source,
            totalWords: filteredRows.length,
            totalRows: filteredRows.length,
            previewRows: filteredRows.slice(0, 10),
          },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }

      const todayStamp = new Date().toISOString().slice(0, 10);
      const langSlug = rawLang === "all" ? "all" : rawLang;
      const ext = format === "json" ? "json" : "csv";
      const fileName = `crossword-submissions-${langSlug}-${todayStamp}.${ext}`;

      const body =
        format === "json"
          ? buildSubmissionsJsonExport(filteredRows)
          : `\uFEFF${buildSubmissionsCsvExport(filteredRows, {
              delimiter: format === "csv_comma" ? "," : ";",
            })}`;

      return new NextResponse(body, {
        status: 200,
        headers: {
          ...NO_STORE_HEADERS,
          "Content-Type":
            format === "json"
              ? "application/json; charset=utf-8"
              : "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${fileName}"`,
        },
      });
    }

    // Source: approved dictionary
    const dictConfig = await fetchPublicLanguagesConfig(auth.supabase);
    const rawWordRows: SupabaseWordRow[] = [];
    const authorIdSet = new Set<string>();
    const batchSize = 1000;

    for (let offset = 0; offset < EXPORT_MAX_WORDS; offset += batchSize) {
      let queryBuilder = auth.supabase
        .from("words")
        .select(
          "id, word, length, language_code, status, rolling_hits_30d, created_by_id, created_at, deleted_at, word_meanings(id, word_id, meaning, status, created_by_id, created_at, deleted_at)"
        )
        .eq("status", "approved")
        .is("deleted_at", null);

      if (rawLang !== "all") {
        queryBuilder = queryBuilder.eq("language_code", rawLang);
      }
      if (lengthRange.min !== undefined) {
        queryBuilder = queryBuilder.gte("length", lengthRange.min);
      }
      if (lengthRange.max !== undefined) {
        queryBuilder = queryBuilder.lte("length", lengthRange.max);
      }

      const { data: batchRows, error: batchErr } = await queryBuilder
        .order("language_code", { ascending: true })
        .order("word", { ascending: true })
        .range(offset, offset + batchSize - 1);

      if (batchErr) {
        const mapped = mapPgDictionaryError(batchErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }

      const rows = (batchRows ?? []) as SupabaseWordRow[];
      for (const row of rows) {
        rawWordRows.push(row);
        if (row.created_by_id) {
          authorIdSet.add(String(row.created_by_id));
        }
        for (const meaningRow of row.word_meanings ?? []) {
          if (meaningRow.created_by_id) {
            authorIdSet.add(String(meaningRow.created_by_id));
          }
        }
      }

      if (rows.length < batchSize) {
        break;
      }
    }

    const authorNicknames = new Map<string, string>();
    authorNicknames.set(auth.user.id, auth.user.nickname);
    const authorIds = Array.from(authorIdSet);
    for (let i = 0; i < authorIds.length; i += 100) {
      const idChunk = authorIds.slice(i, i + 100);
      const { data: profileRows, error: profileErr } = await auth.supabase
        .from("profiles")
        .select("id, nickname")
        .in("id", idChunk);

      if (profileErr) {
        const mapped = mapPgDictionaryError(profileErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }

      for (const prof of profileRows ?? []) {
        if (prof.id && prof.nickname) {
          authorNicknames.set(String(prof.id), String(prof.nickname));
        }
      }
    }

    const allWords: WordEntry[] = rawWordRows.map((row) =>
      mapSupabaseWordRow(row, authorNicknames)
    );

    const wordsWithTier = attachFrequencyTierToWords(
      allWords,
      dictConfig.languages
    );
    const filteredWords = filterApprovedWordsForExport(wordsWithTier, {
      languageCode: rawLang,
      query: queryCheck.value,
      minLength: lengthRange.min,
      maxLength: lengthRange.max,
      minMeanings: meaningRange.min,
      maxMeanings: meaningRange.max,
      frequency: freq,
      userCreatedUsers,
      userCreatedQuery: userQueryCheck.value,
    });
    const flattenedRows = flattenApprovedWordsToRows(filteredWords);

    if (isPreview) {
      return NextResponse.json(
        {
          ok: true,
          source,
          totalWords: filteredWords.filter((w) => w.meanings.length > 0).length,
          totalRows: flattenedRows.length,
          previewRows: flattenedRows.slice(0, 10),
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const todayStamp = new Date().toISOString().slice(0, 10);
    const langSlug = rawLang === "all" ? "all" : rawLang;
    const ext = format === "json" ? "json" : "csv";
    const fileName = `crossword-dictionary-${langSlug}-${todayStamp}.${ext}`;

    const body =
      format === "json"
        ? buildApprovedJsonExport(filteredWords, columns)
        : `\uFEFF${buildApprovedCsvExport(flattenedRows, {
            delimiter: format === "csv_comma" ? "," : ";",
            columns,
          })}`;

    return new NextResponse(body, {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        "Content-Type":
          format === "json"
            ? "application/json; charset=utf-8"
            : "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
