import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { sanitizeTextInput } from "@/lib/security/validation";
import {
  SUPABASE_MEANING_MAX_LENGTH,
  SUPABASE_WORD_MAX_LENGTH,
  type SupabaseSubmissionRow,
  VALID_SUBMISSION_TYPES,
  deleteSubmissionsBatch,
  fetchSubmissionsRegistryPayload,
  isEditorialSubmissionType,
  mapPgDictionaryError,
  normalizeSubmissionWord,
  parseStrictPositiveInt,
  requireActiveDictionaryUser,
  validateSupabaseSubmissionInput,
} from "@/lib/supabase/dictionary";
import type { SubmissionStatus, SubmissionType } from "@/lib/types/domain";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function isSubmissionType(raw: unknown): raw is SubmissionType {
  return (
    typeof raw === "string" &&
    VALID_SUBMISSION_TYPES.includes(raw as SubmissionType)
  );
}

function isSubmissionStatus(raw: unknown): raw is SubmissionStatus {
  return raw === "pending" || raw === "approved" || raw === "declined";
}

export async function GET() {
  const auth = await requireActiveDictionaryUser();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const payload = await fetchSubmissionsRegistryPayload(
      auth.supabase,
      auth.user,
      auth.isModerator
    );
    return NextResponse.json(
      { ok: true, ...payload },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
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

  const type = body.type;
  if (!isSubmissionType(type)) {
    return NextResponse.json(
      { ok: false, error: "invalid_input" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const isEditorial = isEditorialSubmissionType(type);
  if (isEditorial && !auth.isModerator) {
    return NextResponse.json(
      { ok: false, error: "moderator_required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const allowEmptyMeaning = type === "EDIT_WORD" || type === "DELETE_WORD";
  const validated = validateSupabaseSubmissionInput({
    word: body.word,
    meaning: body.meaning,
    languageCode: body.languageCode,
    allowEmptyMeaning,
  });

  if (!validated.ok) {
    return NextResponse.json(
      { ok: false, error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const word = normalizeSubmissionWord(validated.value.word, type);
  const { meaning, languageCode } = validated.value;
  const desiredStatus: SubmissionStatus =
    isEditorial && auth.isModerator && body.status === "approved"
      ? "approved"
      : "pending";

  const existingWordId =
    body.existingWordId !== undefined && body.existingWordId !== null
      ? parseStrictPositiveInt(body.existingWordId)
      : null;
  const targetMeaningId =
    body.targetMeaningId !== undefined && body.targetMeaningId !== null
      ? parseStrictPositiveInt(body.targetMeaningId)
      : null;

  const previousWord =
    typeof body.previousWord === "string"
      ? sanitizeTextInput(body.previousWord, {
          maxLength: SUPABASE_WORD_MAX_LENGTH,
        }) || null
      : null;
  const previousMeaning =
    typeof body.previousMeaning === "string"
      ? sanitizeTextInput(body.previousMeaning, {
          maxLength: SUPABASE_MEANING_MAX_LENGTH,
          multiline: true,
        }) || null
      : null;

  try {
    let langQuery = auth.supabase
      .from("languages")
      .select("code")
      .eq("code", languageCode)
      .is("deleted_at", null);

    if (!isEditorial) {
      langQuery = langQuery.eq("is_active", true);
    }

    const { data: langRow, error: langErr } = await langQuery.maybeSingle<{
      code: string;
    }>();

    if (langErr) {
      const mapped = mapPgDictionaryError(langErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (!langRow) {
      return NextResponse.json(
        { ok: false, error: "invalid_language" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Insert as 'pending' first so submissions_insert_active_user RLS passes
    // and the monthly quota trigger validates before any moderator approval transition.
    const { data: insertedRow, error: insertErr } = await auth.supabase
      .from("dictionary_submissions")
      .insert({
        type,
        word,
        language_code: languageCode,
        meaning,
        status: "pending",
        submitted_by_id: auth.user.id,
        existing_word_id: existingWordId,
        target_meaning_id: targetMeaningId,
        previous_word: previousWord,
        previous_meaning: previousMeaning,
      })
      .select("id")
      .single<{ id: number }>();

    if (insertErr || !insertedRow) {
      const mapped = mapPgDictionaryError(insertErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (desiredStatus === "approved") {
      const { error: approveErr } = await auth.supabase
        .from("dictionary_submissions")
        .update({
          status: "approved",
          reviewed_by_id: auth.user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", insertedRow.id);

      if (approveErr) {
        const mapped = mapPgDictionaryError(approveErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }
    }

    const payload = await fetchSubmissionsRegistryPayload(
      auth.supabase,
      auth.user,
      auth.isModerator
    );

    return NextResponse.json(
      { ok: true, id: Number(insertedRow.id), ...payload },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(request: NextRequest) {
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

  try {
    // 1. Bulk moderation status change
    if (Array.isArray(body.ids)) {
      if (!auth.isModerator) {
        return NextResponse.json(
          { ok: false, error: "moderator_required" },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }
      if (!isSubmissionStatus(body.status) || body.ids.length === 0) {
        return NextResponse.json(
          { ok: false, error: "invalid_input" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      if (body.ids.length > 10_000) {
        return NextResponse.json(
          { ok: false, error: "invalid_input" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const parsedIds: number[] = [];
      for (const rawId of body.ids) {
        const parsedId = parseStrictPositiveInt(rawId);
        if (parsedId === null) {
          return NextResponse.json(
            { ok: false, error: "invalid_input" },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        parsedIds.push(parsedId);
      }

      const nextStatus = body.status;
      const includeRegistryPayload = body.includeRegistryPayload !== false;
      const reviewedAt = nextStatus === "pending" ? null : new Date().toISOString();
      const reviewedById = nextStatus === "pending" ? null : auth.user.id;
      let totalUpdated = 0;

      for (let i = 0; i < parsedIds.length; i += 100) {
        const idChunk = parsedIds.slice(i, i + 100);
        let bulkQuery = auth.supabase
          .from("dictionary_submissions")
          .update({
            status: nextStatus,
            reviewed_by_id: reviewedById,
            reviewed_at: reviewedAt,
          })
          .in("id", idChunk);

        if (nextStatus === "approved" || nextStatus === "declined") {
          bulkQuery = bulkQuery.eq("status", "pending");
        } else {
          bulkQuery = bulkQuery.neq("status", nextStatus);
        }

        const { data: updatedRows, error: bulkErr } =
          await bulkQuery.select("id");

        if (bulkErr) {
          const mapped = mapPgDictionaryError(bulkErr);
          return NextResponse.json(
            { ok: false, error: mapped.error },
            { status: mapped.status, headers: NO_STORE_HEADERS }
          );
        }

        totalUpdated += updatedRows?.length ?? 0;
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
          updatedCount: totalUpdated,
          ...payload,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const id = parseStrictPositiveInt(body.id);
    if (id === null) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data: existing, error: fetchErr } = await auth.supabase
      .from("dictionary_submissions")
      .select(
        "id, type, word, language_code, meaning, status, submitted_by_id, existing_word_id, target_meaning_id, previous_word, previous_meaning, reviewed_by_id, reviewed_at, created_at"
      )
      .eq("id", id)
      .maybeSingle<SupabaseSubmissionRow>();

    if (fetchErr) {
      const mapped = mapPgDictionaryError(fetchErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const hasContentEdit =
      body.word !== undefined ||
      body.meaning !== undefined ||
      body.languageCode !== undefined;

    // 2. Single status transition (moderator only)
    if (body.status !== undefined && !hasContentEdit) {
      if (!auth.isModerator) {
        return NextResponse.json(
          { ok: false, error: "moderator_required" },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }
      if (!isSubmissionStatus(body.status)) {
        return NextResponse.json(
          { ok: false, error: "invalid_input" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const nextStatus = body.status;
      if (
        (nextStatus === "approved" || nextStatus === "declined") &&
        existing.status !== "pending"
      ) {
        return NextResponse.json(
          { ok: false, error: "invalid_input" },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }

      const { data: updatedRows, error: statusErr } = await auth.supabase
        .from("dictionary_submissions")
        .update({
          status: nextStatus,
          reviewed_by_id: nextStatus === "pending" ? null : auth.user.id,
          reviewed_at:
            nextStatus === "pending" ? null : new Date().toISOString(),
        })
        .eq("id", id)
        .select("id");

      if (statusErr) {
        const mapped = mapPgDictionaryError(statusErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }

      if (!updatedRows || updatedRows.length === 0) {
        return NextResponse.json(
          { ok: false, error: "permission_denied" },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }

      const payload = await fetchSubmissionsRegistryPayload(
        auth.supabase,
        auth.user,
        auth.isModerator
      );

      return NextResponse.json(
        { ok: true, ...payload },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    // 3. Edit submission content
    const isDeleteType =
      existing.type === "DELETE_WORD" || existing.type === "DELETE_MEANING";
    const isOwnerPendingStandard =
      existing.submitted_by_id === auth.user.id &&
      existing.status === "pending" &&
      !isEditorialSubmissionType(existing.type);

    if (
      (!auth.isModerator && !isOwnerPendingStandard) ||
      (auth.isModerator && isDeleteType)
    ) {
      return NextResponse.json(
        { ok: false, error: "permission_denied" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const nextWordInput =
      existing.type === "EDIT_MEANING"
        ? existing.word
        : body.word !== undefined
        ? body.word
        : existing.word;
    const nextMeaningInput =
      existing.type === "EDIT_WORD"
        ? existing.meaning
        : body.meaning !== undefined
        ? body.meaning
        : existing.meaning;
    const nextLangInput = isEditorialSubmissionType(existing.type)
      ? existing.language_code
      : body.languageCode !== undefined
      ? body.languageCode
      : existing.language_code;

    const validated = validateSupabaseSubmissionInput({
      word: nextWordInput,
      meaning: nextMeaningInput,
      languageCode: nextLangInput,
      allowEmptyMeaning: existing.type === "EDIT_WORD",
    });

    if (!validated.ok) {
      return NextResponse.json(
        { ok: false, error: validated.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!isEditorialSubmissionType(existing.type)) {
      const { data: langRow, error: langErr } = await auth.supabase
        .from("languages")
        .select("code")
        .eq("code", validated.value.languageCode)
        .eq("is_active", true)
        .is("deleted_at", null)
        .maybeSingle<{ code: string }>();

      if (langErr) {
        const mapped = mapPgDictionaryError(langErr);
        return NextResponse.json(
          { ok: false, error: mapped.error },
          { status: mapped.status, headers: NO_STORE_HEADERS }
        );
      }

      if (!langRow) {
        return NextResponse.json(
          { ok: false, error: "invalid_language" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }

    const { data: updatedRows, error: editErr } = await auth.supabase
      .from("dictionary_submissions")
      .update({
        word: validated.value.word,
        meaning: validated.value.meaning,
        language_code: validated.value.languageCode,
      })
      .eq("id", id)
      .select("id");

    if (editErr) {
      const mapped = mapPgDictionaryError(editErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (!updatedRows || updatedRows.length === 0) {
      return NextResponse.json(
        { ok: false, error: "policy_required" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const payload = await fetchSubmissionsRegistryPayload(
      auth.supabase,
      auth.user,
      auth.isModerator
    );

    return NextResponse.json(
      { ok: true, ...payload },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(request: NextRequest) {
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

  let parsedBody: Record<string, unknown> | null = null;
  try {
    const body = await request.json();
    if (body && typeof body === "object" && !Array.isArray(body)) {
      parsedBody = body as Record<string, unknown>;
    }
  } catch {
    // ignore missing or empty body
  }

  try {
    // 1. Bulk deletion (moderator only)
    if (parsedBody && Array.isArray(parsedBody.ids)) {
      const includeRegistryPayload = parsedBody.includeRegistryPayload !== false;
      const result = await deleteSubmissionsBatch(
        auth.supabase,
        auth.user,
        auth.isModerator,
        parsedBody.ids,
        includeRegistryPayload
      );

      if (!result.ok) {
        return NextResponse.json(
          { ok: false, error: result.error },
          { status: result.status, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(result, {
        status: 200,
        headers: NO_STORE_HEADERS,
      });
    }

    // 2. Single deletion
    const rawId: unknown =
      request.nextUrl.searchParams.get("id") ?? parsedBody?.id;
    const id = parseStrictPositiveInt(rawId);
    if (id === null) {
      return NextResponse.json(
        { ok: false, error: "invalid_input" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data: existing, error: fetchErr } = await auth.supabase
      .from("dictionary_submissions")
      .select("id, status, submitted_by_id")
      .eq("id", id)
      .maybeSingle<{ id: number; status: SubmissionStatus; submitted_by_id: string }>();

    if (fetchErr) {
      const mapped = mapPgDictionaryError(fetchErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const canDelete =
      auth.isModerator ||
      (existing.submitted_by_id === auth.user.id &&
        existing.status === "pending");

    if (!canDelete) {
      return NextResponse.json(
        { ok: false, error: "permission_denied" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const { data: deletedRows, error: delErr } = await auth.supabase
      .from("dictionary_submissions")
      .delete()
      .eq("id", id)
      .select("id");

    if (delErr) {
      const mapped = mapPgDictionaryError(delErr);
      return NextResponse.json(
        { ok: false, error: mapped.error },
        { status: mapped.status, headers: NO_STORE_HEADERS }
      );
    }

    if (!deletedRows || deletedRows.length === 0) {
      return NextResponse.json(
        { ok: false, error: "policy_required" },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const payload = await fetchSubmissionsRegistryPayload(
      auth.supabase,
      auth.user,
      auth.isModerator
    );

    return NextResponse.json(
      { ok: true, ...payload },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "database_error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
