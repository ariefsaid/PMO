import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { RecordShell } from './RecordShell';
import { RecordHeader } from './RecordHeader';

describe('RecordShell', () => {
  it('places the shared summary between the header and its tabs', () => {
    render(<MemoryRouter><RecordShell headerCard trail={[{ label: 'Record' }]} header={<p>Record identity</p>} afterHeader={<p>Shared summary</p>} items={[{ value: 'one', label: 'Overview' }, { value: 'two', label: 'Details' }]} value="one" onChange={() => {}} ariaLabel="Sections" idBase="record-order">Body</RecordShell></MemoryRouter>);
    const header = screen.getByTestId('record-shell-header-card');
    expect(header).toContainElement(screen.getByText('Shared summary'));
    expect(screen.getByText('Shared summary').compareDocumentPosition(screen.getByRole('tab', { name: 'Overview' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('keeps the record heading and section tabs together in its header card', () => {
    render(<MemoryRouter><RecordShell headerCard trail={[{ label: 'Record' }]} header={<RecordHeader name="Record" status="Open" />} items={[{ value: 'one', label: 'Overview' }, { value: 'two', label: 'Details' }]} value="one" onChange={() => {}} ariaLabel="Sections" idBase="record-test">Body</RecordShell></MemoryRouter>);
    const card = screen.getByTestId('record-shell-header-card');
    expect(card).toContainElement(screen.getByRole('heading', { name: 'Record' }));
    expect(card).toContainElement(screen.getByRole('tab', { name: 'Overview' }));
  });
  it.each([true, false])('hides a single tab and keeps its content (header card: %s)', (headerCard) => {
    render(<MemoryRouter><RecordShell headerCard={headerCard} trail={[{ label: 'Record' }]} header={<RecordHeader name="Record" status="Open" />} items={[{ value: 'one', label: 'Overview' }]} value="one" onChange={() => {}} ariaLabel="Sections" idBase="single-record-test">Body</RecordShell></MemoryRouter>);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText('Body')).toBeVisible();
  });
  it('keeps a single section panel labelled when its tab row is hidden', () => {
    render(<MemoryRouter><RecordShell headerCard trail={[{ label: 'Claim' }]} header={<RecordHeader name="Claim" status="Draft" />} items={[{ value: 'overview', label: 'Overview' }]} value="overview" onChange={() => {}} ariaLabel="Sections" idBase="claim"><section role="tabpanel" aria-labelledby="claim-tab-overview">Claim content</section></RecordShell></MemoryRouter>);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByRole('tabpanel', { name: 'Overview' })).toHaveTextContent('Claim content');
  });
  it('keeps record work and Activity in the same body layout', () => {
    render(<MemoryRouter><RecordShell trail={[{ label: 'Project' }]} header={<p>Project</p>} items={[{ value: 'tasks', label: 'Tasks' }]} value="tasks" onChange={() => {}} ariaLabel="Sections" idBase="project" sidePanel={<p>Activity</p>}><section role="tabpanel" aria-label="Tasks">Task timeline</section></RecordShell></MemoryRouter>);
    const panel = screen.getByRole('tabpanel', { name: 'Tasks' });
    const activity = screen.getByTestId('record-shell-side');
    expect(panel).toHaveTextContent('Task timeline');
    expect(activity).toHaveTextContent('Activity');
    expect(panel.parentElement?.parentElement).toBe(activity.parentElement);
  });
});
