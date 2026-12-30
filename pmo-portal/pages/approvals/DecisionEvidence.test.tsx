import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import { DecisionEvidenceFacts, DecisionBarFrame, DecisionEvidenceHeader } from './DecisionEvidence';

const item = { requester: 'Agung', amountLabel: 'Rp 90.000.000', ageDays: 21, createdAt: '2026-11-27T08:00:00Z' };

it('shows who asks, how much and how long the item has waited at the top of the evidence pane', () => {
  render(<DecisionEvidenceFacts item={item} />);
  const facts = screen.getByRole('list', { name: 'Decision facts' });
  expect(within(facts).getByText('Requested by').nextSibling).toHaveTextContent('Agung');
  expect(within(facts).getByText('Amount').nextSibling).toHaveTextContent('Rp 90.000.000');
  expect(screen.getByTestId('decision-evidence-age')).toHaveTextContent(/21 days · since 27 Nov/);
});

it('leaves out a missing requester or amount and says Under 1 day for a same-day item', () => {
  render(<DecisionEvidenceFacts item={{ requester: null, amountLabel: null, ageDays: 0, createdAt: '2026-12-21T08:00:00Z' }} />);
  const facts = screen.getByRole('list', { name: 'Decision facts' });
  expect(within(facts).queryByText('Requested by')).toBeNull();
  expect(within(facts).queryByText('Amount')).toBeNull();
  expect(screen.getByTestId('decision-evidence-age')).toHaveTextContent(/^Under 1 day/);
});

it('keeps the decision bar in view at the bottom of the screen and names the open item', () => {
  render(<DecisionBarFrame visible title="P25 Rental crane Dec" evidenceFailed={false} bulk={null}><button>Approve</button></DecisionBarFrame>);
  const bar = screen.getByRole('region', { name: 'Decision bar' });
  expect(bar.className).toMatch(/lg:sticky/);
  expect(bar.className).toMatch(/lg:bottom-0/);
  expect(bar.className).toMatch(/max-lg:fixed/);
  expect(bar).toHaveTextContent('Decision for P25 Rental crane Dec');
  expect(within(bar).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
});

it('names the missing evidence in the bar when evidence fails', () => {
  render(<DecisionBarFrame visible title="P25" evidenceFailed bulk={null}><span /></DecisionBarFrame>);
  expect(within(screen.getByRole('region', { name: 'Decision bar' })).getByRole('status')).toHaveTextContent('Evidence has not loaded.');
});

it('shows the bulk bar instead of the item name when rows are ticked', () => {
  render(<DecisionBarFrame visible title="P25" evidenceFailed bulk={<span>2 selected</span>}><span /></DecisionBarFrame>);
  const bar = screen.getByRole('region', { name: 'Decision bar' });
  expect(bar).toHaveTextContent('2 selected');
  expect(bar).not.toHaveTextContent('Decision for P25');
  expect(within(bar).queryByRole('status')).toBeNull();
});

it('hides the bar when nothing is open or ticked', () => {
  render(<DecisionBarFrame visible={false} title={null} evidenceFailed={false} bulk={null}><span /></DecisionBarFrame>);
  expect(screen.getByTestId('decision-bar').className).toMatch(/(^| )hidden( |$)/);
});

const headerItem = { kind: 'procurement', kindLabel: 'Procurement', code: 'PR-2611270024', title: 'P25 Rental crane Dec', href: '/procurement/p25', requester: 'Agung', amountLabel: 'Rp 90.000.000', ageDays: 21, createdAt: '2026-11-27T08:00:00Z', projectName: 'Construction Service Work Unit' } as never;

it('orders the evidence header as kind and code, title with its open link, the three facts, then the project', () => {
  render(<MemoryRouter><DecisionEvidenceHeader item={headerItem} /></MemoryRouter>);
  const chip = screen.getByTestId('decision-evidence-kind');
  expect(chip).toHaveTextContent('Procurement');
  expect(screen.getByTestId('decision-evidence-code')).toHaveTextContent('PR-2611270024');
  const title = screen.getByRole('heading', { name: 'P25 Rental crane Dec' });
  const link = screen.getByRole('link', { name: 'Open procurement' });
  expect(link).toHaveAttribute('href', '/procurement/p25');
  expect(title.parentElement).toContainElement(link);
  const facts = screen.getByRole('list', { name: 'Decision facts' });
  expect(chip.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(title.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const project = screen.getByTestId('decision-evidence-project');
  expect(facts.compareDocumentPosition(project) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(project).toHaveTextContent('Construction Service Work Unit');
});

it('names each kind\'s open link the same way and draws none for a kind with no record page', () => {
  const view = render(<MemoryRouter><DecisionEvidenceHeader item={{ ...(headerItem as object), kind: 'expense', href: '/expenses/e1' } as never} /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Open claim' })).toHaveAttribute('href', '/expenses/e1');
  view.rerender(<MemoryRouter><DecisionEvidenceHeader item={{ ...(headerItem as object), kind: 'timesheets', href: null } as never} /></MemoryRouter>);
  expect(screen.queryByRole('link')).toBeNull();
});

it('tells the approver to reload the evidence before deciding', () => {
  render(<DecisionBarFrame visible title="P25" evidenceFailed bulk={null}><span /></DecisionBarFrame>);
  expect(within(screen.getByRole('region', { name: 'Decision bar' })).getByRole('status')).toHaveTextContent('Evidence has not loaded. Reload it before you decide.');
});

it('draws the record code at the same small size as the kind badge line', () => {
  render(<MemoryRouter><DecisionEvidenceHeader item={{ kind: 'procurement', kindLabel: 'Procurement', code: 'PR-1', title: 'T', href: '/procurement/1', projectName: null, ...item }} /></MemoryRouter>);
  expect(screen.getByTestId('decision-evidence-code')).toHaveClass('text-xs');
});

it('leaves out the requester fact for a timesheet, whose title already names the person, instead of showing its week there', () => {
  render(<MemoryRouter><DecisionEvidenceHeader item={{ kind: 'timesheets', kindLabel: 'Timesheets', code: null, title: 'Tomas Beck', href: null, projectName: null, ...item, requester: 'Week of 14 Dec' }} /></MemoryRouter>);
  expect(screen.queryByText('Requested by')).toBeNull();
  expect(screen.queryByText('Week of 14 Dec')).toBeNull();
});

it('keeps the evidence title at base size on a phone and large from desktop width', () => {
  render(<MemoryRouter><DecisionEvidenceHeader item={{ kind: 'procurement', kindLabel: 'Procurement', code: 'PR-1', title: 'T', href: null, projectName: null, ...item }} /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'T' }).className).toMatch(/text-base.*lg:text-lg/);
});
