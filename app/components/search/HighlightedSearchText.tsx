"use client";

import React from "react";
import {
  getWordHighlightSegments,
  splitTextHighlightSegments,
  type WordHighlightSegment,
} from "@/lib/search/engine";
import type { MatchReason } from "@/lib/types/domain";

function segmentClassName(kind: WordHighlightSegment["kind"]): string {
  switch (kind) {
    case "wildcard":
      return "bg-primary/40 dark:bg-primary/30 text-inherit";
    case "fuzzy":
      return "bg-orange-500/25 dark:bg-orange-400/25 text-inherit";
    case "matched":
      return "bg-primary/30 dark:bg-primary/25 text-inherit";
    default:
      return "";
  }
}

export function HighlightedWord({
  word,
  query,
  matchReason,
}: {
  word: string;
  query: string;
  matchReason: MatchReason;
}) {
  const segments = getWordHighlightSegments(word, query, matchReason);

  return (
    <>
      {segments.map((seg, idx) =>
        seg.kind === "normal" ? (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        ) : (
          <mark key={idx} className={segmentClassName(seg.kind)}>
            {seg.text}
          </mark>
        )
      )}
    </>
  );
}

export function HighlightedMeaning({
  text,
  query,
  matchReason,
}: {
  text: string;
  query: string;
  matchReason: MatchReason;
}) {
  if (matchReason !== "meaning" && matchReason !== "word_and_meaning") {
    return <>{text}</>;
  }

  const segments = splitTextHighlightSegments(text, query);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.kind === "normal" ? (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        ) : (
          <mark
            key={idx}
            className="bg-primary/30 dark:bg-primary/25 text-inherit"
          >
            {seg.text}
          </mark>
        )
      )}
    </>
  );
}
