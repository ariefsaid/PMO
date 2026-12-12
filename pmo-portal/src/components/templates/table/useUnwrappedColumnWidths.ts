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
    const measure = () => {
      const next: Record<string, number> = {};
      for (const row of scroller.querySelectorAll('tbody tr')) {
        columns.forEach((column, index) => {
          if (!column.unwrapped) return;
          const cell = row.children[index + offset] as HTMLElement | undefined;
          if (!cell || cell.tagName !== 'TD') return;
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
          const style = getComputedStyle(cell);
          const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
          for (const line of lines.values()) {
            next[column.key] = Math.max(next[column.key] ?? 0, Math.ceil(line.right - line.left + padding));
          }
        });
      }
      setWidths((current) => {
        const keys = Object.keys(next);
        return keys.length === Object.keys(current).length && keys.every((key) => next[key] === current[key]) ? current : next;
      });
    };
    measure();
    const observer = new MutationObserver(measure);
    observer.observe(scroller, { childList: true, characterData: true, subtree: true });
    window.addEventListener('resize', measure);
    document.fonts?.addEventListener('loadingdone', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      document.fonts?.removeEventListener('loadingdone', measure);
    };
  }, [scrollerRef, columns, content, language, offset]);
  return widths;
}
