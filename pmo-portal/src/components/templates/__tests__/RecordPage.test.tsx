import 'jest-axe/extend-expect';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { MemoryRouter } from 'react-router';
import { CanWrite } from '@/src/auth/usePermission';
import { ActivityPanel } from '@/src/components/blocks/ActivityPanel';
import { RecordHeader } from '../RecordHeader';
import { RecordShell } from '../RecordShell';
import { tabId, tabPanelId } from '@/src/components/ui/tabIds';

// The record page template, tested through its inputs: header, tabs, side panel, and the actions a role may not take.
const role = vi.hoisted(() => ({ current: 'Admin' }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: role.current, effectiveRole: role.current }),
}));

const tabs = [
  { value: 'overview', label: 'Overview' },
  { value: 'lines', label: 'Line items', count: 4 },
];

function Page({ withPanel = true, withEvidence = false }: { withPanel?: boolean; withEvidence?: boolean }) {
  return (
    <MemoryRouter>
      <RecordShell
        trail={[{ label: 'Procurement', href: '/procurement' }, { label: 'PO-2041' }]}
        header={(
          <RecordHeader
            name="PO-2041"
            status={<span>Draft</span>}
            meta="Acme Components"
            stats={[{ label: 'Total', value: '$1,200' }]}
            primaryAction={<CanWrite action="delete" entity="company"><button type="button">Submit order</button></CanWrite>}
          />
        )}
        items={tabs}
        value="overview"
        onChange={() => {}}
        ariaLabel="Order sections"
        idBase="po"
        sideTop={withEvidence ? <p>Budget evidence</p> : undefined}
        afterHeader={<p>Stage row</p>}
        sidePanel={withPanel ? <ActivityPanel title="Activity" countLabel="3 events" description="Receiving notes"><p>Order submitted</p></ActivityPanel> : undefined}
      >
        <div role="tabpanel" id={tabPanelId('po', 'overview')} aria-labelledby={tabId('po', 'overview')}><p>Overview body</p></div>
      </RecordShell>
    </MemoryRouter>
  );
}

describe('record page template', () => {
  it('shows the name, status, facts, tabs and body, with the side panel beside them', () => {
    role.current = 'Admin';
    render(<Page />);
    expect(screen.getByRole('heading', { level: 1, name: 'PO-2041' })).toBeInTheDocument();
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Order sections' })).toBeInTheDocument();
    expect(screen.getByText('Overview body')).toBeInTheDocument();
    const panel = screen.getByRole('region', { name: 'Activity' });
    expect(within(panel).getByText('3 events')).toBeInTheDocument();
    expect(within(panel).getByText('Order submitted')).toBeInTheDocument();
    // The tabs and body sit in the main column, the panel in its own complementary column.
    expect(screen.getByTestId('record-shell-side')).toContainElement(panel);
    expect(screen.getByTestId('record-shell-side')).not.toContainElement(screen.getByText('Overview body'));
  });

  it('reads in this order: header, stage row, evidence, body, then the side panel', () => {
    render(<Page withEvidence />);
    const order = ['PO-2041', 'Stage row', 'Budget evidence', 'Overview body', 'Order submitted'].map((text) => screen.getAllByText(text)[0]);
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getByTestId('record-shell-evidence')).toContainElement(screen.getByText('Budget evidence'));
  });

  it('draws no side column without a side panel', () => {
    render(<Page withPanel={false} />);
    expect(screen.queryByTestId('record-shell-side')).not.toBeInTheDocument();
    expect(screen.getByText('Overview body')).toBeInTheDocument();
  });

  it('hides an action the role may not take', () => {
    role.current = 'Engineer';
    render(<Page />);
    expect(screen.queryByRole('button', { name: 'Submit order' })).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    role.current = 'Admin';
  });

  it('shows the action to a role that may take it', () => {
    role.current = 'Admin';
    render(<Page />);
    expect(within(screen.getByTestId('record-header-actions')).getByRole('button', { name: 'Submit order' })).toBeInTheDocument();
  });

  it('has no accessibility violation', async () => {
    role.current = 'Admin';
    const { container } = render(<Page />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
