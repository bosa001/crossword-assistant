"use client";

import React, { useRef, useState } from "react";
import { Calendar, X } from "lucide-react";
import {
  formatIsoDateForDisplay,
  parseManualDateInput,
} from "@/lib/dashboard/store";

interface ManualDateInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  formatHint: string;
  invalidMessage: string;
  clearLabel: string;
  pickCalendarLabel: string;
  locale: "en" | "sl";
}

export function ManualDateInput({
  id,
  label,
  value,
  onChange,
  formatHint,
  invalidMessage,
  clearLabel,
  pickCalendarLabel,
  locale,
}: ManualDateInputProps) {
  const pickerRef = useRef<HTMLInputElement | null>(null);
  const [isFocused, setIsFocused] = useState(false);

  const parsedIso = parseManualDateInput(value);
  const showInvalid = !isFocused && value.trim().length > 0 && !parsedIso;

  const openNativePicker = () => {
    const el = pickerRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === "function") {
        el.showPicker();
      } else {
        el.click();
      }
    } catch {
      el.click();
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

      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          placeholder={isFocused ? "" : formatHint}
          autoComplete="off"
          aria-invalid={showInvalid}
          className={`h-12 sm:h-10 w-full rounded-xl border bg-bg-light dark:bg-bg-dark pl-3 pr-24 sm:pr-16 text-xs font-medium text-ink-light dark:text-ink-dark placeholder:text-ink-light/45 dark:placeholder:text-ink-dark/45 focus:outline-none focus:ring-2 ${
            showInvalid
              ? "border-amber-500/70 focus:ring-amber-500/40"
              : "border-primary/25 focus:ring-primary/60"
          }`}
        />

        <div className="absolute right-1 sm:right-2 flex items-center gap-0.5 sm:gap-1">
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange("")}
              aria-label={clearLabel}
              title={clearLabel}
              className="inline-flex size-11 sm:size-6 items-center justify-center rounded-md text-ink-light/55 hover:text-ink-light dark:text-ink-dark/55 dark:hover:text-ink-dark hover:bg-primary/10 cursor-pointer"
            >
              <X className="size-4 sm:size-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={openNativePicker}
            aria-label={pickCalendarLabel}
            title={pickCalendarLabel}
            className="inline-flex size-11 sm:size-6 items-center justify-center rounded-md text-ink-light/55 hover:text-amber-700 dark:text-ink-dark/55 dark:hover:text-primary hover:bg-primary/10 cursor-pointer"
          >
            <Calendar className="size-4 sm:size-3.5" />
          </button>
        </div>

        <input
          ref={pickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={parsedIso ?? ""}
          onChange={(e) => {
            if (e.target.value) {
              onChange(formatIsoDateForDisplay(e.target.value, locale));
            }
          }}
          className="sr-only dark:[color-scheme:dark]"
        />
      </div>

      {showInvalid && (
        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
          {invalidMessage}
        </p>
      )}
    </div>
  );
}
