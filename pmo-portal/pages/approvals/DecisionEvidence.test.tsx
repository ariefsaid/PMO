import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DecisionEvidenceFacts, DecisionBarFrame } from './DecisionEvidence';

const item = { requester: 'Agung', amountLabel: 'Rp 90.000.000', ageDays: 21, createdAt: '2026-11-27T08:00:00Z' };

it('shows who asks, how much and how long the item has waited at the top of the evidence pane', () => {
  render(<DecisionEvidenceFacts item={item} />);
  const facts = screen.getByRole('list', { name: 'Decision facts' });
  expect(within(facts).getByText('Requested by').nextSibling).toHaveTextContent('Agung');
  expect(within(facts).getByText('Amount').nextSibling).toHaveTextContent('Rp 90.000.000');
  expect(screen.getByTestId('decision-evidence-age')).toHaveTextContent(/21 days · since 27 Nov/);
});

it('shows a dash for a missing requester or amount and Today for a same-day item', () => {
  render(<DecisionEvidenceFacts item={{ requester: null, amountLabel: null, ageDays: 0, createdAt: '2026-12-21T08:00:00Z' }} />);
  const facts = screen.getByRole('list', { name: 'Decision facts' });
  expect(within(facts).getByText('Requested by').nextSibling).toHaveTextContent('—');
  expect(within(facts).getByText('Amount').nextSibling).toHaveTextContent('—');
  expect(screen.getByTestId('decision-evidence-age')).toHaveTextContent(/^Today/);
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
