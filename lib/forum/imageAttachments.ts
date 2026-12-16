import {
  isSafeForumImageDataUrl,
  MAX_FORUM_IMAGE_DATA_URL_LENGTH,
  sanitizePlainOutput,
  validateRasterImageFile,
} from "@/lib/security/validation";

export type ForumImageAttachResult =
  | {
      ok: true;
      url: string;
      alt: string;
      storageMode: "supabase" | "local";
    }
  | {
      ok: false;
      errorCode: "invalid_type" | "too_large" | "upload_failed";
    };

const MAX_LOCAL_IMAGE_DIMENSION = 1280;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("read_failed"));
      }
    };
    reader.onerror = () => reject(new Error("read_failed"));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode_failed"));
    img.src = src;
  });
}

export async function compressRasterImageToDataUrl(
  file: File
): Promise<string> {
  const mime = file.type.toLowerCase();

  // Preserve small animated GIFs directly if they fit within the inline data budget.
  if (mime === "image/gif" && file.size <= 550_000) {
    const direct = await readFileAsDataUrl(file);
    if (isSafeForumImageDataUrl(direct)) {
      return direct;
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const srcW = Math.max(1, img.naturalWidth || img.width || 1);
    const srcH = Math.max(1, img.naturalHeight || img.height || 1);

    let scale = Math.min(
      1,
      MAX_LOCAL_IMAGE_DIMENSION / Math.max(srcW, srcH)
    );

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      const direct = await readFileAsDataUrl(file);
      if (isSafeForumImageDataUrl(direct)) return direct;
      throw new Error("canvas_unavailable");
    }

    const attempts: Array<{ scaleFactor: number; mime: string; quality: number }> =
      [
        { scaleFactor: 1, mime: "image/webp", quality: 0.82 },
        { scaleFactor: 1, mime: "image/jpeg", quality: 0.82 },
        { scaleFactor: 0.8, mime: "image/webp", quality: 0.72 },
        { scaleFactor: 0.8, mime: "image/jpeg", quality: 0.72 },
        { scaleFactor: 0.6, mime: "image/jpeg", quality: 0.6 },
      ];

    for (const attempt of attempts) {
      const targetScale = scale * attempt.scaleFactor;
      const w = Math.max(1, Math.round(srcW * targetScale));
      const h = Math.max(1, Math.round(srcH * targetScale));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      const candidate = canvas.toDataURL(attempt.mime, attempt.quality);
      if (
        candidate.length <= MAX_FORUM_IMAGE_DATA_URL_LENGTH &&
        isSafeForumImageDataUrl(candidate)
      ) {
        return candidate;
      }
    }

    scale = scale * 0.45;
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const finalCandidate = canvas.toDataURL("image/jpeg", 0.55);
    if (isSafeForumImageDataUrl(finalCandidate)) {
      return finalCandidate;
    }

    throw new Error("too_large");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function deriveSafeImageAlt(
  fileName?: string | null,
  customAlt?: string | null
): string {
  const custom = sanitizePlainOutput(customAlt ?? "", 180)
    .replace(/[\[\]\r\n]/g, " ")
    .trim();
  if (custom) return custom;

  const base = sanitizePlainOutput(fileName ?? "", 120)
    .replace(/\.[a-z0-9]{1,8}$/i, "")
    .replace(/[\[\]\r\n]+/g, " ")
    .trim();
  return base || "pasted-image";
}

export async function uploadOrFallbackForumImage(
  file: File,
  options: { topicId?: number; customAlt?: string } = {}
): Promise<ForumImageAttachResult> {
  const check = await validateRasterImageFile(file);
  if (!check.ok) {
    return { ok: false, errorCode: check.reason };
  }

  const alt = deriveSafeImageAlt(file.name, options.customAlt);

  try {
    const formData = new FormData();
    formData.append("file", file);
    if (
      typeof options.topicId === "number" &&
      Number.isSafeInteger(options.topicId) &&
      options.topicId > 0
    ) {
      formData.append("topicId", String(options.topicId));
    }

    const res = await fetch("/api/forum/attachments/upload", {
      method: "POST",
      body: formData,
    });

    const data = (await res.json().catch(() => null)) as
      | {
          ok?: boolean;
          url?: string;
          error?: string;
          fallbackAllowed?: boolean;
        }
      | null;

    if (res.ok && data?.ok && typeof data.url === "string") {
      return {
        ok: true,
        url: data.url,
        alt,
        storageMode: "supabase",
      };
    }

    if (data?.error === "invalid_type" || data?.error === "too_large") {
      return { ok: false, errorCode: data.error };
    }

    if (res.status === 400 || res.status === 413) {
      return { ok: false, errorCode: "invalid_type" };
    }

    // Supabase unconfigured, local mock session, or bucket unavailable -> local compressed fallback
  } catch {
    // Network unavailable -> fall back to compressed inline image
  }

  try {
    const dataUrl = await compressRasterImageToDataUrl(file);
    return {
      ok: true,
      url: dataUrl,
      alt,
      storageMode: "local",
    };
  } catch (err) {
    if (err instanceof Error && err.message === "too_large") {
      return { ok: false, errorCode: "too_large" };
    }
    return { ok: false, errorCode: "upload_failed" };
  }
}
