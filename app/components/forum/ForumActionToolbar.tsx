"use client";

import React from "react";

export interface ForumActionToolbarItem {
  key: string;
  onClick: () => void;
  ariaLabel: string;
  title: string;
  icon: React.ReactNode;
  active?: boolean;
  pressed?: boolean;
  tone?: "default" | "danger";
}

interface ForumActionToolbarProps {
  items: ForumActionToolbarItem[];
  ariaLabel?: string;
}

export function ForumActionToolbar({
  items,
  ariaLabel,
}: ForumActionToolbarProps) {
  if (items.length === 0) return null;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-0.5 rounded-xl border border-primary/15 bg-bg-light/70 dark:bg-bg-dark/60 p-1 shrink-0"
    >
      {items.map((item) => {
        const toneClass =
          item.tone === "danger"
            ? "text-red-600/75 dark:text-red-400/75 hover:bg-red-500/12 hover:text-red-700 dark:hover:text-red-300"
            : item.active
            ? "bg-primary/15 text-amber-800 dark:text-primary hover:bg-primary/25"
            : "text-ink-light/55 dark:text-ink-dark/55 hover:bg-primary/15 hover:text-amber-700 dark:hover:text-primary";

        return (
          <button
            key={item.key}
            type="button"
            onClick={item.onClick}
            aria-label={item.ariaLabel}
            aria-pressed={item.pressed}
            title={item.title}
            className={`inline-flex items-center justify-center rounded-lg size-11 sm:size-8 transition-colors cursor-pointer ${toneClass}`}
          >
            {item.icon}
          </button>
        );
      })}
    </div>
  );
}
