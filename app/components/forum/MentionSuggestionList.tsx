"use client";

import React, {
  forwardRef,
  useImperativeHandle,
  useState,
} from "react";
import type { SuggestionKeyDownProps } from "@tiptap/suggestion";
import { getInitials } from "@/lib/forum/store";

export interface MentionSuggestionItem {
  id: string;
  label: string;
}

export interface MentionSuggestionListHandle {
  onKeyDown: (props: SuggestionKeyDownProps) => boolean;
}

interface MentionSuggestionListProps {
  items: MentionSuggestionItem[];
  command: (item: MentionSuggestionItem) => void;
  mentionListLabel: string;
}

export const MentionSuggestionList = forwardRef<
  MentionSuggestionListHandle,
  MentionSuggestionListProps
>(function MentionSuggestionList(
  { items, command, mentionListLabel },
  ref
) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const safeIndex =
    items.length > 0 ? Math.min(selectedIndex, items.length - 1) : 0;

  const selectItem = (index: number) => {
    const item = items[index];
    if (item) {
      command(item);
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      onKeyDown: ({ event }) => {
        if (items.length === 0) return false;

        if (event.key === "ArrowDown") {
          event.preventDefault();
          setSelectedIndex((prev) => (prev + 1) % items.length);
          return true;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setSelectedIndex((prev) => (prev - 1 + items.length) % items.length);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          const item = items[safeIndex];
          if (item) {
            command(item);
          }
          return true;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          return false;
        }
        return false;
      },
    }),
    [items, safeIndex, command]
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <div
      role="listbox"
      aria-label={mentionListLabel}
      className="z-50 w-64 sm:w-72 rounded-xl border border-primary/30 bg-surface-light dark:bg-surface-dark shadow-lg overflow-hidden py-1"
    >
      {items.map((item, idx) => {
        const isSelected = idx === safeIndex;
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={isSelected}
            onMouseDown={(e) => {
              e.preventDefault();
              selectItem(idx);
            }}
            onMouseEnter={() => setSelectedIndex(idx)}
            className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
              isSelected
                ? "bg-primary/20 text-amber-900 dark:text-primary"
                : "text-ink-light dark:text-ink-dark hover:bg-primary/10"
            }`}
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/25 text-[10px] font-bold text-ink-light dark:text-primary">
              {getInitials(item.label)}
            </span>
            <span className="truncate">@{item.label}</span>
          </button>
        );
      })}
    </div>
  );
});
