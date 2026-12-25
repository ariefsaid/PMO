import { useLayoutEffect, useMemo, useState } from 'react';

/** Narrowest the Item column may get before the sheet becomes cards, in px. */
export const SHEET_ITEM_MIN = 240;
const REM = 16;
const SHEET_GAP = 16;
const SHEET_PAD = 32;

/** The sheet width, in px, where the columns plus an Item column of `itemMin` still fit. */
export function sheetMinWidth(columns: string, itemMin = SHEET_ITEM_MIN): number {
  const tracks = columns.replace(/minmax\([^)]*\)/g, 'ITEM').split(/\s+/).filter(Boolean);
  const fixed = tracks.reduce((sum, t) => sum + (t === 'ITEM' ? itemMin : parseFloat(t) * REM), 0);
  return Math.ceil(fixed + (tracks.length - 1) * SHEET_GAP + SHEET_PAD);
}

export interface SheetLayout { ref: (el: HTMLDivElement | null) => void; grid: boolean }

/** Measures the sheet's own width. Until it is measured (and where nothing can be measured) the sheet is a grid. */
export function useSheetLayout(columns: string, itemMin = SHEET_ITEM_MIN): SheetLayout {
  // A callback ref: the sheet may mount later than the form (after the reads it waits for), and it is measured when it does.
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const min = useMemo(() => sheetMinWidth(columns, itemMin), [columns, itemMin]);
  const [grid, setGrid] = useState(true);
  useLayoutEffect(() => {
    if (!el) return undefined;
    const measure = () => {
      // offsetWidth, not getBoundingClientRect: the text size setting zooms the page, and only offsetWidth stays in the same px as `min`.
      const width = el.offsetWidth;
      if (width > 0) setGrid(width >= min);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, min]);
  return { ref: setEl, grid };
}
