import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';

type Analytics = typeof import('@/src/lib/analytics');
const mockTrackAgentFeedbackRated = vi.hoisted(() => vi.fn<Analytics['trackAgentFeedbackRated']>());
vi.mock('@/src/lib/analytics', async importOriginal => ({
  ...await importOriginal<Analytics>(),
  trackAgentFeedbackRated: mockTrackAgentFeedbackRated,
} satisfies Analytics));

import { FeedbackControl } from './FeedbackControl';

beforeEach(() => { mockTrackAgentFeedbackRated.mockClear(); });

describe('FeedbackControl analytics', () => {
  it('copies the answer and retries from the compact answer actions', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const onRetry = vi.fn();
    try {
      render(<FeedbackControl eventId="evt-1" runId="run-1" text="Answer text" onRate={vi.fn()} onRetry={onRetry} />);
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(writeText).toHaveBeenCalledWith('Answer text');
      expect(onRetry).toHaveBeenCalledOnce();
    } finally {
      if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('AC-APH-011 agent_feedback_rated fires with rating only on thumbs-up', () => {
    render(<FeedbackControl eventId="evt-1" runId="run-1" onRate={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Good response' }));
    expect(mockTrackAgentFeedbackRated).toHaveBeenCalledWith('up', undefined, 'run-1');
  });

  it('AC-APH-012 agent_feedback_rated fires with rating and reason on thumbs-down', () => {
    render(<FeedbackControl eventId="evt-1" runId="run-1" onRate={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bad response' }));
    fireEvent.click(screen.getByRole('button', { name: 'Wrong tool' }));
    expect(mockTrackAgentFeedbackRated).toHaveBeenCalledWith('down', 'wrong_tool', 'run-1');
  });

  it('AC-PHO-005 passes the run id (never the event id) so the rating joins its trace', () => {
    render(<FeedbackControl eventId="evt-1" runId="run-1" onRate={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Good response' }));
    const args = mockTrackAgentFeedbackRated.mock.calls[0];
    expect(args).toEqual(['up', undefined, 'run-1']);
    expect(args).not.toContain('evt-1');
  });
});
