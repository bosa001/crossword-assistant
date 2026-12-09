"use client";

import React, { useMemo, useRef, useState } from "react";
import { AtSign, X } from "lucide-react";
import { filterMentionCandidates } from "@/lib/forum/mentions";
import { getInitials } from "@/lib/forum/store";

interface SubmissionUserFilterProps {
  id: string;
  label: string;
  placeholder: string;
  emptyLabel: string;
  listLabel: string;
  clearLabel: string;
  availableNicknames: string[];
  selectedNicknames: string[];
  query: string;
  onChangeSelected: (next: string[]) => void;
  onChangeQuery: (next: string) => void;
}

export function SubmissionUserFilter({
  id,
  label,
  placeholder,
  emptyLabel,
  listLabel,
  clearLabel,
  availableNicknames,
  selectedNicknames,
  query,
  onChangeSelected,
  onChangeQuery,
}: SubmissionUserFilterProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const remainingNicknames = useMemo(() => {
    const selectedLower = new Set(
      selectedNicknames.map((n) => n.trim().toLowerCase())
    );
    return availableNicknames.filter(
      (nick) => !selectedLower.has(nick.trim().toLowerCase())
    );
  }, [availableNicknames, selectedNicknames]);

  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.replace(/^@+/, "").toLowerCase();

  const matchingNicknames = useMemo(() => {
    if (!trimmedQuery) return [];
    return filterMentionCandidates(remainingNicknames, normalizedQuery, 6);
  }, [trimmedQuery, remainingNicknames, normalizedQuery]);

  const showPopover = isFocused && trimmedQuery.length > 0;

  const addNickname = (nickname: string) => {
    if (
      !selectedNicknames.some(
        (existing) => existing.toLowerCase() === nickname.toLowerCase()
      )
    ) {
      onChangeSelected([...selectedNicknames, nickname]);
    }
    onChangeQuery("");
    setHighlightedIndex(0);
    setIsFocused(true);
  };

  const removeNickname = (nickname: string) => {
    onChangeSelected(selectedNicknames.filter((item) => item !== nickname));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (showPopover && matchingNicknames.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % matchingNicknames.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIndex(
          (prev) =>
            (prev - 1 + matchingNicknames.length) % matchingNicknames.length
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        const safeIdx = Math.min(
          highlightedIndex,
          matchingNicknames.length - 1
        );
        const picked = matchingNicknames[safeIdx];
        if (picked) {
          e.preventDefault();
          addNickname(picked);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setIsFocused(false);
        return;
      }
    }

    if (e.key === "Escape" && trimmedQuery.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      onChangeQuery("");
      setIsFocused(false);
    } else if (
      e.key === "Backspace" &&
      query.length === 0 &&
      selectedNicknames.length > 0
    ) {
      removeNickname(selectedNicknames[selectedNicknames.length - 1]);
    }
  };

  return (
    <div className="space-y-1">
      <label
        htmlFor={id}
        className="block text-[11px] font-bold uppercase tracking-wider text-ink-light/65 dark:text-ink-dark/65"
      >
        {label}
      </label>

      <div className="relative">
        <AtSign className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-primary" />
        <input
          id={id}
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            onChangeQuery(e.target.value);
            setIsFocused(true);
            setHighlightedIndex(0);
          }}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            window.setTimeout(() => setIsFocused(false), 150);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          aria-autocomplete="list"
          className="h-12 sm:h-10 w-full rounded-xl border border-primary/25 bg-bg-light dark:bg-bg-dark pl-8 pr-12 sm:pr-8 text-xs font-medium text-ink-light dark:text-ink-dark placeholder:text-ink-light/45 dark:placeholder:text-ink-dark/45 focus:outline-none focus:ring-2 focus:ring-primary/60"
        />
        {query && (
          <button
            type="button"
            onClick={() => onChangeQuery("")}
            aria-label={clearLabel}
            className="absolute right-1 sm:right-2.5 top-1/2 -translate-y-1/2 inline-flex size-11 sm:size-auto items-center justify-center rounded-lg text-ink-light/50 hover:text-ink-light dark:text-ink-dark/50 dark:hover:text-ink-dark cursor-pointer"
          >
            <X className="size-4 sm:size-3.5" />
          </button>
        )}

        {showPopover && (
          <div
            role="listbox"
            aria-label={listLabel}
            className="absolute left-0 right-0 sm:right-auto sm:w-80 top-full mt-1.5 z-30 rounded-xl border border-primary/30 bg-surface-light dark:bg-surface-dark shadow-lg overflow-hidden py-1"
          >
            {matchingNicknames.length === 0 ? (
              <p className="px-3 py-2 text-xs text-ink-light/60 dark:text-ink-dark/60">
                {emptyLabel}
              </p>
            ) : (
              matchingNicknames.map((nickname, idx) => {
                const isSelected =
                  idx === Math.min(highlightedIndex, matchingNicknames.length - 1);
                return (
                  <button
                    key={nickname}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addNickname(nickname);
                      inputRef.current?.focus();
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`w-full flex items-center gap-2.5 min-h-12 sm:min-h-0 px-3 py-2.5 sm:py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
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
              })
            )}
          </div>
        )}
      </div>

      {selectedNicknames.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1.5">
          {selectedNicknames.map((nick) => (
            <button
              key={nick}
              type="button"
              onClick={() => removeNickname(nick)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/15 min-h-12 sm:min-h-0 px-3 py-2 sm:pl-1.5 sm:pr-2 sm:py-1 text-xs font-semibold text-ink-light dark:text-ink-dark hover:bg-primary/25 cursor-pointer whitespace-nowrap"
            >
              <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-primary/30 text-[9px] font-bold text-ink-light dark:text-primary">
                {getInitials(nick)}
              </span>
              <span>@{nick}</span>
              <X className="size-3 opacity-75" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
