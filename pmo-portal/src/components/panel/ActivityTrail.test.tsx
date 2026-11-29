/**
 * ActivityTrail component tests — the persistent, legible activity checklist shown
 * while an agent run is in flight.
 *
 * Each step exposes its label, order, result detail and completion status. Thinking owns the
 * run's single status announcement, so this trace remains outside another live region.
 * Renders nothing when the trail is empty.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { ActivityTrail } from './ActivityTrail';
import type { TrailStep } from '@/src/hooks/useAssistantPanel';

describe('ActivityTrail', () => {
  it('renders nothing when items is empty', () => {
    const { container } = render(<ActivityTrail items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders a done row with a check glyph, the friendly label, and the detail', () => {
    const items: TrailStep[] = [
      { id: 'a', label: 'Looking up projects…', done: true, detail: '4 found' },
    ];
    render(<ActivityTrail items={items} />);

    const list = screen.getByRole('list', { name: /assistant activity/i });
    expect(list).not.toHaveAttribute('aria-live');

    expect(screen.getByText('Checking your projects')).toBeInTheDocument();
    expect(screen.getByText(/4 results/)).toBeInTheDocument();
    // ✓ check glyph is present (aria-hidden)
    expect(list.textContent).toContain('✓');
    expect(screen.getByText('Done')).toBeInTheDocument();
  });

  it('renders the current step as an in-progress numbered task row', () => {
    const items: TrailStep[] = [
      { id: 'b', label: 'Looking up crm activities…', done: false },
    ];
    render(<ActivityTrail items={items} />);

    const list = screen.getByRole('list', { name: /assistant activity/i });
    expect(screen.getByText(/Looking for CRM activity/)).toBeInTheDocument();
    expect(list.textContent).toContain('1');
    expect(list.textContent).not.toContain('✓');
    expect(screen.getByText('In progress')).toBeInTheDocument();
  });

  it('renders a mixed trail with a done row followed by the current row', () => {
    const items: TrailStep[] = [
      { id: 'a', label: 'Looking up projects…', done: true, detail: '4 found' },
      { id: 'b', label: 'Looking up crm activities…', done: false },
    ];
    render(<ActivityTrail items={items} />);

    expect(screen.getByText('Checking your projects')).toBeInTheDocument();
    expect(screen.getByText(/4 results/)).toBeInTheDocument();
    expect(screen.getByText(/Looking for CRM activity/)).toBeInTheDocument();
  });

  it('renders a done row without a detail when detail is absent', () => {
    const items: TrailStep[] = [
      { id: 'c', label: 'Logging an activity…', done: true },
    ];
    render(<ActivityTrail items={items} />);

    expect(screen.getByText('Logging an activity')).toBeInTheDocument();
    expect(screen.queryByText(/found/i)).not.toBeInTheDocument();
  });

  it('marks an interrupted task row as failed', () => {
    render(<ActivityTrail items={[{ id: 'failed', label: 'Reading work orders', done: false, failed: true }]} />);
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Reading work orders')).toBeInTheDocument();
  });
});
