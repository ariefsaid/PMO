import { useLayoutEffect, useState, type RefObject } from 'react';

/** Measure the painted text rather than guessing from its formatted value or font. */
export function useUnwrappedColumnWidths(
  scrollerRef: RefObject<HTMLDivElement | null>,
  columns: readonly { key: string; unwrapped: boolean }[],
  content: unknown,
  language: unknown,
  offset = 0,
): Record<string, number> {
  const [widths, setWidths] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let frame: number | null = null;
    const measure = () => {
      frame = null;
      const next: Record<string, number> = {};
      const paddingByColumn = new Map<number, number>();
      const zoom = scroller.currentCSSZoom || 1;
      for (const header of scroller.querySelectorAll<HTMLElement>('thead th[data-col-key]')) {
        const key = header.dataset.colKey;
        const button = header.querySelector('button');
        if (!key || !button?.offsetWidth) continue;
        const style = getComputedStyle(header);
        const rail = getComputedStyle(button.parentElement!);
        // ReUI's sort button is intrinsic, including its icon. Its rail uses a negative start margin.
        next[key] = Math.ceil(button.offsetWidth
          + (parseFloat(style.paddingInlineStart) || 0) + (parseFloat(style.paddingInlineEnd) || 0)
          + (parseFloat(style.borderInlineEndWidth) || 0) + (parseFloat(rail.marginInlineStart) || 0));
      }
      const ownTable = scroller.querySelector('table');
      for (const row of scroller.querySelectorAll('tbody tr')) {
        // A table inside an open row's detail has its own columns.
        if (row.closest('table') !== ownTable) continue;
        columns.forEach((column, index) => {
          const cell = row.children[index + offset] as HTMLElement | undefined;
          if (!cell || cell.tagName !== 'TD') return;
          if (!column.unwrapped) {
            // A text column may wrap, but a button in it never does: its natural width is the least the column needs.
            const inset = (parseFloat(getComputedStyle(cell).paddingLeft) || 0) + (parseFloat(getComputedStyle(cell).paddingRight) || 0);
            for (const control of cell.querySelectorAll<HTMLElement>('button, [role=button], [data-slot=progress-cell]')) {
              if (index === 0 || control.closest('.sr-only')) continue;
              const natural = Math.max(control.scrollWidth, control.offsetWidth);
              if (natural > 0 && natural < 400) next[column.key] = Math.max(next[column.key] ?? 0, Math.ceil(natural + inset));
            }
            return;
          }
          const lines = new Map<number, { left: number; right: number }>();
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent?.trim() || node.parentElement?.closest('.sr-only')) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            if (typeof range.getClientRects !== 'function') continue;
            for (const rect of Array.from(range.getClientRects())) {
              const top = Math.round(rect.top);
              const line = lines.get(top);
              lines.set(top, { left: Math.min(line?.left ?? rect.left, rect.left), right: Math.max(line?.right ?? rect.right, rect.right) });
            }
          }
          let padding = paddingByColumn.get(index);
          if (padding === undefined) {
            const style = getComputedStyle(cell);
            padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
            paddingByColumn.set(index, padding);
          }
          for (const line of lines.values()) {
            next[column.key] = Math.max(next[column.key] ?? 0, Math.ceil((line.right - line.left) / zoom + padding));
          }
          for (const progress of cell.querySelectorAll('[data-slot="progress"]')) {
            const figure = progress.parentElement;
            if (figure && getComputedStyle(figure).display === 'inline-flex') {
              // ProgressBar's intrinsic wrapper holds both the track and the unwrapped percentage.
              next[column.key] = Math.max(next[column.key] ?? 0, Math.ceil(figure.offsetWidth + padding));
            }
          }
        });
      }
      setWidths((current) => {
        const keys = Object.keys(next);
        return keys.length === Object.keys(current).length && keys.every((key) => next[key] === current[key]) ? current : next;
      });
    };
    const scheduleMeasure = () => {
      if (frame === null) frame = requestAnimationFrame(measure);
    };
    scheduleMeasure();
    const observer = new MutationObserver(scheduleMeasure);
    observer.observe(scroller, { childList: true, subtree: true });
    window.addEventListener('resize', scheduleMeasure);
    document.fonts?.addEventListener('loadingdone', scheduleMeasure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      document.fonts?.removeEventListener('loadingdone', scheduleMeasure);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [scrollerRef, columns, content, language, offset]);
  return widths;
}

/** The least width that keeps a header label on one line, with room for the sort mark. An estimate at the 14px header type. */
export function headerMinWidth(label: string): number {
  return Math.ceil(label.length * 7.6) + 48;
}
