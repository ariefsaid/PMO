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
 * `attr` is the data attribute that holds a row's or card's task id.
 */
export function findDropTarget(
  point: { x: number; y: number },
  attr: string,
  activeId: string,
  placeOf: (id: string) => string | undefined,
): DropTarget | null {
  if (typeof document.elementsFromPoint !== 'function') return null;
  const place = placeOf(activeId);
  if (place === undefined) return null;
  for (const el of document.elementsFromPoint(point.x, point.y)) {
    const holder = el.closest(`[${attr}]`);
    const id = holder?.getAttribute(attr);
    if (!holder || !id) continue;
    if (id === activeId || placeOf(id) !== place) return null;
    const rect = holder.getBoundingClientRect();
    const edge = point.y < rect.top + rect.height / 2 ? 'before' : 'after';
    return { anchorId: id, edge, top: edge === 'before' ? rect.top : rect.bottom, left: rect.left, width: rect.width };
  }
  return null;
}
