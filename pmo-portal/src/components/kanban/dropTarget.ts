/**
 * #3707: where a held task would land. dnd-kit reports the pointer; this finds the row or card under it and
 * the boundary (above or below it) the pointer is nearer to. No row moves, so the target stays where it is drawn.
 */
export interface DropTarget {
  anchorId: string;
  edge: 'before' | 'after';
  /** The boundary, in viewport pixels. */
  top: number;
  left: number;
  width: number;
}

/**
 * Where the pointer is on the screen while something is held. dnd-kit's `delta` also counts how far the page scrolled
 * since the start, so start plus delta points at the wrong row once the page scrolls.
 */
export class PointerTracker {
  point: { x: number; y: number } | null = null;
  private readonly read = (e: Event) => {
    const source = (e as TouchEvent).touches?.[0] ?? (e as TouchEvent).changedTouches?.[0] ?? (e as MouseEvent);
    if (typeof source.clientX === 'number') this.point = { x: source.clientX, y: source.clientY };
  };
  start(activator: Event | null): void {
    this.point = null;
    if (activator) this.read(activator);
    for (const type of ['mousemove', 'touchmove']) window.addEventListener(type, this.read, { capture: true, passive: true });
  }
  stop(): void {
    for (const type of ['mousemove', 'touchmove']) window.removeEventListener(type, this.read, { capture: true });
  }
}

/**
 * The boundary under `point`, or null when the pointer is not over a task of the same place as `activeId`.
 * `attr` is the data attribute that holds a row's or card's task id. With `nearest`, a pointer between two cards or
 * below the last one takes the nearest card above or below it. With `parentOf`, "after" an open parent is drawn below
 * its last visible subtask, and the lower half of that subtask means the same place.
 */
export function findDropTarget(
  point: { x: number; y: number },
  attr: string,
  activeId: string,
  placeOf: (id: string) => string | undefined,
  nearest = false,
  parentOf?: (id: string) => string | null | undefined,
): DropTarget | null {
  if (typeof document.elementsFromPoint !== 'function') return null;
  const place = placeOf(activeId);
  if (place === undefined) return null;
  for (const el of document.elementsFromPoint(point.x, point.y)) {
    const holder = el.closest(`[${attr}]`);
    const id = holder?.getAttribute(attr);
    if (!holder || !id) continue;
    if (id === activeId) return null;
    const rect = holder.getBoundingClientRect();
    if (placeOf(id) === place) {
      const hit = boundary(id, rect, point.y);
      return hit.edge === 'after' && parentOf ? { ...hit, top: lastOfBranch(holder, attr, id, parentOf).getBoundingClientRect().bottom } : hit;
    }
    if (!parentOf || point.y < rect.top + rect.height / 2) return null;
    let top = parentOf(id);
    while (top && placeOf(top) !== place) top = parentOf(top);
    if (!top || top === activeId) return null;
    const head = document.querySelector(`[${attr}="${CSS.escape(top)}"]`);
    if (!head || lastOfBranch(head, attr, top, parentOf) !== holder) return null;
    return { anchorId: top, edge: 'after', top: rect.bottom, left: rect.left, width: rect.width };
  }
  if (!nearest) return null;
  let best: { id: string; rect: DOMRect; distance: number } | null = null;
  for (const holder of document.querySelectorAll(`[${attr}]`)) {
    const id = holder.getAttribute(attr)!;
    const rect = holder.getBoundingClientRect();
    if (placeOf(id) !== place || point.x < rect.left || point.x > rect.right) continue;
    const distance = Math.max(rect.top - point.y, point.y - rect.bottom);
    if (!best || distance < best.distance) best = { id, rect, distance };
  }
  return best && best.id !== activeId ? boundary(best.id, best.rect, point.y) : null;
}

/** The last drawn row of the branch under `head`, or `head` itself when it has no open subtask. */
function lastOfBranch(head: Element, attr: string, id: string, parentOf: (id: string) => string | null | undefined): Element {
  const inBranch = (row: string | null) => {
    let up = row ? parentOf(row) : null;
    while (up && up !== id) up = parentOf(up);
    return up === id;
  };
  let last = head;
  for (let row = head.nextElementSibling; row && inBranch(row.getAttribute(attr)); row = row.nextElementSibling) last = row;
  return last;
}

function boundary(anchorId: string, rect: DOMRect, y: number): DropTarget {
  const edge = y < rect.top + rect.height / 2 ? 'before' : 'after';
  return { anchorId, edge, top: edge === 'before' ? rect.top : rect.bottom, left: rect.left, width: rect.width };
}
