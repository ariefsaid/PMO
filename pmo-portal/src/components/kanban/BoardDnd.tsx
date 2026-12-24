import React, { createContext, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragMoveEvent, type DragStartEvent,
} from '@dnd-kit/core';
import type { DropState } from '@/src/components/blocks/Kanban';
import { prefersReducedMotion } from '@/src/lib/motion';
import type { MoveState } from './useOptimisticMoves';
import { buildAnnouncements, type BoardLabels } from './boardAnnouncements';
import { DropLine } from './DropLine';
import { findDropTarget, PointerTracker, type DropTarget } from './dropTarget';

export interface BoardDndProps extends BoardLabels {
  onMove: (cardId: string, columnId: string) => void;
  /** The card's own column: dropping there is a silent no-op, so it shows no drop cue at all. */
  isHome: (cardId: string, columnId: string) => boolean;
  renderOverlay: (cardId: string) => React.ReactNode;
  /** #3707: a card dropped between two cards of its own column. Absent when the person may not reorder. */
  onReorder?: (cardId: string, anchorId: string, edge: 'before' | 'after') => void;
  children: React.ReactNode;
}

const ActiveCard = createContext<{ activeId: string | null; canDrop: BoardLabels['canDrop']; isHome: BoardDndProps['isHome'] }>({
  activeId: null, canDrop: () => false, isHome: () => false,
});

// The column under the pointer is the target; the overlay-overlap fallback covers a pointer in the gap between columns.
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

export const BoardDnd: React.FC<BoardDndProps> = ({ onMove, isHome, renderOverlay, onReorder, children, ...labels }) => {
  const { t } = useTranslation('boardDrag');
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );
  const [target, setTarget] = useState<DropTarget | null>(null);
  const [pointer] = useState(() => new PointerTracker());
  useEffect(() => () => pointer.stop(), [pointer]);
  const placeOf = (id: string) => document.querySelector(`[data-drop-id="${id}"]`)?.getAttribute('data-drop-place') ?? undefined;
  const landing = (e: DragMoveEvent | DragEndEvent) => {
    const point = onReorder ? pointer.point : null;
    const id = String(e.active.id);
    return point ? findDropTarget(point, 'data-drop-id', id, placeOf, !!e.over && isHome(id, String(e.over.id))) : null;
  };
  const aim = (e: DragMoveEvent) => setTarget(landing(e));
  const end = (e: DragEndEvent) => {
    // Read where the pointer is now: after a fast drop the drawn line can still be one step behind.
    const hit = landing(e);
    pointer.stop();
    setActiveId(null);
    setTarget(null);
    const id = String(e.active.id);
    // Over a gap of its own column the drop is a reorder; over any other column it stays a status change.
    if (hit && onReorder && (!e.over || isHome(id, String(e.over.id)))) { onReorder(id, hit.anchorId, hit.edge); return; }
    if (e.over) onMove(id, String(e.over.id));
  };
  return (
    <ActiveCard.Provider value={{ activeId, canDrop: labels.canDrop, isHome }}>
      <div data-dragging={activeId ? 'true' : undefined}>
        <DndContext
          sensors={sensors}
          collisionDetection={underPointer}
          // Narrow edge zones: the default 20% band scrolled a wide board past the column the pointer was aiming at.
          autoScroll={{ threshold: { x: 0.08, y: 0.15 }, acceleration: 5 }}
          onDragStart={(e: DragStartEvent) => { pointer.start(e.activatorEvent); setActiveId(String(e.active.id)); }}
          onDragMove={aim}
          onDragEnd={end}
          onDragCancel={() => { pointer.stop(); setActiveId(null); setTarget(null); }}
          accessibility={{
            announcements: buildAnnouncements(t, labels),
            screenReaderInstructions: { draggable: t('boardDrag:instructions', "To change status with the keyboard, use the card's status control.") },
          }}
        >
          {children}
          <DropLine target={target} />
          {/* --motion-drawer-in / --ease-out: WAAPI easing can't read CSS vars */}
          {/* The landing card must not catch the pointer: the next card can be under it for 200 ms. */}
          <DragOverlay style={{ pointerEvents: 'none' }} dropAnimation={prefersReducedMotion() ? null : { duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>{activeId ? renderOverlay(activeId) : null}</DragOverlay>
        </DndContext>
      </div>
    </ActiveCard.Provider>
  );
};

/**
 * Column drop target. Children is a render prop receiving the column's drop state while a card is dragged.
 * The div it renders IS the board's column element, so it takes the column's `className`, `data-testid`
 * and an optional `nodeRef` (e.g. the mobile-scroll column registry) rather than adding a wrapper.
 */
export const DroppableColumn: React.FC<{
  id: string;
  className?: string;
  testId?: string;
  nodeRef?: (el: HTMLDivElement | null) => void;
  children: (dropState: DropState | undefined) => React.ReactNode;
}> = ({ id, className, testId, nodeRef, children }) => {
  const { setNodeRef, isOver } = useDroppable({ id });
  const { activeId, canDrop, isHome } = useContext(ActiveCard);
  const dropState: DropState | undefined = !activeId || isHome(activeId, id)
    ? undefined
    : canDrop(activeId, id) ? (isOver ? 'target' : 'allowed') : 'blocked';
  return (
    <div
      ref={(el) => { setNodeRef(el); nodeRef?.(el); }}
      className={className}
      data-testid={testId}
    >
      {children(dropState)}
    </div>
  );
};

/** Pointer/touch drag wrapper. Spreads listeners only: no role/tabIndex, the menu stays the keyboard path. */
export const DraggableCard: React.FC<{ id: string; place?: string; disabled?: boolean; moveState?: MoveState | null; children: React.ReactNode }> = ({ id, place, disabled = false, moveState = null, children }) => {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, disabled: disabled || moveState !== null });
  return (
    <div
      ref={setNodeRef}
      {...(disabled ? {} : listeners)}
      data-drop-id={id}
      data-drop-place={place}
      data-drag-state={moveState ?? undefined}
      aria-busy={moveState === 'saving' ? true : undefined}
      // The held card leaves an empty dashed slot (its picture is the overlay); hidden, not dimmed, so no low-contrast text remains.
      className={isDragging ? 'rounded-lg outline-dashed outline-2 -outline-offset-2 outline-border [&>*]:invisible' : moveState ? 'rounded-lg ring-2 ring-primary/40' : undefined}
    >
      {children}
    </div>
  );
};
