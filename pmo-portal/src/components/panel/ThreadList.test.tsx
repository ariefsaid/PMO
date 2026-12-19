/**
 * ThreadList component tests.
 * AC-AGP-019: pinned threads surface above unpinned ones, unpinned ordered by recency.
 * NFR-AGP-A11Y-003: semantic tablist, accessible name per thread, pinned/recency conveyed by
 * text (not color alone); tab-strip keyboard focus follows arrow keys.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { AgentThreadListItem } from '@/src/lib/db/agentThreads';
import { ThreadList } from './ThreadList';

function makeThread(overrides: Partial<AgentThreadListItem>): AgentThreadListItem {
  return {
    id: 'thread-1',
    org_id: 'org-1',
    owner_id: 'owner-1',
    title: 'New conversation',
    scope: null,
    pinned_at: null,
    created_at: '2026-07-01T00:00:00.000Z',
    updated_at: '2026-07-01T00:00:00.000Z',
    archived_at: null,
    latestRunId: null,
    ...overrides,
  };
}

describe('ThreadList', () => {
  it('AC-AGP-019 thread list pinned above unpinned', () => {
    // Given: one pinned + two unpinned threads with descending updated_at recency.
    const pinned = makeThread({
      id: 'thread-pinned',
      title: 'Pinned conversation',
      pinned_at: '2026-06-01T00:00:00.000Z',
      updated_at: '2026-06-15T00:00:00.000Z',
    });
    const recent = makeThread({
      id: 'thread-recent',
      title: 'Most recent unpinned',
      updated_at: '2026-07-02T00:00:00.000Z',
    });
    const older = makeThread({
      id: 'thread-older',
      title: 'Older unpinned',
      updated_at: '2026-07-01T00:00:00.000Z',
    });
    // Props arrive already sorted (DAL owns order) — pinned first, then unpinned by recency.
    const threads = [pinned, recent, older];

    render(<ThreadList threads={threads} onOpen={vi.fn()} />);

    // Semantic list with an accessible name.
    const tablist = screen.getByRole('tablist', { name: /recent conversations/i });
    expect(tablist).toBeInTheDocument();

    const items = tablist.querySelectorAll('li');
    expect(items).toHaveLength(3);
    // Rendered order matches the given (pinned-first, then recency) order.
    expect(items[0]).toHaveTextContent('Pinned conversation');
    expect(items[1]).toHaveTextContent('Most recent unpinned');
    expect(items[2]).toHaveTextContent('Older unpinned');

    // Pinned state conveyed by text/aria, not color alone.
    expect(screen.getByText(/pinned/i, { selector: '[data-pinned-marker]' })).toBeInTheDocument();
  });

  it('renders an empty state when there are no threads', () => {
    render(<ThreadList threads={[]} onOpen={vi.fn()} />);
    expect(screen.getByRole('tablist', { name: /recent conversations/i })).toBeInTheDocument();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByText(/no conversations yet/i)).toBeInTheDocument();
  });

  it('each item is a keyboard-operable button that calls onOpen with thread id and latest run id', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const thread = makeThread({ id: 'thread-x', title: 'Talk about project X', latestRunId: 'run-x' });
    render(<ThreadList threads={[thread]} onOpen={onOpen} />);

    const btn = screen.getByRole('tab', { name: /talk about project x/i });
    await user.click(btn);
    expect(onOpen).toHaveBeenCalledWith('thread-x', 'run-x');
  });

  it('marks the open conversation in the tab strip without relying on color alone', () => {
    const active = makeThread({ id: 'thread-active', title: 'Current conversation' });
    const inactive = makeThread({ id: 'thread-other', title: 'Other conversation' });
    render(<ThreadList threads={[active, inactive]} activeThreadId="thread-active" onOpen={vi.fn()} />);

    expect(screen.getByRole('tab', { name: /current conversation/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /other conversation/i })).toHaveAttribute('aria-selected', 'false');
  });

  it('each item is reachable via Tab and activatable via Enter', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const thread = makeThread({ id: 'thread-y', title: 'Keyboard reachable thread', latestRunId: 'run-y' });
    render(<ThreadList threads={[thread]} onOpen={onOpen} />);

    await user.tab();
    expect(screen.getByRole('tab', { name: /keyboard reachable thread/i })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledWith('thread-y', 'run-y');
  });

  it('moves tab focus with the right arrow without changing the selected thread', async () => {
    const user = userEvent.setup();
    const threads = [
      makeThread({ id: 'thread-a', title: 'Conversation A' }),
      makeThread({ id: 'thread-b', title: 'Conversation B' }),
    ];
    render(<ThreadList threads={threads} activeThreadId="thread-a" onOpen={vi.fn()} />);

    const selected = screen.getByRole('tab', { name: /conversation a/i });
    selected.focus();
    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('tab', { name: /conversation b/i })).toHaveFocus();
    expect(selected).toHaveAttribute('aria-selected', 'true');
  });

  it('supports vertical arrows and Home/End focus movement', async () => {
    const user = userEvent.setup();
    const threads = [
      makeThread({ id: 'thread-a', title: 'Conversation A' }),
      makeThread({ id: 'thread-b', title: 'Conversation B' }),
      makeThread({ id: 'thread-c', title: 'Conversation C' }),
    ];
    render(<ThreadList threads={threads} activeThreadId="thread-a" onOpen={vi.fn()} />);
    const first = screen.getByRole('tab', { name: /conversation a/i });
    const second = screen.getByRole('tab', { name: /conversation b/i });
    const last = screen.getByRole('tab', { name: /conversation c/i });

    first.focus();
    await user.keyboard('{ArrowDown}');
    expect(second).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(first).toHaveFocus();
    await user.keyboard('{End}');
    expect(last).toHaveFocus();
    await user.keyboard('{Home}');
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-selected', 'true');
  });

  it('calls onOpen with a null run id for a thread with no runs yet', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const thread = makeThread({ id: 'thread-z', title: 'No runs yet', latestRunId: null });
    render(<ThreadList threads={[thread]} onOpen={onOpen} />);

    await user.click(screen.getByRole('tab', { name: /no runs yet/i }));
    expect(onOpen).toHaveBeenCalledWith('thread-z', null);
  });

  it('AC-AGP-019b renders a scoped thread\'s scope.label as a muted secondary line, only on the scoped row, as part of the row\'s accessible content', () => {
    const scoped = makeThread({
      id: 'thread-scoped',
      title: 'Which of my projects is over budget?',
      scope: { type: 'project', id: 'project-1', label: 'Project Falcon' },
    });
    const unscoped = makeThread({
      id: 'thread-unscoped',
      title: 'General question',
      scope: null,
    });
    render(<ThreadList threads={[scoped, unscoped]} onOpen={vi.fn()} />);

    // The scope label renders as a muted secondary line under the title, using the
    // panel's text-xs text-muted-foreground idiom (not color-only — real text content).
    const scopeLabel = screen.getByText('Project Falcon');
    expect(scopeLabel).toBeInTheDocument();
    expect(scopeLabel).toHaveClass('text-muted-foreground');

    // It appears only on the scoped row.
    expect(screen.queryAllByText('Project Falcon')).toHaveLength(1);

    // It is part of the scoped row's accessible name (button), so a screen reader
    // announces the scope alongside the title.
    const scopedButton = screen.getByRole('tab', { name: /which of my projects is over budget.*project falcon/i });
    expect(scopedButton).toBeInTheDocument();

    // The unscoped row's accessible name has no scope text.
    const unscopedButton = screen.getByRole('tab', { name: /^general question$/i });
    expect(unscopedButton).toBeInTheDocument();
  });

  it('AC-AGP-019b (a11y) exposes a separator between the pinned marker and the title in the accessible name', () => {
    const pinnedThread = makeThread({
      id: 'thread-pinned-a11y',
      title: 'Which of my projects is over budget?',
      pinned_at: '2026-06-01T00:00:00.000Z',
    });
    render(<ThreadList threads={[pinnedThread]} onOpen={vi.fn()} />);

    // Accessible name must read "Pinned<sep>Which of my projects..." — not the marker text
    // concatenated directly onto the title with no separator. getByRole computes the
    // accessible name the same way assistive tech does, so this assertion is a real a11y check.
    expect(
      screen.getByRole('tab', { name: /Pinned[.,\s]which of my projects/i }),
    ).toBeInTheDocument();
  });
});
