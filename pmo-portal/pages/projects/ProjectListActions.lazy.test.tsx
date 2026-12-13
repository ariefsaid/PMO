import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const loaded = vi.hoisted(() => ({ modal: 0 }));
vi.mock('../../components/ProjectFormModal', () => {
  loaded.modal++;
  return { default: () => <div>Edit form ready</div> };
});
vi.mock('@/src/components/blocks/dialogs', () => ({ ConfirmDialog: () => null }));

import { ProjectListActions } from './ProjectListActions';

it('loads the edit form only when a project is selected for editing', async () => {
  const props = { editTarget: null, setEditTarget: vi.fn(), archiveTarget: null, setArchiveTarget: vi.fn(), archivePending: false, onArchiveConfirm: vi.fn(), onSave: vi.fn(), onError: vi.fn() };
  const { rerender } = render(<ProjectListActions {...props} />);
  expect(loaded.modal).toBe(0);
  rerender(<ProjectListActions {...props} editTarget={{ id: 'p1', name: 'Project' } as ProjectWithRefs} />);
  expect(await screen.findByText('Edit form ready')).toBeInTheDocument();
  expect(loaded.modal).toBe(1);
});
