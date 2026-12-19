/**
 * Chat component tests.
 * NFR-AP-PERF-003: transcript cap at 200 visible entries + "Show earlier" affordance.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { TranscriptEntry } from '@/src/hooks/useAssistantPanel';
import { Chat } from './Chat';
import { BahasaProvider } from '@/test/bahasa';

function makeEntries(count: number): TranscriptEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `entry-${i}`,
    event: {
      id: `id-${i}`,
      runId: 'test-run',
      type: 'system' as const,
      text: `Entry ${i}`,
      createdAt: new Date().toISOString(),
    },
  }));
}

describe('Chat — NFR-AP-PERF-003 entry cap', () => {
  // The cap is a private constant; its value is pinned through the visible boundary:
  // 200 entries render uncapped, 201+ hide the oldest behind "Show earlier".

  it('renders all entries when count ≤ 200 (no cap, no Show earlier)', () => {
    const entries = makeEntries(200);
    render(<Chat transcript={entries} />);

    // All 200 entries should be visible
    expect(screen.getByText('Entry 0')).toBeInTheDocument();
    expect(screen.getByText('Entry 199')).toBeInTheDocument();

    // No "Show earlier" button
    expect(screen.queryByRole('button', { name: /show earlier/i })).not.toBeInTheDocument();
  });

  it('NFR-AP-PERF-003 caps at 200 when transcript has 201+ entries — shows "Show earlier"', () => {
    const entries = makeEntries(201);
    render(<Chat transcript={entries} />);

    // The OLDEST entry (Entry 0) should be hidden (capped)
    expect(screen.queryByText('Entry 0')).not.toBeInTheDocument();
    // The most recent 200 entries should be visible
    expect(screen.getByText('Entry 1')).toBeInTheDocument();
    expect(screen.getByText('Entry 200')).toBeInTheDocument();

    // "Show earlier" button must be present
    expect(screen.getByRole('button', { name: /show earlier/i })).toBeInTheDocument();
  });

  it('NFR-AP-PERF-003 "Show earlier" button reveals all entries when clicked', async () => {
    const user = userEvent.setup();
    const entries = makeEntries(205);
    render(<Chat transcript={entries} />);

    // Initially Entry 0..4 are hidden
    expect(screen.queryByText('Entry 0')).not.toBeInTheDocument();

    const showBtn = screen.getByRole('button', { name: /show earlier/i });
    await user.click(showBtn);

    // All entries including Entry 0 should now be visible
    expect(screen.getByText('Entry 0')).toBeInTheDocument();
    expect(screen.getByText('Entry 204')).toBeInTheDocument();

    // "Show earlier" button should disappear after expansion
    expect(screen.queryByRole('button', { name: /show earlier/i })).not.toBeInTheDocument();
  });

  it('renders empty slot when transcript is empty', () => {
    render(<Chat transcript={[]} emptySlot={<div>Empty here</div>} />);
    expect(screen.getByText('Empty here')).toBeInTheDocument();
    expect(screen.getByRole('log')).toHaveClass('min-h-full', 'justify-end');
  });

  it('keeps a populated log content-sized so trailing status rows follow the latest message', () => {
    render(<Chat transcript={makeEntries(1)} trailing={<div>Still working</div>} />);
    expect(screen.getByRole('log')).not.toHaveClass('min-h-full', 'justify-end');
    expect(screen.getByRole('log').nextElementSibling).toHaveTextContent('Still working');
  });
});

describe('Chat — #2126 pin-to-bottom', () => {
  it('auto-scroll pins with behavior instant (streaming must not tween)', () => {
    const calls: ScrollIntoViewOptions[] = [];
    const original = window.HTMLElement.prototype.scrollIntoView;
    window.HTMLElement.prototype.scrollIntoView = function spy(arg?: ScrollIntoViewOptions) {
      calls.push(arg ?? {});
    } as typeof window.HTMLElement.prototype.scrollIntoView;
    try {
      render(<Chat transcript={makeEntries(3)} />);
      // Deliberate #2126 behaviour change: the pin is instant so a new chunk never
      // interrupts the previous chunk's smooth tween (the panel kept moving for the
      // whole response). The scroll-to-bottom itself still happens.
      expect(calls.some((c) => c.behavior === 'instant' && c.block === 'end')).toBe(true);
    } finally {
      window.HTMLElement.prototype.scrollIntoView = original;
    }
  });
});

describe('Chat — AC-AGP-022 thumbs feedback persists', () => {
  function makeAssistantEntry(id: string, text: string): TranscriptEntry {
    return {
      key: id,
      event: {
        id,
        runId: 'test-run',
        type: 'assistant',
        text,
        createdAt: new Date().toISOString(),
      },
    };
  }

  function makeUserEntry(id: string, text: string): TranscriptEntry {
    return {
      key: id,
      event: {
        id,
        runId: 'test-run',
        type: 'user',
        text,
        createdAt: new Date().toISOString(),
      },
    };
  }

  function makeToolEntry(id: string): TranscriptEntry {
    return {
      key: id,
      event: {
        id,
        runId: 'test-run',
        type: 'tool',
        payload: { toolName: 'query_entity' },
        createdAt: new Date().toISOString(),
      },
    };
  }

  it('AC-AGP-022 thumbs feedback persists', async () => {
    const user = userEvent.setup();
    const onRate = vi.fn();
    const entries = [
      makeUserEntry('u1', 'How many active projects?'),
      makeToolEntry('t1'),
      makeAssistantEntry('a1', 'You have 4 active projects.'),
    ];
    render(<Chat transcript={entries} onRate={onRate} />);

    // Thumbs appear only on the assistant row — scope queries to that row.
    const assistantBubble = screen.getByTestId('assistant-bubble');
    const assistantRow = assistantBubble.closest('[data-transcript-item]') ?? assistantBubble.parentElement!;

    const goodBtn = within(assistantRow as HTMLElement).getByRole('button', { name: /good response/i });
    const badBtn = within(assistantRow as HTMLElement).getByRole('button', { name: /bad response/i });
    expect(goodBtn).toBeInTheDocument();
    expect(badBtn).toBeInTheDocument();

    // No thumbs on the user or tool rows — exactly one of each thumb button total.
    expect(screen.getAllByRole('button', { name: /good response/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /bad response/i })).toHaveLength(1);

    // Click thumbs-down → a downvote-reason picker appears with the four options.
    await user.click(badBtn);
    expect(screen.getByRole('button', { name: /inaccurate/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /not helpful/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /wrong tool/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /too slow/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /inaccurate/i }));
    expect(onRate).toHaveBeenCalledWith('a1', 'down', 'inaccurate');
  });

  it('thumbs-up calls onRate with rating up and no reason', async () => {
    const user = userEvent.setup();
    const onRate = vi.fn();
    const entries = [makeAssistantEntry('a2', 'Here is your answer.')];
    render(<Chat transcript={entries} onRate={onRate} />);

    await user.click(screen.getByRole('button', { name: /good response/i }));
    expect(onRate).toHaveBeenCalledWith('a2', 'up', undefined);
  });

  it('does not render thumbs when onRate is not provided', () => {
    const entries = [makeAssistantEntry('a3', 'Answer without feedback wiring.')];
    render(<Chat transcript={entries} />);
    expect(screen.queryByRole('button', { name: /good response/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /bad response/i })).not.toBeInTheDocument();
  });

  it('thumbs buttons are keyboard-operable with visible focus', async () => {
    const user = userEvent.setup();
    const onRate = vi.fn();
    const entries = [makeAssistantEntry('a4', 'Keyboard reachable answer.')];
    render(<Chat transcript={entries} onRate={onRate} />);

    await user.tab();
    // The redesigned answer actions row starts with Copy, followed by Retry and ratings.
    expect(screen.getByRole('button', { name: /copy/i })).toHaveFocus();
  });

  it('shows one answer actions row for a multi-step assistant turn, on the final message only', () => {
    const entries = [
      makeUserEntry('u-multi', 'Check my projects.'),
      makeAssistantEntry('a-intermediate', "I'll check the projects."),
      makeToolEntry('t-multi'),
      makeAssistantEntry('a-final', 'Two projects need attention.'),
    ];
    render(<Chat transcript={entries} onRate={vi.fn()} onRetry={vi.fn()} />);

    const copyButtons = screen.getAllByRole('button', { name: 'Copy' });
    const goodButtons = screen.getAllByRole('button', { name: 'Good response' });
    expect(copyButtons).toHaveLength(1);
    expect(goodButtons).toHaveLength(1);
    expect(copyButtons[0].closest('[data-transcript-item]')).toHaveTextContent('Two projects need attention.');
    expect(copyButtons[0].closest('[data-transcript-item]')).not.toHaveTextContent("I'll check the projects.");
  });

  it('localizes legacy tool names and humanizes unknown tool keys in the reasoning row', () => {
    const entries: TranscriptEntry[] = [
      makeUserEntry('u-overdue', 'What is overdue?'),
      { key: 't-overdue', event: { id: 't-overdue', runId: 'test-run', type: 'tool', payload: { name: 'whats_overdue' }, createdAt: new Date().toISOString() } },
      makeAssistantEntry('a-overdue', 'The overdue work is listed.'),
      makeUserEntry('u-custom', 'Check the custom tool.'),
      { key: 't-custom', event: { id: 't-custom', runId: 'test-run', type: 'tool', payload: { name: 'custom_tool_name' }, createdAt: new Date().toISOString() } },
      makeAssistantEntry('a-custom', 'The custom check is complete.'),
    ];
    render(<BahasaProvider><Chat transcript={entries} /></BahasaProvider>);
    const reasoningRows = screen.getAllByTestId('turn-summary');
    expect(reasoningRows[0]).toHaveTextContent('pekerjaan terlambat');
    expect(reasoningRows[1]).toHaveTextContent('custom tool name');
    expect(reasoningRows.map((row) => row.textContent).join(' ')).not.toContain('_');
  });
});

describe('Chat — #2047 performance audit', () => {
  const counts: Record<string, number> = {};
  const mk = (i: number, text: string): TranscriptEntry => ({
    key: `p${i}`,
    event: { id: `p${i}`, runId: 'r', type: 'assistant', text, createdAt: '2026-01-01T00:00:00Z' },
  });

  it('AC-2047-PERF-1 re-renders only the streaming item per frame', async () => {
    vi.resetModules();
    vi.doMock('./Markdown', () => ({
      Markdown: ({ text }: { text: string }) => {
        counts[text] = (counts[text] ?? 0) + 1;
        return <p>{text}</p>;
      },
    }));
    const { Chat: ChatUnderCount } = await import('./Chat');
    const early = [mk(0, 'first'), mk(1, 'second'), mk(2, 'third')];
    const { rerender } = render(<ChatUnderCount transcript={[...early, mk(3, 'str')]} phase="running" />);
    rerender(<ChatUnderCount transcript={[...early, mk(3, 'stream')]} phase="running" />);
    expect(counts.first).toBe(1);
    expect(counts.second).toBe(1);
    expect(counts.third).toBe(1);
    expect(counts.stream).toBe(1);
    vi.doUnmock('./Markdown');
  });
});

describe('Chat — tool chips and streaming caret', () => {
  const tool = (i: number, entity: string): TranscriptEntry => ({
    key: `t${i}`,
    event: { id: `t${i}`, runId: 'r', type: 'tool', payload: { entity, rowCount: i }, createdAt: '2026-01-01T00:00:00Z' },
  });
  const answer = (text: string): TranscriptEntry => ({
    key: 'a1',
    event: { id: 'a1', runId: 'r', type: 'assistant', text, createdAt: '2026-01-01T00:00:00Z' },
  });

  it('AC-AP-013 consecutive tool calls stay grouped until the user opens the run', async () => {
    const user = userEvent.setup();
    render(<Chat transcript={[tool(1, 'projects'), tool(2, 'invoices'), answer('done')]} />);
    expect(screen.getAllByRole('list')).toHaveLength(1);
    await user.click(screen.getByTestId('turn-summary').querySelector('summary') as HTMLElement);
    const toolList = screen.getByRole('list', { name: 'Tool calls' });
    const rows = within(toolList).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('Looking up')).toBeInTheDocument();
    expect(within(rows[0]).getByText('projects')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Looking up')).toBeInTheDocument();
    expect(within(rows[1]).getByText('invoices')).toBeInTheDocument();
  });

  it('opens an assistant turn with tool details and elapsed time', () => {
    const entries: TranscriptEntry[] = [
      {
        key: 'user',
        event: { id: 'user', runId: 'r', type: 'user', text: 'Summarize the schedule.', createdAt: '2026-11-28T11:59:59.000Z' },
      },
      {
        key: 'tool-1',
        event: { id: 'tool-1', runId: 'r', type: 'tool', payload: { entity: 'projects' }, createdAt: '2026-11-28T12:00:00.000Z' },
      },
      {
        key: 'tool-2',
        event: { id: 'tool-2', runId: 'r', type: 'tool', payload: { entity: 'tasks' }, createdAt: '2026-11-28T12:00:01.000Z' },
      },
      {
        key: 'answer',
        event: { id: 'answer', runId: 'r', type: 'assistant', text: 'The schedule is on track.', createdAt: '2026-11-28T12:00:03.000Z' },
      },
    ];
    render(<Chat transcript={entries} />);
    const summary = screen.getByTestId('turn-summary');
    expect(summary).toHaveTextContent('projects');
    expect(summary.querySelector('[data-icon="chev"]')).toBeInTheDocument();
    expect(summary).toHaveClass('group');
    expect(summary).toHaveTextContent('4s');
    expect(summary.compareDocumentPosition(screen.getByText('The schedule is on track.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the caret only on the newest answer while the run is live, hidden from assistive tech', () => {
    const { rerender, container } = render(<Chat transcript={[answer('partial')]} phase="running" />);
    const caret = container.querySelector('.stream-caret');
    expect(caret).not.toBeNull();
    expect(caret).toHaveAttribute('aria-hidden', 'true');
    rerender(<Chat transcript={[answer('partial answer')]} phase="idle" />);
    expect(container.querySelector('.stream-caret')).toBeNull();
  });
});

describe('Chat — #2047 trailing row', () => {
  it('AC-2047-UX-2 the thinking row and the error row are the last items, directly under the newest message', () => {
    const entries = makeEntries(2);
    render(
      <Chat
        transcript={entries}
        trailing={
          <>
            <div role="status">Working on your answer</div>
            <div role="alert">Something went wrong</div>
          </>
        }
      />,
    );
    const scroll = screen.getByTestId('chat-scroll');
    const items = [...scroll.children].filter((el) => el.getAttribute('aria-hidden') !== 'true');
    // [conversation log, status, alert]: the trailing rows come after every message and nothing follows them
    expect(items[0]).toContainElement(screen.getByText('Entry 1'));
    expect(items.slice(1)).toEqual([screen.getByRole('status'), screen.getByRole('alert')]);
  });
});
