import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const state = vi.hoisted(() => ({ page: vi.fn() }));

vi.mock('@/src/hooks/useIncidents', () => ({ useIncidentsPage: (...args: unknown[]) => state.page(...args) }));

import { IssuesReadAhead } from './IssuesReadAhead';

const view = (search = '') => render(<MemoryRouter initialEntries={[`/projects/p1/issues${search}`]}><IssuesReadAhead projectId="p1" /></MemoryRouter>);

beforeEach(() => state.page.mockReset());

describe('the Issues read starts with the project record', () => {
  it('(P) asks for the first page of the project, with the arguments the list uses', () => {
    view();
    expect(state.page).toHaveBeenCalledWith({ page: 1, pageSize: 50, projectId: 'p1' }, true);
  });

  it.each(['?status=Open', '?q=leak', '?due=overdue', '?page=2', '?pageSize=100'])('(N) %s changes the list read, so no read is started ahead', (search) => {
    view(search);
    expect(state.page).toHaveBeenCalledWith(expect.anything(), false);
  });
});
