import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TimesheetRowIdentity } from './TimesheetRowIdentity';

vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [{ id: 'wo1', wo_number: 'WO 1', title: 'First' }, { id: 'wo2', wo_number: 'WO 2', title: 'Second' }] }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: [{ id: 'civil', name: 'Civil' }, { id: 'mech', name: 'Mechanical' }] }) }));

describe('current timesheet row identity', () => {
  it('follows new and changed attribution and identifies project-level rows', () => {
    const { rerender } = render(<TimesheetRowIdentity project="Project" projectId="p" attribution={{ workOrderId: 'wo1', disciplineId: 'civil' }} enabled />);
    expect(screen.getByText(/Project, WO 1.*Civil/)).toBeInTheDocument();
    rerender(<TimesheetRowIdentity project="Project" projectId="p" attribution={{ workOrderId: 'wo2', disciplineId: 'mech' }} enabled />);
    expect(screen.getByText(/Project, WO 2.*Mechanical/)).toBeInTheDocument();
    rerender(<TimesheetRowIdentity project="Project" projectId="p" attribution={{ workOrderId: null, disciplineId: null }} enabled />);
    expect(screen.getByText(/Project, Project level.*No discipline/)).toBeInTheDocument();
    rerender(<TimesheetRowIdentity project="Project" projectId="p" attribution={{ workOrderId: null, disciplineId: null }} enabled missing />);
    expect(screen.getByText(/Project, No work order selected.*No discipline/)).toBeInTheDocument();
    rerender(<TimesheetRowIdentity project="Project" projectId="p" attribution={{ workOrderId: 'not-loaded', disciplineId: 'not-loaded-discipline' }} enabled />);
    expect(screen.getByText(/Project, not-loaded, not-loaded-discipline/)).toBeInTheDocument();
  });
});
