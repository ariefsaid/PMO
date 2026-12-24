import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MyTasks } from './MyTasks';

const task = (id: string, end_date: string | null) => ({ id, name: `Task ${id}`, status: 'To Do', end_date, project_id: 'p', project_name: 'Site A' });

describe('my tasks due words', () => {
  it('says today, late with days, else the short date, and keeps both buttons', () => {
    render(<MyTasks today="2026-12-24" busyId={null} onSetStatus={vi.fn()}
      tasks={[task('1', '2026-12-24'), task('2', '2026-12-17'), task('3', '2026-12-31')]} />);
    expect(screen.getByText(/Site A · .* · Due today/)).toBeInTheDocument();
    expect(screen.getByText(/7 days overdue/)).toBeInTheDocument();
    expect(screen.getByText(/31 Dec/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-12/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Start' })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Mark done' })).toHaveLength(3);
  });
});
