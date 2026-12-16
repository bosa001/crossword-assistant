"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface ResponsiveDialogProps {
  open: boolean;
  onClose: () => void;
  ariaLabelledBy?: string;
  maxWidthClassName?: string;
  surfaceClassName?: string;
  children: React.ReactNode;
}

/**
 * Touch-friendly modal dialog:
 * - On mobile (< sm), docks as a bottom sheet with rounded top corners, a drag handle,
 *   safe-area bottom padding, and swipe-down-to-dismiss when scrolled to the top.
 * - On sm+ screens, renders as a centered dialog.
 */
export function ResponsiveDialog({
  open,
  onClose,
  ariaLabelledBy,
  maxWidthClassName = "sm:max-w-lg",
  surfaceClassName = "border-primary/30",
  children,
}: ResponsiveDialogProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const sheet = sheetRef.current;
    if (sheet && sheet.scrollTop > 4) {
      touchStartYRef.current = null;
      return;
    }
    touchStartYRef.current = e.touches[0].clientY;
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null || e.touches.length !== 1) return;
    const sheet = sheetRef.current;
    if (sheet && sheet.scrollTop > 4) {
      touchStartYRef.current = null;
      setDragOffsetY(0);
      setIsDragging(false);
      return;
    }
    const delta = e.touches[0].clientY - touchStartYRef.current;
    if (delta > 0) {
      setDragOffsetY(Math.min(delta, 240));
    } else {
      setDragOffsetY(0);
    }
  };

  const handleTouchEnd = () => {
    if (touchStartYRef.current === null) return;
    const shouldClose = dragOffsetY > 96;
    touchStartYRef.current = null;
    setIsDragging(false);
    setDragOffsetY(0);
    if (shouldClose) {
      onClose();
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={ariaLabelledBy}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
    >
      <div
        ref={sheetRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={
          dragOffsetY > 0
            ? {
                transform: `translateY(${dragOffsetY}px)`,
                transition: isDragging ? "none" : "transform 200ms cubic-bezier(0.16, 1, 0.3, 1)",
              }
            : undefined
        }
        className={`w-full ${maxWidthClassName} max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border bg-surface-light dark:bg-surface-dark px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-xl ${surfaceClassName}`}
      >
        <div
          aria-hidden="true"
          className="sm:hidden mx-auto mb-3 h-1.5 w-10 rounded-full bg-ink-light/20 dark:bg-ink-dark/25"
        />
        {children}
      </div>
    </div>,
    document.body
  );
}
