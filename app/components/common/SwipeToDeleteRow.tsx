"use client";

import React, { useRef, useState } from "react";
import { Trash2 } from "lucide-react";

export const SWIPE_SNAP_OPEN_THRESHOLD = 48;
export const SWIPE_COMMIT_DELETE_THRESHOLD = 140;
export const SWIPE_OPEN_OFFSET = -88;

export function resolveSwipeOutcome(
  deltaX: number,
  wasOpen: boolean
): "open" | "delete" | "closed" {
  const effectiveOffset = wasOpen ? SWIPE_OPEN_OFFSET + deltaX : deltaX;
  if (effectiveOffset <= -SWIPE_COMMIT_DELETE_THRESHOLD) {
    return "delete";
  }
  if (effectiveOffset <= -SWIPE_SNAP_OPEN_THRESHOLD) {
    return "open";
  }
  return "closed";
}

interface SwipeToDeleteRowProps {
  onDelete: () => void;
  deleteLabel: string;
  children: React.ReactNode;
}

export function SwipeToDeleteRow({
  onDelete,
  deleteLabel,
  children,
}: SwipeToDeleteRowProps) {
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const axisLockedRef = useRef<"x" | "y" | null>(null);

  const [offsetX, setOffsetX] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    axisLockedRef.current = null;
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      startXRef.current === null ||
      startYRef.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }

    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;

    if (axisLockedRef.current === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      axisLockedRef.current = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }

    if (axisLockedRef.current !== "x") {
      return;
    }

    const base = isOpen ? SWIPE_OPEN_OFFSET : 0;
    const next = Math.min(0, Math.max(-168, base + dx));
    setOffsetX(next);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (startXRef.current === null) return;
    const touch = e.changedTouches[0];
    const dx = touch ? touch.clientX - startXRef.current : 0;
    const wasHorizontal = axisLockedRef.current === "x";

    startXRef.current = null;
    startYRef.current = null;
    axisLockedRef.current = null;
    setIsDragging(false);

    if (!wasHorizontal) {
      setOffsetX(isOpen ? SWIPE_OPEN_OFFSET : 0);
      return;
    }

    const outcome = resolveSwipeOutcome(dx, isOpen);
    if (outcome === "delete") {
      setIsOpen(false);
      setOffsetX(0);
      onDelete();
    } else if (outcome === "open") {
      setIsOpen(true);
      setOffsetX(SWIPE_OPEN_OFFSET);
    } else {
      setIsOpen(false);
      setOffsetX(0);
    }
  };

  return (
    <div className="relative overflow-hidden rounded-xl">
      {/* Revealed Delete Action */}
      <div
        aria-hidden={offsetX === 0}
        className="absolute inset-y-0 right-0 flex items-stretch justify-end bg-red-600"
      >
        <button
          type="button"
          onClick={() => {
            setIsOpen(false);
            setOffsetX(0);
            onDelete();
          }}
          aria-label={deleteLabel}
          className="flex min-w-[88px] min-h-12 items-center justify-center gap-1.5 px-3 text-xs font-bold text-white cursor-pointer"
        >
          <Trash2 className="size-4 shrink-0" />
          <span>{deleteLabel}</span>
        </button>
      </div>

      {/* Foreground Row Content */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: isDragging
            ? "none"
            : "transform 180ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
        className="relative z-10 touch-pan-y bg-surface-light dark:bg-surface-dark"
      >
        {children}
      </div>
    </div>
  );
}
