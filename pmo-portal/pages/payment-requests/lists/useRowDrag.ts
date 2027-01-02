import { useEffect, useRef, useState } from 'react';
import { findDropTarget, type DropTarget } from '@/src/components/kanban/dropTarget';

/** Below this distance the press on a grip is not a drag yet. */
const START_PX = 6;

/**
 * Dragging a list row by its grip, with a mouse, a pen or a finger. It uses the landing line of the task list and loads no
 * drag library: no row moves while one is held. The typed position and the row menu give the same order without a drag.
 */
export function useRowDrag(onDrop: (movedId: string, anchorId: string, edge: 'before' | 'after') => void) {
  const [heldId, setHeldId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const grip = (id: string) => ({
    onPointerDown: (down: React.PointerEvent<HTMLElement>) => {
      if (down.button !== 0) return;
      down.preventDefault();
      const start = { x: down.clientX, y: down.clientY };
      let hit: DropTarget | null = null;
      let started = false;
      const move = (e: PointerEvent) => {
        if (!started && Math.hypot(e.clientX - start.x, e.clientY - start.y) < START_PX) return;
        if (!started) { started = true; setHeldId(id); }
        hit = findDropTarget({ x: e.clientX, y: e.clientY }, 'data-list-line', id, () => 'list', true);
        setTarget(hit);
      };
      const end = () => {
        for (const [type, fn] of listeners) window.removeEventListener(type, fn);
        stop.current = null; setHeldId(null); setTarget(null);
      };
      const drop = () => { const landed = hit; end(); if (landed) onDrop(id, landed.anchorId, landed.edge); };
      const key = (e: Event) => { if ((e as KeyboardEvent).key === 'Escape') end(); };
      const listeners: [string, EventListener][] = [['pointermove', move as EventListener], ['pointerup', drop], ['pointercancel', end], ['keydown', key]];
      for (const [type, fn] of listeners) window.addEventListener(type, fn);
      stop.current = end;
    },
  });
  return { heldId, target, grip };
}
