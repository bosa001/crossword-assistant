import { NextRequest, NextResponse } from "next/server";
import { requireActiveForumUser } from "@/lib/forum/serverReports";
import { isValidForumAttachmentStoragePath } from "@/lib/security/validation";

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

export async function GET(request: NextRequest) {
  const storagePath = request.nextUrl.searchParams.get("path")?.trim() ?? "";
  if (!isValidForumAttachmentStoragePath(storagePath)) {
    return NextResponse.json(
      { ok: false, error: "invalid_path" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const auth = await requireActiveForumUser();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const { data, error } = await auth.supabase.storage
      .from("forum-attachments")
      .download(storagePath);

    if (error || !data) {
      return NextResponse.json(
        { ok: false, error: "not_found" },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const ext = storagePath.split(".").pop()?.toLowerCase() ?? "";
    const contentType = EXT_TO_MIME[ext] ?? "application/octet-stream";
    const buffer = await data.arrayBuffer();

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(buffer.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }
}
