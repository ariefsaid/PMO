import React, { useState } from 'react';
import { Drawer } from '@/src/components/templates/Drawer';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { TaskProofPanel } from '@/src/components/tasks/TaskProofPanel';
import type { TaskStatus } from '@/src/lib/db/tasks';
import { CommentsSection } from './CommentsSection';

export interface TaskCommentsDrawerProps {
  /** `status` is given where the reader is the task's owner (My tasks): they may then attach proof here too (#2898). */
  task: { id: string; name: string; status?: TaskStatus; proofRequired?: boolean } | null;
  onClose: () => void;
}

/**
 * Read view for a task's comments (#790): opens for ANY reader of the task — no edit right needed — and
 * works for project-less tasks too. RLS decides what posts; this only hosts the section. For the task's owner it also
 * holds the proof of completion, so a check is closed with a note and proof from My tasks whatever the owner's role.
 */
export const TaskCommentsDrawer: React.FC<TaskCommentsDrawerProps> = ({ task, onClose }) => {
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  return (
  <>
  <Drawer open={task !== null} title={task?.name ?? ''} onClose={onClose} onHeldClose={dirty ? () => setAsking(true) : undefined} nestedOpen={asking}>
    {task?.status && (
      <div className="mb-6">
        <TaskProofPanel taskId={task.id} status={task.status} proofRequired={task.proofRequired ?? false} canAttach canSetStatus={false} onMarkDone={() => undefined} />
      </div>
    )}
    {task && <CommentsSection entityType="task" entityId={task.id} onDirtyChange={setDirty} />}
  </Drawer>
  <UnsavedChangesDialog open={asking} onDiscard={() => { setAsking(false); onClose(); }} onKeepEditing={() => setAsking(false)} />
  </>
  );
};
