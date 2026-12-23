/*
 * Windowed message list for long threads (NFR-053; ported from the AssignX client). Only the rows near the visible area are
 * in the DOM; row heights are measured as they render, so bubbles of any length line up.
 */
import { useLayoutEffect, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

/** Threads longer than this render through the virtualiser. */
export const VIRTUALIZE_ABOVE = 200;

export interface VirtualMessageListProps {
  count: number;
  getKey: (index: number) => string;
  renderRow: (index: number) => ReactNode;
  getScrollElement: () => HTMLElement | null;
  /** Key of the newest row; when it changes and `stickToBottom()` is true, the list scrolls to it. */
  lastKey?: string;
  stickToBottom: () => boolean;
  /** Gap below each row, in px (the plain list uses a flex gap). */
  gap?: number;
  estimateSize?: number;
  /** Viewport size to assume before the scroller is measured (first paint, server render, tests). */
  initialRect?: { width: number; height: number };
}

export function VirtualMessageList({
  count,
  getKey,
  renderRow,
  getScrollElement,
  lastKey,
  stickToBottom,
  gap = 16,
  estimateSize = 96,
  initialRect = { width: 640, height: 720 },
}: VirtualMessageListProps) {
  const virtualizer = useVirtualizer({
    count,
    getScrollElement,
    estimateSize: () => estimateSize,
    getItemKey: getKey,
    overscan: 8,
    initialRect,
    // Start at the newest message, like the plain list.
    initialOffset: () => Math.max(0, count * estimateSize - initialRect.height),
  });

  useLayoutEffect(() => {
    if (lastKey && stickToBottom() && count > 0) virtualizer.scrollToIndex(count - 1, { align: "end" });
    // Only a new newest message should move the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastKey]);

  return (
    <div className="relative w-full shrink-0" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((row) => (
        <div
          key={row.key}
          data-index={row.index}
          ref={virtualizer.measureElement}
          className="absolute left-0 top-0 w-full"
          style={{ transform: `translateY(${row.start}px)`, paddingBottom: gap }}
        >
          {renderRow(row.index)}
        </div>
      ))}
    </div>
  );
}
