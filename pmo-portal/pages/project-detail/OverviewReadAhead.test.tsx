import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const state = vi.hoisted(() => ({ tasks: vi.fn() }));

vi.mock('@/src/hooks/useTasks', () => ({ useTasks: (...args: unknown[]) => state.tasks(...args) }));

import { OverviewReadAhead } from './OverviewReadAhead';

beforeEach(() => state.tasks.mockReset());

describe('Overview reads that the summary read does not carry start beside it', () => {
  it('(P) starts the task read for the project', () => {
    render(<OverviewReadAhead projectId="p1" />);
    expect(state.tasks).toHaveBeenCalledWith('p1');
  });
});
