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
  it('shows the overview tab when a header card has one section', () => {
    render(<MemoryRouter><RecordShell headerCard trail={[{ label: 'Record' }]} header={<RecordHeader name="Record" status="Open" />} items={[{ value: 'one', label: 'Overview' }]} value="one" onChange={() => {}} ariaLabel="Sections" idBase="single-record-test">Body</RecordShell></MemoryRouter>);
    expect(screen.getByTestId('record-shell-header-card')).toContainElement(screen.getByRole('tab', { name: 'Overview' }));
  });
});
