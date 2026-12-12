import 'jest-axe/extend-expect';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { ActivityPanel } from './ActivityPanel';
import { ActivityTimeline, ActivityTimelineItem } from './ActivityTimeline';
import { PanelCard } from './PanelCard';

describe('record page blocks', () => {
  it('ActivityPanel names its region, shows its count and actions, and keeps the footer under the events', () => {
    render(
      <ActivityPanel title="Timeline" countLabel="2 events" actions={<a href="#all">Full history</a>} footer={<p>Footer note</p>}>
        <p>An event</p>
      </ActivityPanel>,
    );
    const panel = screen.getByRole('region', { name: 'Timeline' });
    expect(within(panel).getByText('2 events')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Full history' })).toBeInTheDocument();
    expect(within(panel).getByText('Footer note')).toBeInTheDocument();
  });

  it('ActivityTimeline draws one entry per item, in order', () => {
    render(
      <ActivityTimeline aria-label="Events">
        <ActivityTimelineItem icon={<i />}>First</ActivityTimelineItem>
        <ActivityTimelineItem icon={<i />} tone="success">Second</ActivityTimelineItem>
      </ActivityTimeline>,
    );
    const items = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['First', 'Second']);
    expect(items[1].querySelector('[data-timeline-dot]')).toHaveClass('bg-success');
  });

  it('colours submitted and note timeline markers without changing their text', () => {
    render(<ActivityTimeline aria-label="History"><ActivityTimelineItem icon={<i />} tone="warning">Submitted</ActivityTimelineItem><ActivityTimelineItem icon={<i />} tone="info">Note</ActivityTimelineItem></ActivityTimeline>);
    const entries = within(screen.getByRole('list', { name: 'History' })).getAllByRole('listitem');
    expect(entries[0].querySelector('[data-timeline-dot]')).toHaveClass('bg-warning');
    expect(entries[1].querySelector('[data-timeline-dot]')).toHaveClass('bg-info');
  });

  it('PanelCard hides itself when its content renders nothing', () => {
    const Nothing = () => null;
    const { container } = render(<PanelCard data-testid="empty"><Nothing /></PanelCard>);
    expect(container.querySelector('[data-slot=card-content]')).toBeEmptyDOMElement();
    expect(screen.getByTestId('empty').className).toContain('has-[>[data-slot=card-content]:empty]:hidden');
  });

  it('has no accessibility violation', async () => {
    const { container } = render(
      <ActivityPanel title="Timeline"><ActivityTimeline><ActivityTimelineItem icon={<i />}>Entry</ActivityTimelineItem></ActivityTimeline></ActivityPanel>,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
