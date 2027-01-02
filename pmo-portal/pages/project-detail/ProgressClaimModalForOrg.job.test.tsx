import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import ProgressClaimModalForOrg from './ProgressClaimModalForOrg';

vi.mock('./ProgressClaimModal', () => ({ default: () => <div>Claim form</div> }));
vi.mock('@/src/hooks/useClaimOverCap', () => ({ useClaimOverCap: () => ({ data: 'warn' }) }));

describe('PM-7 claim form start', () => {
  const win = window as unknown as { __pmoAnalyticsTap?: { event: string; properties: Record<string, unknown> }[] };
  beforeEach(async () => {
    (await import('@/src/lib/analytics/jobs')).__resetJobsForTests();
    win.__pmoAnalyticsTap = [];
  });
  afterEach(() => { delete win.__pmoAnalyticsTap; });
  it('sends one start on mount, not on rerender', async () => {
    const props = { boqItems: [], workOrders: [], allocations: [], contractLines: [], contractNet: 0, currencySymbolPrefix: '', hasDownPayment: false, claimedByBoqItem: {}, assessedByBoqItem: {}, assessmentMonth: null, onClose: vi.fn(), onSave: vi.fn(), onError: vi.fn() };
    const view = render(<React.StrictMode><ProgressClaimModalForOrg {...props} /></React.StrictMode>);
    view.rerender(<React.StrictMode><ProgressClaimModalForOrg {...props} /></React.StrictMode>);
    await waitFor(() => expect(win.__pmoAnalyticsTap).toEqual([{ event: 'user_job_started', properties: { job_id: 'PM-7' } }]));
    view.unmount();
    render(<ProgressClaimModalForOrg {...props} />);
    await waitFor(() => expect(win.__pmoAnalyticsTap).toHaveLength(2));
  });
});
