import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { ProjectsExportButton } from './ProjectsExportButton';

const { exportXlsx } = vi.hoisted(() => ({ exportXlsx: vi.fn() }));
vi.mock('@/src/components/export', () => ({ useExport: () => ({ exportXlsx, busy: false }) }));
vi.mock('@/src/components/blocks/Toast', async (original) => ({ ...(await original<typeof import('@/src/components/blocks/Toast')>()), useToast: () => ({ toast: vi.fn() }) }));

describe('ProjectsExportButton', () => {
  it('waits for all filtered project figures before building the export', async () => {
    let resolve!: (value: { rows: string[]; columns: never[] }) => void;
    const prepare = vi.fn(() => new Promise<{ rows: string[]; columns: never[] }>((done) => { resolve = done; }));
    render(<ProjectsExportButton prepare={prepare} disabled={false} entity="Projects" label="Export" onExport={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(exportXlsx).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
    resolve({ rows: ['first', 'later'], columns: [] });
    await waitFor(() => expect(exportXlsx).toHaveBeenCalledWith(['first', 'later'], [], 'Projects'));
  });
});
