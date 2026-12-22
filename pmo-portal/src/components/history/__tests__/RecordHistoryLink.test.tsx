import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecordHistoryLink } from '../RecordHistoryLink';

vi.mock('../RecordHistory', () => ({ RecordHistory: ({ entityType, entityId, hideAmounts, includeChildren }: { entityType: string; entityId: string; hideAmounts?: boolean; includeChildren?: boolean }) => <p>History of {entityType} {entityId}{hideAmounts ? ' hidden' : ''}{includeChildren ? ' children' : ''}</p> }));

describe('RecordHistoryLink', () => {
  it('reads nothing until it opens, then shows the record history in a drawer', async () => {
    render(<RecordHistoryLink entityType="company" entityId="c1" />);
    expect(screen.queryByText(/History of/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByText('History of company c1')).toBeInTheDocument();
  });
});

describe('RecordHistoryDrawer', () => {
  it('opens the history for a held line without its own button', async () => {
    const { RecordHistoryDrawer } = await import('../RecordHistoryLink');
    render(<RecordHistoryDrawer entityType="task" entityId="t1" onClose={() => {}} />);
    expect(await screen.findByText('History of task t1')).toBeInTheDocument();
  });
});

describe('RecordHistoryLink options', () => {
  it('passes hideAmounts and includeChildren to the history read', async () => {
    render(<RecordHistoryLink entityType="procurement" entityId="p1" hideAmounts includeChildren />);
    await userEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByText('History of procurement p1 hidden children')).toBeInTheDocument();
  });
});
