import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TaskDetailHeader } from './TaskDetailHeader';

vi.mock('@/src/components/history/RecordHistoryLink', () => ({ RecordHistoryDrawer: ({ entityType, entityId }: { entityType: string; entityId: string }) => <p>History of {entityType} {entityId}</p> }));

const task = { id: 't1', name: 'Pour slab', status: 'In Progress', assignee: { full_name: 'Diego' }, due_date: null, priority: null, depends_on: [] } as never;
const props = { task, externallyOwned: false, pendingPush: 'idle', canEdit: true, canArchive: false, canDelete: false, onEdit: () => {}, onArchive: () => {}, onDelete: () => {} } as unknown as ComponentProps<typeof TaskDetailHeader>;

describe('TaskDetailHeader', () => {
  it('shows History on the held line and opens the task history', async () => {
    render(<TaskDetailHeader {...props} />);
    await userEvent.click(screen.getByRole('button', { name: /History/ }));
    expect(screen.getByText('History of task t1')).toBeInTheDocument();
  });
});
