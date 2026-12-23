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

/** The pointer position of a drag event: the position where it started plus how far it has moved. */
export function pointerOf(activator: Event | null, delta: { x: number; y: number }): { x: number; y: number } | null {
  if (!activator) return null;
  const touch = (activator as TouchEvent).touches?.[0] ?? (activator as TouchEvent).changedTouches?.[0];
  const source = touch ?? (activator as MouseEvent);
  if (typeof source.clientX !== 'number') return null;
  return { x: source.clientX + delta.x, y: source.clientY + delta.y };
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
