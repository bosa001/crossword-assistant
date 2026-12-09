"use client";

import React from "react";
import { Image as ImageIcon } from "lucide-react";
import { tokenizeInlineTextMarks, tokenizeSafeComment } from "@/lib/forum/format";
import { isSafeHttpUrl, sanitizePlainOutput } from "@/lib/security/validation";

interface SafeFormattedTextProps {
  content: string;
  className?: string;
  compact?: boolean;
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

function renderTokens(line: string, compact: boolean) {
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
        if (!isSafeHttpUrl(token.url)) {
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
          <span key={tokIdx} className="my-2 block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={token.url}
              alt={safeAlt || "Forum image attachment"}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="max-h-72 rounded-xl border border-primary/20 bg-bg-light dark:bg-bg-dark object-contain"
            />
          </span>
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
}: SafeFormattedTextProps) {
  const lines = content.split("\n");

  if (compact) {
    const nonEmptyLines = lines.filter((line) => line.trim() !== "");
    return (
      <span className={`break-words ${className}`}>
        {nonEmptyLines.map((line, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && " "}
            {renderTokens(line, true)}
          </React.Fragment>
        ))}
      </span>
    );
  }

  return (
    <div className={`space-y-1.5 break-words ${className}`}>
      {lines.map((line, lineIdx) => {
        if (line.trim() === "") {
          return <div key={lineIdx} className="h-1.5" aria-hidden="true" />;
        }

        return (
          <p key={lineIdx} className="leading-relaxed">
            {renderTokens(line, false)}
          </p>
        );
      })}
    </div>
  );
}
