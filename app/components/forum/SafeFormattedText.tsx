"use client";

import React, { useEffect, useState } from "react";
import { Image as ImageIcon, Maximize2, X } from "lucide-react";
import {
  isSafeForumImageUrl,
  isSafeHttpUrl,
  tokenizeInlineTextMarks,
  tokenizeSafeComment,
} from "@/lib/forum/format";
import { sanitizePlainOutput } from "@/lib/security/validation";

interface SafeFormattedTextProps {
  content: string;
  className?: string;
  compact?: boolean;
  disableLinks?: boolean;
}

interface LightboxImageState {
  url: string;
  alt: string;
}

function InlineForumImage({
  url,
  alt,
  onOpen,
}: {
  url: string;
  alt: string;
  onOpen: (image: LightboxImageState) => void;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const label = alt || "Forum image attachment";

  if (failedUrl === url) {
    return (
      <span className="my-2 inline-flex items-center gap-2 rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark px-3 py-2 text-xs text-ink-light/70 dark:text-ink-dark/70">
        <ImageIcon className="size-4 shrink-0 text-amber-700 dark:text-primary" />
        <span className="truncate max-w-[260px]">{label}</span>
      </span>
    );
  }

  return (
    <span className="my-2 block">
      <button
        type="button"
        onClick={() => onOpen({ url, alt: label })}
        aria-label={`Enlarge image: ${label}`}
        className="group relative inline-block max-w-full rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark overflow-hidden cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors hover:border-primary/50"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={label}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(url)}
          className="max-h-72 max-w-full object-contain block"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 right-2 inline-flex size-7 items-center justify-center rounded-lg bg-black/65 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
        >
          <Maximize2 className="size-3.5" />
        </span>
      </button>
    </span>
  );
}

function ImageLightboxModal({
  image,
  onClose,
}: {
  image: LightboxImageState;
  onClose: () => void;
}) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={image.alt}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/85 backdrop-blur-xs p-4 sm:p-6"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close image preview"
        className="fixed top-4 right-4 z-[71] inline-flex size-11 items-center justify-center rounded-xl border border-white/20 bg-black/65 text-white hover:bg-black/85 transition-colors cursor-pointer"
      >
        <X className="size-5" />
      </button>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] max-w-[94vw] flex-col items-center gap-3"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image.url}
          alt={image.alt}
          referrerPolicy="no-referrer"
          className="max-h-[80dvh] max-w-[92vw] rounded-xl border border-white/15 bg-black/40 object-contain shadow-2xl"
        />
        {image.alt && image.alt !== "Forum image attachment" && (
          <p className="max-w-xl text-center text-xs sm:text-sm font-medium text-white/85 break-words">
            {image.alt}
          </p>
        )}
      </div>
    </div>
  );
}

function renderInlineMarks(label: string) {
  const inner = tokenizeInlineTextMarks(label);
  return inner.map((part, idx) => {
    switch (part.type) {
      case "bold_italic":
        return (
          <strong key={idx} className="font-bold">
            <em className="italic">{part.text}</em>
          </strong>
        );
      case "bold":
        return (
          <strong key={idx} className="font-bold">
            {part.text}
          </strong>
        );
      case "italic":
        return (
          <em key={idx} className="italic">
            {part.text}
          </em>
        );
      case "text":
      default:
        return <React.Fragment key={idx}>{part.text}</React.Fragment>;
    }
  });
}

function renderTokens(
  line: string,
  compact: boolean,
  onOpenImage?: (image: LightboxImageState) => void,
  disableLinks = false
) {
  const tokens = tokenizeSafeComment(line);
  return tokens.map((token, tokIdx) => {
    switch (token.type) {
      case "bold_italic":
        return (
          <strong key={tokIdx} className="font-bold text-ink-light dark:text-ink-dark">
            <em className="italic">{token.text}</em>
          </strong>
        );
      case "bold":
        return (
          <strong key={tokIdx} className="font-bold text-ink-light dark:text-ink-dark">
            {token.text}
          </strong>
        );
      case "italic":
        return (
          <em key={tokIdx} className="italic">
            {token.text}
          </em>
        );
      case "code":
        return (
          <code
            key={tokIdx}
            className="rounded-md bg-primary/15 dark:bg-primary/20 px-1.5 py-0.5 text-[0.9em] font-mono text-amber-900 dark:text-primary"
          >
            {token.text}
          </code>
        );
      case "link":
        if (!isSafeHttpUrl(token.url)) {
          return (
            <React.Fragment key={tokIdx}>
              {renderInlineMarks(token.label)}
            </React.Fragment>
          );
        }
        if (disableLinks) {
          return (
            <span
              key={tokIdx}
              className="font-semibold text-amber-700 dark:text-primary underline underline-offset-2"
            >
              {renderInlineMarks(token.label)}
            </span>
          );
        }
        return (
          <a
            key={tokIdx}
            href={token.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-amber-700 dark:text-primary underline underline-offset-2 hover:opacity-80"
          >
            {renderInlineMarks(token.label)}
          </a>
        );
      case "image": {
        const safeAlt = sanitizePlainOutput(token.alt, 240);
        if (!isSafeForumImageUrl(token.url)) {
          return <React.Fragment key={tokIdx}>{safeAlt}</React.Fragment>;
        }
        if (compact) {
          return (
            <span
              key={tokIdx}
              className="inline-flex items-center gap-1 rounded px-1 py-0.5 bg-primary/12 text-amber-800 dark:text-primary font-medium align-baseline"
            >
              <ImageIcon className="size-3 shrink-0" />
              <span>{safeAlt || "image"}</span>
            </span>
          );
        }
        return (
          <InlineForumImage
            key={tokIdx}
            url={token.url}
            alt={safeAlt}
            onOpen={(img) => onOpenImage?.(img)}
          />
        );
      }
      case "mention":
        return (
          <span
            key={tokIdx}
            className="font-semibold text-amber-800 dark:text-primary bg-primary/12 rounded px-1 py-0.5"
          >
            @{token.username}
          </span>
        );
      case "text":
      default:
        return <React.Fragment key={tokIdx}>{token.text}</React.Fragment>;
    }
  });
}

export function SafeFormattedText({
  content,
  className = "",
  compact = false,
  disableLinks = false,
}: SafeFormattedTextProps) {
  const [lightboxImage, setLightboxImage] = useState<LightboxImageState | null>(
    null
  );
  const lines = content.split("\n");

  if (compact) {
    const nonEmptyLines = lines.filter((line) => line.trim() !== "");
    return (
      <span className={`break-words ${className}`}>
        {nonEmptyLines.map((line, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && " "}
            {renderTokens(line, true, undefined, disableLinks)}
          </React.Fragment>
        ))}
      </span>
    );
  }

  return (
    <>
      <div className={`space-y-1.5 break-words ${className}`}>
        {lines.map((line, lineIdx) => {
          if (line.trim() === "") {
            return <div key={lineIdx} className="h-1.5" aria-hidden="true" />;
          }

          return (
            <p key={lineIdx} className="leading-relaxed">
              {renderTokens(line, false, setLightboxImage, disableLinks)}
            </p>
          );
        })}
      </div>

      {lightboxImage && (
        <ImageLightboxModal
          image={lightboxImage}
          onClose={() => setLightboxImage(null)}
        />
      )}
    </>
  );
}
