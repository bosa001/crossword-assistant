"use client";

import React, { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  applyMentionCompletion,
  findActiveMention,
  filterMentionCandidates,
  type ActiveMentionMatch,
} from "@/lib/forum/mentions";
import { getInitials } from "@/lib/forum/store";

interface MentionTextareaProps {
  value: string;
  onChange: (nextValue: string) => void;
  candidates: string[];
  placeholder?: string;
  rows?: number;
  className?: string;
  mentionListLabel: string;
}

export const MentionTextarea = forwardRef<HTMLTextAreaElement, MentionTextareaProps>(
  function MentionTextarea(
    {
      value,
      onChange,
      candidates,
      placeholder,
      rows = 4,
      className = "",
      mentionListLabel,
    },
    forwardedRef
  ) {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);
    useImperativeHandle(forwardedRef, () => innerRef.current as HTMLTextAreaElement);

    const [activeMention, setActiveMention] = useState<ActiveMentionMatch | null>(
      null
    );
    const [highlightedIndex, setHighlightedIndex] = useState(0);

    const filteredCandidates = useMemo(() => {
      if (!activeMention) return [];
      return filterMentionCandidates(candidates, activeMention.query, 6);
    }, [activeMention, candidates]);

    const showPopover = Boolean(activeMention) && filteredCandidates.length > 0;

    const refreshMentionFromCursor = (nextText: string, cursorPos: number | null) => {
      if (cursorPos === null) {
        setActiveMention(null);
        return;
      }
      const match = findActiveMention(nextText, cursorPos);
      setActiveMention(match);
      setHighlightedIndex(0);
    };

    const selectCandidate = (nickname: string) => {
      if (!activeMention) return;
      const { nextText, nextCursor } = applyMentionCompletion(
        value,
        activeMention,
        nickname
      );
      onChange(nextText);
      setActiveMention(null);
      setHighlightedIndex(0);
      requestAnimationFrame(() => {
        const el = innerRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(nextCursor, nextCursor);
        }
      });
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (!showPopover) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % filteredCandidates.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIndex(
          (prev) =>
            (prev - 1 + filteredCandidates.length) % filteredCandidates.length
        );
      } else if (e.key === "Enter" || e.key === "Tab") {
        const safeIdx = Math.min(highlightedIndex, filteredCandidates.length - 1);
        const picked = filteredCandidates[safeIdx];
        if (picked) {
          e.preventDefault();
          selectCandidate(picked);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        setActiveMention(null);
      }
    };

    return (
      <div className="relative">
        <textarea
          ref={innerRef}
          rows={rows}
          value={value}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            refreshMentionFromCursor(nextVal, e.target.selectionStart);
          }}
          onClick={(e) => {
            const target = e.currentTarget;
            refreshMentionFromCursor(target.value, target.selectionStart);
          }}
          onKeyUp={(e) => {
            if (
              e.key === "ArrowLeft" ||
              e.key === "ArrowRight" ||
              e.key === "Home" ||
              e.key === "End"
            ) {
              const target = e.currentTarget;
              refreshMentionFromCursor(target.value, target.selectionStart);
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            window.setTimeout(() => setActiveMention(null), 150);
          }}
          placeholder={placeholder}
          autoComplete="off"
          aria-autocomplete="list"
          className={className}
        />

        {showPopover && (
          <div
            role="listbox"
            aria-label={mentionListLabel}
            className="absolute left-0 right-0 sm:right-auto sm:w-72 bottom-full mb-1.5 z-30 rounded-xl border border-primary/30 bg-surface-light dark:bg-surface-dark shadow-lg overflow-hidden py-1"
          >
            {filteredCandidates.map((nickname, idx) => {
              const isSelected =
                idx === Math.min(highlightedIndex, filteredCandidates.length - 1);
              return (
                <button
                  key={nickname}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectCandidate(nickname);
                  }}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-primary/20 text-amber-900 dark:text-primary"
                      : "text-ink-light dark:text-ink-dark hover:bg-primary/10"
                  }`}
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/25 text-[10px] font-bold text-ink-light dark:text-primary">
                    {getInitials(nickname)}
                  </span>
                  <span className="truncate">@{nickname}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);
