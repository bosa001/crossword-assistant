import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import {
  CSV_IMPORT_BATCH_SIZE,
  CSV_USER_MAX_LENGTH,
  parseOptionalImportDate,
} from "@/lib/dictionary/csvImport";
import {
  detectInjectionAttempt,
  sanitizeTextInput,
} from "@/lib/security/validation";
import {
  escapeIlikePattern,
  fetchSubmissionsRegistryPayload,
  mapPgDictionaryError,
  normalizeSubmissionWord,
  requireActiveDictionaryUser,
  validateSupabaseSubmissionInput,
} from "@/lib/supabase/dictionary";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

interface ValidatedImportItem {
  word: string;
  languageCode: string;
  meaning: string;
  userCreatedRaw?: string;
  createdById: string;
  createdAt?: string;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function POST(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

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

  const rawItems = body.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (rawItems.length > CSV_IMPORT_BATCH_SIZE) {
    return NextResponse.json(
      { ok: false, error: "too_many_rows" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const approveNow = body.approveNow === true;
  const includeRegistryPayload = body.includeRegistryPayload !== false;

  try {
    const { data: activeLangRows, error: langErr } = await auth.supabase
      .from("languages")
      .select("code")
      .eq("is_active", true)
      .is("deleted_at", null);

    if (langErr) {
      const mapped = mapPgDictionaryError(langErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    const activeLangSet = new Set(
      (activeLangRows ?? []).map((row) => String(row.code).toLowerCase())
    );

    const validatedItems: ValidatedImportItem[] = [];
    const seenKeys = new Set<string>();
    let skippedDuplicatesCount = 0;

    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
        return NextResponse.json(
          { ok: false, error: "invalid_input" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const itemObj = rawItem as Record<string, unknown>;
      const checked = validateSupabaseSubmissionInput({
        word: itemObj.word,
        meaning: itemObj.meaning,
        languageCode: itemObj.languageCode,
      });

      if (!checked.ok) {
        return NextResponse.json(
          { ok: false, error: checked.error },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      if (!activeLangSet.has(checked.value.languageCode)) {
        return NextResponse.json(
          { ok: false, error: "invalid_language" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const rawUserCreated =
        typeof itemObj.userCreated === "string" ? itemObj.userCreated : "";
      const cleanUserCreated = sanitizeTextInput(rawUserCreated, {
        maxLength: CSV_USER_MAX_LENGTH + 20,
      }).replace(/^@+/, "");
      if (cleanUserCreated && detectInjectionAttempt(cleanUserCreated)) {
        return NextResponse.json(
          { ok: false, error: "unsafe_input" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      if (cleanUserCreated.length > CSV_USER_MAX_LENGTH) {
        return NextResponse.json(
          { ok: false, error: "too_long" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const rawDateCreated =
        typeof itemObj.dateCreated === "string" ? itemObj.dateCreated : "";
      const parsedDateCreated = rawDateCreated
        ? parseOptionalImportDate(rawDateCreated)
        : undefined;
      if (parsedDateCreated === null) {
        return NextResponse.json(
          { ok: false, error: "invalid_input" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const normalizedWord = normalizeSubmissionWord(checked.value.word, "WORD");
      const dedupeKey = `${checked.value.languageCode}:${normalizedWord.toLowerCase()}:${checked.value.meaning.trim().toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) {
        skippedDuplicatesCount += 1;
        continue;
      }
      seenKeys.add(dedupeKey);

      validatedItems.push({
        word: normalizedWord,
        languageCode: checked.value.languageCode,
        meaning: checked.value.meaning,
        userCreatedRaw: cleanUserCreated || undefined,
        createdById: auth.user.id,
        ...(parsedDateCreated ? { createdAt: parsedDateCreated } : {}),
      });
    }

    if (validatedItems.length === 0) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Resolve optional userCreated strings to profile UUIDs (fallback to logged-in user)
    if (validatedItems.some((item) => Boolean(item.userCreatedRaw))) {
      const profileLookup = new Map<string, string>();
      if (auth.user.nickname) {
        profileLookup.set(auth.user.nickname.trim().toLowerCase(), auth.user.id);
      }
      if (auth.user.email) {
        profileLookup.set(auth.user.email.trim().toLowerCase(), auth.user.id);
      }
      profileLookup.set(auth.user.id.toLowerCase(), auth.user.id);

      const profileBatchSize = 1000;
      for (let offset = 0; offset < 10_000; offset += profileBatchSize) {
        const { data: profileRows, error: profileErr } = await auth.supabase
          .from("profiles")
          .select("id, nickname, email")
          .is("deleted_at", null)
          .range(offset, offset + profileBatchSize - 1);

        if (profileErr) {
          const mapped = mapPgDictionaryError(profileErr);
          return NextResponse.json(
            { ok: false, error: mapped.error },
            { status: mapped.status, headers: NO_STORE_HEADERS }
          );
        }

        const rows = profileRows ?? [];
        for (const prof of rows) {
          const profId = String(prof.id);
          profileLookup.set(profId.toLowerCase(), profId);
          if (prof.nickname) {
            profileLookup.set(String(prof.nickname).trim().toLowerCase(), profId);
          }
          if (prof.email) {
            profileLookup.set(String(prof.email).trim().toLowerCase(), profId);
          }
        }

        if (rows.length < profileBatchSize) {
          break;
        }
      }

      for (const item of validatedItems) {
        if (item.userCreatedRaw) {
          item.createdById =
            profileLookup.get(item.userCreatedRaw.toLowerCase()) ??
            auth.user.id;
        }
      }
    }

    // Group unique word records by language_code
    const itemsByLang = new Map<string, ValidatedImportItem[]>();
    for (const item of validatedItems) {
      const list = itemsByLang.get(item.languageCode) ?? [];
      list.push(item);
      itemsByLang.set(item.languageCode, list);
    }

    // Resolve existing non-deleted words per language
    const wordIdMap = new Map<string, { id: number; status: string }>();
    const toWordKey = (lang: string, word: string) =>
      `${lang}:${word.trim().toLowerCase()}`;

    for (const [lang, items] of itemsByLang.entries()) {
      const uniqueWords = Array.from(new Set(items.map((i) => i.word)));
      for (const wordChunk of chunkArray(uniqueWords, 80)) {
        const { data: existingRows, error: lookupErr } = await auth.supabase
          .from("words")
          .select("id, word, status")
          .eq("language_code", lang)
          .is("deleted_at", null)
          .in("word", wordChunk);

        if (lookupErr) {
          const mapped = mapPgDictionaryError(lookupErr);
          return NextResponse.json(
            { ok: false, error: mapped.error },
            { status: mapped.status, headers: NO_STORE_HEADERS }
          );
        }

        for (const row of existingRows ?? []) {
          wordIdMap.set(toWordKey(lang, String(row.word)), {
            id: Number(row.id),
            status: String(row.status),
          });
        }
      }
    }

    if (approveNow) {
      let importedWordsCount = 0;

      // Insert missing words per language; handle case-insensitive collision safely
      for (const [lang, items] of itemsByLang.entries()) {
        const missingWordsMeta = new Map<
          string,
          { word: string; createdById: string; createdAt?: string }
        >();
        for (const item of items) {
          if (wordIdMap.has(toWordKey(lang, item.word))) continue;
          if (!missingWordsMeta.has(item.word)) {
            missingWordsMeta.set(item.word, {
              word: item.word,
              createdById: item.createdById,
              createdAt: item.createdAt,
            });
          }
        }
        const missingWords = Array.from(missingWordsMeta.values());

        for (const wordChunk of chunkArray(missingWords, 60)) {
          const { data: insertedWords, error: insertWordsErr } =
            await auth.supabase
              .from("words")
              .insert(
                wordChunk.map((meta) => ({
                  word: meta.word,
                  language_code: lang,
                  status: "approved",
                  rolling_hits_30d: 0,
                  created_by_id: meta.createdById,
                  ...(meta.createdAt ? { created_at: meta.createdAt } : {}),
                }))
              )
              .select("id, word");

          if (!insertWordsErr && insertedWords) {
            for (const row of insertedWords) {
              wordIdMap.set(toWordKey(lang, String(row.word)), {
                id: Number(row.id),
                status: "approved",
              });
              importedWordsCount += 1;
            }
            continue;
          }

          if (insertWordsErr?.code !== "23505") {
            const mapped = mapPgDictionaryError(insertWordsErr);
            return NextResponse.json(
              { ok: false, error: mapped.error },
              { status: mapped.status, headers: NO_STORE_HEADERS }
            );
          }

          // Fallback individually when a mixed-case row already exists in DB
          for (const meta of wordChunk) {
            const { data: existingCi, error: ciErr } = await auth.supabase
              .from("words")
              .select("id, word, status")
              .eq("language_code", lang)
              .is("deleted_at", null)
              .ilike("word", escapeIlikePattern(meta.word))
              .limit(1)
              .maybeSingle();

            if (ciErr) {
              const mapped = mapPgDictionaryError(ciErr);
              return NextResponse.json(
                { ok: false, error: mapped.error },
                { status: mapped.status, headers: NO_STORE_HEADERS }
              );
            }

            if (existingCi) {
              wordIdMap.set(toWordKey(lang, meta.word), {
                id: Number(existingCi.id),
                status: String(existingCi.status),
              });
              continue;
            }

            const { data: singleWord, error: singleErr } = await auth.supabase
              .from("words")
              .insert({
                word: meta.word,
                language_code: lang,
                status: "approved",
                rolling_hits_30d: 0,
                created_by_id: meta.createdById,
                ...(meta.createdAt ? { created_at: meta.createdAt } : {}),
              })
              .select("id")
              .single<{ id: number }>();

            if (singleErr || !singleWord) {
              const mapped = mapPgDictionaryError(singleErr);
              return NextResponse.json(
                { ok: false, error: mapped.error },
                { status: mapped.status, headers: NO_STORE_HEADERS }
              );
            }

            wordIdMap.set(toWordKey(lang, meta.word), {
              id: Number(singleWord.id),
              status: "approved",
            });
            importedWordsCount += 1;
          }
        }
      }

      // Ensure any matched existing word with non-approved status becomes approved
      const unapprovedWordIds = Array.from(wordIdMap.values())
        .filter((w) => w.status !== "approved")
        .map((w) => w.id);

      for (const idChunk of chunkArray(unapprovedWordIds, 80)) {
        const { error: approveWordErr } = await auth.supabase
          .from("words")
          .update({ status: "approved" })
          .in("id", idChunk);

        if (approveWordErr) {
          const mapped = mapPgDictionaryError(approveWordErr);
          return NextResponse.json(
            { ok: false, error: mapped.error },
            { status: mapped.status, headers: NO_STORE_HEADERS }
          );
        }
      }

      // Fetch existing non-deleted meanings for all target word IDs
      const allWordIds = Array.from(
        new Set(Array.from(wordIdMap.values()).map((w) => w.id))
      );
      const existingMeaningsByWordId = new Map<number, Set<string>>();

      for (const idChunk of chunkArray(allWordIds, 80)) {
        const { data: meaningRows, error: meaningFetchErr } =
          await auth.supabase
            .from("word_meanings")
            .select("word_id, meaning")
            .in("word_id", idChunk)
            .is("deleted_at", null);

        if (meaningFetchErr) {
          const mapped = mapPgDictionaryError(meaningFetchErr);
          return NextResponse.json(
            { ok: false, error: mapped.error },
            { status: mapped.status, headers: NO_STORE_HEADERS }
          );
        }

        for (const row of meaningRows ?? []) {
          const wId = Number(row.word_id);
          const set = existingMeaningsByWordId.get(wId) ?? new Set<string>();
          set.add(String(row.meaning).trim().toLowerCase());
          existingMeaningsByWordId.set(wId, set);
        }
      }

      const meaningsToInsert: Array<{
        word_id: number;
        meaning: string;
        status: "approved";
        created_by_id: string;
        created_at?: string;
      }> = [];

      for (const item of validatedItems) {
        const targetWord = wordIdMap.get(
          toWordKey(item.languageCode, item.word)
        );
        if (!targetWord) continue;

        const normMeaning = item.meaning.trim().toLowerCase();
        const existingSet =
          existingMeaningsByWordId.get(targetWord.id) ?? new Set<string>();

        if (existingSet.has(normMeaning)) {
          skippedDuplicatesCount += 1;
          continue;
        }

        existingSet.add(normMeaning);
        existingMeaningsByWordId.set(targetWord.id, existingSet);
        meaningsToInsert.push({
          word_id: targetWord.id,
          meaning: item.meaning,
          status: "approved",
          created_by_id: item.createdById,
          ...(item.createdAt ? { created_at: item.createdAt } : {}),
        });
      }

      let importedMeaningsCount = 0;
      for (const meaningChunk of chunkArray(meaningsToInsert, 100)) {
        const { data: insertedMeanings, error: insertMeaningsErr } =
          await auth.supabase
            .from("word_meanings")
            .insert(meaningChunk)
            .select("id");

        if (!insertMeaningsErr) {
          importedMeaningsCount += insertedMeanings?.length ?? meaningChunk.length;
          continue;
        }

        if (insertMeaningsErr.code !== "23505") {
          const mapped = mapPgDictionaryError(insertMeaningsErr);
          return NextResponse.json(
            { ok: false, error: mapped.error },
            { status: mapped.status, headers: NO_STORE_HEADERS }
          );
        }

        // Individual fallback if a concurrent meaning collision occurred
        for (const row of meaningChunk) {
          const { error: singleErr } = await auth.supabase
            .from("word_meanings")
            .insert(row);
          if (!singleErr) {
            importedMeaningsCount += 1;
          } else if (singleErr.code === "23505") {
            skippedDuplicatesCount += 1;
          } else {
            const mapped = mapPgDictionaryError(singleErr);
            return NextResponse.json(
              { ok: false, error: mapped.error },
              { status: mapped.status, headers: NO_STORE_HEADERS }
            );
          }
        }
      }

      const payload = includeRegistryPayload
        ? await fetchSubmissionsRegistryPayload(
            auth.supabase,
            auth.user,
            auth.isModerator
          )
        : {};

      return NextResponse.json(
        {
          ok: true,
          mode: "approved",
          importedWordsCount,
          importedMeaningsCount,
          skippedDuplicatesCount,
          ...payload,
        },
        { status: 201, headers: NO_STORE_HEADERS }
      );
    }

    // Mode: Queue as pending submissions
    const pendingRows: Array<{
      language_code: unknown;
      word: unknown;
      meaning: unknown;
    }> = [];
    const pendingBatchSize = 1000;
    let totalPendingCount: number | null = null;

    for (let offset = 0; offset < 50_000; ) {
      const {
        data: pendingBatch,
        error: pendingErr,
        count,
      } = await auth.supabase
        .from("dictionary_submissions")
        .select(
          "language_code, word, meaning",
          offset === 0 ? { count: "exact" } : undefined
        )
        .eq("status", "pending")
        .in("type", ["WORD", "MEANING"])
        .order("id", { ascending: true })
        .range(offset, offset + pendingBatchSize - 1);

      if (pendingErr) {
        const mapped = mapPgDictionaryError(pendingErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }

      if (typeof count === "number") {
        totalPendingCount = count;
      }

      const batch = pendingBatch ?? [];
      if (batch.length === 0) {
        break;
      }

      pendingRows.push(...batch);
      offset += batch.length;

      if (totalPendingCount !== null) {
        if (offset >= totalPendingCount) {
          break;
        }
      } else if (batch.length < pendingBatchSize) {
        break;
      }
    }

    const pendingKeys = new Set(
      pendingRows.map(
        (r) =>
          `${String(r.language_code).toLowerCase()}:${String(r.word).trim().toLowerCase()}:${String(r.meaning).trim().toLowerCase()}`
      )
    );

    const submissionsToInsert: Array<{
      type: "WORD" | "MEANING";
      word: string;
      language_code: string;
      meaning: string;
      status: "pending";
      submitted_by_id: string;
      existing_word_id: number | null;
      created_at?: string;
    }> = [];

    for (const item of validatedItems) {
      const pendingKey = `${item.languageCode}:${item.word.toLowerCase()}:${item.meaning.trim().toLowerCase()}`;
      if (pendingKeys.has(pendingKey)) {
        skippedDuplicatesCount += 1;
        continue;
      }
      pendingKeys.add(pendingKey);

      const existingWord = wordIdMap.get(
        toWordKey(item.languageCode, item.word)
      );
      submissionsToInsert.push({
        type: existingWord ? "MEANING" : "WORD",
        word: item.word,
        language_code: item.languageCode,
        meaning: item.meaning,
        status: "pending",
        submitted_by_id: item.createdById,
        existing_word_id: existingWord ? existingWord.id : null,
        ...(item.createdAt ? { created_at: item.createdAt } : {}),
      });
    }

    let importedSubmissionsCount = 0;
    for (const chunk of chunkArray(submissionsToInsert, 100)) {
      const { data: insertedRows, error: insertSubErr } = await auth.supabase
        .from("dictionary_submissions")
        .insert(chunk)
        .select("id");

      if (insertSubErr) {
        const mapped = mapPgDictionaryError(insertSubErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }

      importedSubmissionsCount += insertedRows?.length ?? chunk.length;
    }

    const payload = includeRegistryPayload
      ? await fetchSubmissionsRegistryPayload(
          auth.supabase,
          auth.user,
          auth.isModerator
        )
      : {};

    return NextResponse.json(
      {
        ok: true,
        mode: "pending",
        importedSubmissionsCount,
        skippedDuplicatesCount,
        ...payload,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
