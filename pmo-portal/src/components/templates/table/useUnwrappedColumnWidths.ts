import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Text is sampled from this many rows. ponytail: an estimate for sharing width, so later rows may still wrap. */
const TEXT_ROWS = 50;
/** Room for an icon or picture before the text. */
const LEAD_ROOM = 64;

export interface MeasuredWidths {
  /** The width under which content is cut: a header, a figure, a date or a button. */
  least: Record<string, number>;
  /** The width at which a text column's longest text stays on one line. */
  natural: Record<string, number>;
  /** The width of a text column's longest word: under this, a word breaks. An estimate from the text's average letter. */
  word: Record<string, number>;
}

const sameWidths = (a: Record<string, number>, b: Record<string, number>) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

/** A page that ends a text in an ellipsis accepts a narrower column, so that text sets no least width. */
const endsInEllipsis = (element: Element, cell: Element) => {
  const clipped = element.closest('.truncate, .text-ellipsis');
  return clipped !== null && clipped !== cell && cell.contains(clipped);
};

/** Measure the painted text rather than guessing from its formatted value or font. */
export function useUnwrappedColumnWidths(
  scrollerRef: RefObject<HTMLDivElement | null>,
  columns: readonly { key: string; unwrapped: boolean }[],
  content: unknown,
  language: unknown,
  offset = 0,
): MeasuredWidths {
  const [widths, setWidths] = useState<MeasuredWidths>({ least: {}, natural: {}, word: {} });
  const measured = useRef<string | null>(null);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let frame: number | null = null;
    const measure = () => {
      frame = null;
      // A redraw with the same text needs the same widths. Reading every cell again is slow, and its answer could differ.
      const shown = `${offset}|${columns.map((column) => `${column.key}${column.unwrapped ? '!' : ''}`).join()}|${scroller.querySelectorAll('tbody tr').length}|${scroller.querySelectorAll('button, [role=button], [data-slot]').length}|${scroller.textContent}`;
      if (shown === measured.current) return;
      measured.current = shown;
      const next: Record<string, number> = {};
      const natural: Record<string, number> = {};
      const word: Record<string, number> = {};
      const paddingByColumn = new Map<number, number>();
      const paddingOf = (index: number, cell: HTMLElement) => {
        let padding = paddingByColumn.get(index);
        if (padding === undefined) {
          const style = getComputedStyle(cell);
          padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
          paddingByColumn.set(index, padding);
        }
        return padding;
      };
      const zoom = scroller.currentCSSZoom || 1;
      for (const header of scroller.querySelectorAll<HTMLElement>('thead th[data-col-key]')) {
        const key = header.dataset.colKey;
        const button = header.querySelector<HTMLElement>('button, [data-header-label]');
        if (!key || !button?.offsetWidth) continue;
        const style = getComputedStyle(header);
        const rail = getComputedStyle(button.parentElement!);
        // ReUI's sort button is intrinsic, including its icon. Its rail uses a negative start margin.
        next[key] = Math.ceil(button.offsetWidth
          + (parseFloat(style.paddingInlineStart) || 0) + (parseFloat(style.paddingInlineEnd) || 0)
          + (parseFloat(style.borderInlineEndWidth) || 0) + (parseFloat(rail.marginInlineStart) || 0));
      }
      const ownTable = scroller.querySelector('table');
      // A table inside an open row's detail has its own columns.
      Array.from(scroller.querySelectorAll('tbody tr')).filter((row) => row.closest('table') === ownTable).forEach((row, rowIndex) => {
        columns.forEach((column, index) => {
          const cell = row.children[index + offset] as HTMLElement | undefined;
          // A heading that spans the whole row measures no column.
          if (!cell || !/^T[DH]$/.test(cell.tagName) || (cell as HTMLTableCellElement).colSpan > 1) return;
          // A one-line badge needs its dot, its padding and its whole word, not only the width of its text.
          for (const badge of index === 0 && !column.unwrapped ? [] : cell.querySelectorAll<HTMLElement>('[data-slot=badge], [data-slot=status-badge]')) {
            if (!badge.offsetWidth || endsInEllipsis(badge, cell) || getComputedStyle(badge).whiteSpace !== 'nowrap') continue;
            const cut = Array.from(badge.children).reduce((sum, part) => sum + Math.max(0, part.scrollWidth - part.clientWidth), 0);
            const width = badge.offsetWidth + (badge.lastElementChild?.clientWidth ? cut : 0);
            if (width < 240) next[column.key] = Math.max(next[column.key] ?? 0, Math.ceil(width + paddingOf(index, cell)) + 1);
          }
          if (!column.unwrapped) {
            // A text column may wrap, but a button in it never does: its natural width is the least the column needs.
            for (const control of cell.querySelectorAll<HTMLElement>('button, [role=button], [data-slot=progress-cell]')) {
              if (index === 0 || control.closest('.sr-only') || endsInEllipsis(control, cell) || control.querySelector('.truncate, .text-ellipsis')) continue;
              const width = Math.max(control.scrollWidth, control.offsetWidth);
              if (width > 0 && width < 400) next[column.key] = Math.max(next[column.key] ?? 0, Math.ceil(width + paddingOf(index, cell)));
            }
            if (rowIndex >= TEXT_ROWS || !cell.offsetWidth) return;
            // The lines of one wrapped text add up to its width on one line. Text in one block is one text.
            const texts = new Map<Element, { width: number; left: number; content: string; nowrap: boolean }>();
            const cellLeft = cell.getBoundingClientRect().left;
            const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              let parent = node.parentElement;
              if (!parent || !node.textContent?.trim() || parent.closest('.sr-only')) continue;
              // Inline parts (a code, an arrow, a second code) run on one line.
              while (parent !== cell && parent.parentElement && getComputedStyle(parent).display === 'inline') parent = parent.parentElement;
              const range = document.createRange();
              range.selectNodeContents(node);
              // An item in a wrapping row can move to the next line, so its place on this line is not room it needs.
              const wrapping = parent.closest('.flex-wrap');
              const rowLeft = wrapping && cell.contains(wrapping) ? wrapping.getBoundingClientRect().left : undefined;
              const text = texts.get(parent) ?? { width: 0, left: Infinity, content: '', nowrap: getComputedStyle(parent).whiteSpace === 'nowrap' };
              text.content += node.textContent;
              let rects = Array.from(range.getClientRects?.() ?? []);
              // A text that cannot wrap has one line. When an ellipsis cuts it, the browser reports two boxes: the whole text
              // and the part that shows. Their sum would ask for more width, and the column would flip between two widths.
              if (text.nowrap) rects = rects.sort((one, other) => other.width - one.width).slice(0, 1);
              for (const rect of rects) {
                // A line break swallows one space.
                text.width += rect.width + (text.width > 0 ? 4 : 0);
                text.left = Math.min(text.left, (rowLeft ?? rect.left) - cellLeft);
              }
              texts.set(parent, text);
            }
            for (const [block, text] of texts) {
              if (text.width === 0) continue;
              const inset = Math.min(LEAD_ROOM, Math.max(0, text.left)) / zoom + paddingOf(index, cell) / 2;
              // Text that cannot wrap is cut in a narrower column.
              if (text.nowrap && !endsInEllipsis(block, cell) && text.width < 400) next[column.key] = Math.max(next[column.key] ?? 0, Math.ceil(text.width / zoom + inset));
              // A browser also breaks a line after a hyphen.
              const longest = text.nowrap ? text.content.length : Math.max(...text.content.trim().split(/\s+|(?<=-)/).map((part) => part.length));
              natural[column.key] = Math.max(natural[column.key] ?? 0, Math.ceil(text.width / zoom + inset) + 4);
              word[column.key] = Math.max(word[column.key] ?? 0, Math.ceil((text.width / zoom) * Math.min(1, (longest * 1.1) / text.content.trim().length) + inset));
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
          for (const line of lines.values()) {
            next[column.key] = Math.max(next[column.key] ?? 0, Math.ceil((line.right - line.left) / zoom + paddingOf(index, cell)));
          }
          for (const progress of cell.querySelectorAll('[data-slot="progress"]')) {
            const figure = progress.parentElement;
            // The bar flexes and its percentage does not. Inside a flex cell the wrapper takes the column's own width, so add up
            // the parts: the bar at its minimum, what stands beside it, and the gaps.
            if (!figure || !getComputedStyle(figure).display.endsWith('flex')) continue;
            const beside = Array.from(figure.children).filter((part): part is HTMLElement => part !== progress && part instanceof HTMLElement);
            const parts = (parseFloat(getComputedStyle(progress).minWidth) || 0) + beside.reduce((sum, part) => sum + part.offsetWidth, 0)
              + (parseFloat(getComputedStyle(figure).columnGap) || 0) * beside.length;
            next[column.key] = Math.max(next[column.key] ?? 0, Math.ceil(parts + paddingOf(index, cell)));
          }
        });
      });
      setWidths((current) => (sameWidths(next, current.least) && sameWidths(natural, current.natural) && sameWidths(word, current.word)
        ? current : { least: next, natural, word }));
    };
    const scheduleMeasure = () => {
      if (frame === null) frame = requestAnimationFrame(measure);
    };
    scheduleMeasure();
    const observer = new MutationObserver(scheduleMeasure);
    observer.observe(scroller, { childList: true, subtree: true });
    const measureAgain = () => { measured.current = null; scheduleMeasure(); };
    window.addEventListener('resize', measureAgain);
    document.fonts?.addEventListener('loadingdone', measureAgain);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measureAgain);
      document.fonts?.removeEventListener('loadingdone', measureAgain);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [scrollerRef, columns, content, language, offset]);
  return widths;
}

/** The least width that keeps a header label on one line, with room for the sort mark. An estimate at the 14px header type. */
export function headerMinWidth(label: string): number {
  return Math.ceil(label.length * 7.6) + 48;
}
