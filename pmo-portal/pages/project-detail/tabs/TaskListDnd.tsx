/**
 * #3707: drag a task to its place in the grouped List. The grip (a pointer) and a long press (a phone) both start the
 * same drag. The landing line comes from the pointer position (see dropTarget.ts), so no row moves while one is held.
 * The save and the permission rule stay in TasksTab; this module owns the gesture only.
 */
import React, { createContext, useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useDraggable, useSensor, useSensors, type DragMoveEvent } from '@dnd-kit/core';
import { GripVerticalIcon } from 'lucide-react';
import { Spinner } from '@/src/components/shadcn/spinner';
import { KanbanCardSurface } from '@/src/components/blocks/Kanban';
import { DropLine } from '@/src/components/kanban/DropLine';
import { findDropTarget, pointerOf, type DropTarget } from '@/src/components/kanban/dropTarget';

export interface TaskListDndProps {
  /** The place a task may be dropped in (same parent, section and open or finished part). */
  placeOf: (id: string) => string | undefined;
  nameOf: (id: string) => string;
  onDrop: (id: string, anchorId: string, edge: 'before' | 'after') => void;
  /** The task whose new order is being saved: every grip is off until the write ends. */
  savingId: string | null;
  /** Off while a column sort is on: the grips fade. */
  dragOn: boolean;
  children: React.ReactNode;
}

const Live = createContext<{ dragOn: boolean; savingId: string | null; activeId: string | null }>({ dragOn: false, savingId: null, activeId: null });

export const TaskListDnd: React.FC<TaskListDndProps> = ({ placeOf, nameOf, onDrop, savingId, dragOn, children }) => {
  const { t } = useTranslation('project');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );
  const aim = (e: DragMoveEvent) => {
    const point = pointerOf(e.activatorEvent, e.delta);
    setTarget(point ? findDropTarget(point, 'data-row-id', String(e.active.id), placeOf) : null);
  };
  const stop = () => { setActiveId(null); setTarget(null); };
  return (
    <Live.Provider value={{ dragOn, savingId, activeId }}>
      <DndContext
        sensors={sensors}
        onDragStart={(e) => setActiveId(String(e.active.id))}
        onDragMove={aim}
        onDragEnd={(e) => {
          const hit = target;
          stop();
          if (hit) onDrop(String(e.active.id), hit.anchorId, hit.edge);
        }}
        onDragCancel={stop}
        accessibility={{ screenReaderInstructions: { draggable: t('projectDetail.tasks.reorder.keyboard', 'To move with the keyboard, use Move up and Move down in the task menu.') } }}
      >
        {children}
        <DropLine target={target} />
        <DragOverlay dropAnimation={null}>
          {activeId ? <KanbanCardSurface overlay><span className="block text-sm font-medium">{nameOf(activeId)}</span></KanbanCardSurface> : null}
        </DragOverlay>
      </DndContext>
    </Live.Provider>
  );
};

/** The grip cell of a row. The pointer drags from here. It is not a tab stop: Move up and Move down are the keyboard path. */
export const DragGrip: React.FC<{ taskId: string }> = ({ taskId }) => {
  const { t } = useTranslation('project');
  const { dragOn, savingId, activeId } = useContext(Live);
  const busy = savingId !== null;
  const { setNodeRef, listeners } = useDraggable({ id: taskId, disabled: !dragOn || busy });
  const label = t('projectDetail.tasks.reorder.gripLabel', 'Drag to reorder');
  if (savingId === taskId) return <Spinner aria-hidden className="size-4" />;
  return (
    <span
      ref={setNodeRef}
      {...(dragOn && !busy ? listeners : {})}
      data-testid="task-drag-grip"
      title={label}
      aria-label={label}
      aria-disabled={!dragOn || busy || undefined}
      tabIndex={-1}
      onClick={(e) => e.stopPropagation()}
      className={`grid size-8 touch-none place-items-center rounded-md text-muted-foreground ${dragOn && !busy ? 'cursor-grab hover:bg-accent' : 'opacity-40'} ${activeId === taskId ? 'outline-dashed outline-2 outline-border' : ''}`}
    >
      <GripVerticalIcon aria-hidden className="size-4" />
    </span>
  );
};

/** On a phone there is no grip: a long press on the row lifts it. */
export const RowPressHandle: React.FC<{ taskId: string; children: React.ReactNode }> = ({ taskId, children }) => {
  const { dragOn, savingId } = useContext(Live);
  const { setNodeRef, listeners } = useDraggable({ id: taskId, disabled: !dragOn || savingId !== null });
  return <div ref={setNodeRef} {...(dragOn && savingId === null ? listeners : {})} data-testid="task-press-handle">{children}</div>;
};
