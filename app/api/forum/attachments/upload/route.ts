import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isTrustedSameOriginRequest } from "@/lib/auth/serverAuth";
import { requireActiveForumUser } from "@/lib/forum/serverReports";
import {
  MAX_FORUM_IMAGE_BYTES,
  validateRasterImageBuffer,
} from "@/lib/security/validation";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const MIME_TO_EXT: Record<
  "image/png" | "image/jpeg" | "image/webp" | "image/gif",
  string
> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

function parseOptionalTopicId(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function POST(request: NextRequest) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin", fallbackAllowed: false },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const auth = await requireActiveForumUser();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error, fallbackAllowed: true },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_type", fallbackAllowed: false },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File)) {
    return NextResponse.json(
      { ok: false, error: "invalid_type", fallbackAllowed: false },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (fileEntry.size <= 0 || fileEntry.size > MAX_FORUM_IMAGE_BYTES) {
    return NextResponse.json(
      { ok: false, error: "too_large", fallbackAllowed: false },
      { status: 413, headers: NO_STORE_HEADERS }
    );
  }

  const bytes = new Uint8Array(await fileEntry.arrayBuffer());
  const validation = validateRasterImageBuffer(
    bytes,
    fileEntry.type,
    "api-forum-attachment-upload"
  );
  if (!validation.ok) {
    return NextResponse.json(
      { ok: false, error: validation.reason, fallbackAllowed: false },
      {
        status: validation.reason === "too_large" ? 413 : 400,
        headers: NO_STORE_HEADERS,
      }
    );
  }

  const ext = MIME_TO_EXT[validation.mime];
  const storagePath = `${auth.user.id}/${randomUUID()}.${ext}`;
  const topicId = parseOptionalTopicId(formData.get("topicId"));

  try {
    const { error: uploadErr } = await auth.supabase.storage
      .from("forum-attachments")
      .upload(storagePath, bytes, {
        contentType: validation.mime,
        upsert: false,
      });

    if (uploadErr) {
      return NextResponse.json(
        { ok: false, error: "storage_unavailable", fallbackAllowed: true },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    let metadataPayload: {
      topic_id: number | null;
      uploader_id: string;
      bucket_id: string;
      storage_path: string;
      mime_type: string;
      byte_size: number;
    } = {
      topic_id: topicId,
      uploader_id: auth.user.id,
      bucket_id: "forum-attachments",
      storage_path: storagePath,
      mime_type: validation.mime,
      byte_size: bytes.byteLength,
    };

    let { error: metaErr } = await auth.supabase
      .from("forum_attachments")
      .insert(metadataPayload);

    // If topicId refers to a local/seeded topic not present in public.forum_topics,
    // retry with topic_id = null so the attachment record and RLS remain valid.
    if (metaErr && topicId !== null) {
      metadataPayload = { ...metadataPayload, topic_id: null };
      const retry = await auth.supabase
        .from("forum_attachments")
        .insert(metadataPayload);
      metaErr = retry.error;
    }

    if (metaErr) {
      await auth.supabase.storage
        .from("forum-attachments")
        .remove([storagePath]);
      return NextResponse.json(
        { ok: false, error: "storage_unavailable", fallbackAllowed: true },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const viewUrl = `/api/forum/attachments/view?path=${encodeURIComponent(storagePath)}`;
    return NextResponse.json(
      {
        ok: true,
        url: viewUrl,
        storagePath,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "storage_unavailable", fallbackAllowed: true },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
}
