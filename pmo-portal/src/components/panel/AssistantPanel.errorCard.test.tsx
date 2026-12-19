import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AssistantPanel } from './AssistantPanel';
import { AgentRuntimeContext } from '@/src/lib/agent/runtime/AgentRuntimeContext';
import type { AgentEvent, AgentRuntime, AgentRun } from '@/src/lib/agent/runtime/port';

describe('AssistantPanel inline error card', () => {
  it('AC-ACG-049 shows the plain failure reason in a compact neutral card and retries the turn', async () => {
    const user = userEvent.setup();
    let subscriptions = 0;
    const createRun = vi.fn()
      .mockResolvedValueOnce({ id: 'run-1', title: 'Question', status: 'running' } as AgentRun)
      .mockResolvedValueOnce({ id: 'run-2', title: 'Question', status: 'running' } as AgentRun);
    const runtime: AgentRuntime = {
      createRun,
      followUp: vi.fn().mockResolvedValue(undefined),
      control: vi.fn().mockResolvedValue(undefined),
      subscribe: vi.fn(() => {
        const events: AgentEvent[] = subscriptions++ === 0
          ? [
              { id: 'step', runId: 'run-1', type: 'status', payload: { kind: 'step', label: 'Reading work orders' }, createdAt: new Date().toISOString() },
              { id: 'failure', runId: 'run-1', type: 'status', payload: { status: 'errored', error: 'UPSTREAM_ERROR', message: 'The request timed out.' }, createdAt: new Date().toISOString() },
            ]
          : [{ id: 'done', runId: 'run-2', type: 'status', payload: { status: 'completed' }, createdAt: new Date().toISOString() }];
        return { [Symbol.asyncIterator]: async function* () { yield* events; } };
      }),
    };

    render(
      <MemoryRouter>
        <AgentRuntimeContext.Provider value={{ runtime, open: true, openPanel: () => {}, closePanel: () => {}, togglePanel: () => {} }}>
          <AssistantPanel />
        </AgentRuntimeContext.Provider>
      </MemoryRouter>,
    );

    await user.type(screen.getByRole('textbox', { name: /ask a question/i }), 'Check status');
    await user.keyboard('{Enter}');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The request timed out.');
    expect(alert).toHaveClass('rounded-xl', 'border-border', 'bg-card');
    expect(alert).toHaveClass('shrink-0');
    expect(alert).not.toHaveClass('bg-destructive/10');
    await user.click(screen.getByText('Show steps'));
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Reading work orders')).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(createRun).toHaveBeenCalledTimes(2));
  });

  it('retries the most recent failed follow-up message', async () => {
    const user = userEvent.setup();
    let subscriptions = 0;
    const createRun = vi.fn()
      .mockResolvedValueOnce({ id: 'run-1', title: 'Question', status: 'running' } as AgentRun)
      .mockResolvedValueOnce({ id: 'run-2', title: 'Follow-up', status: 'running' } as AgentRun);
    const runtime: AgentRuntime = {
      createRun,
      followUp: vi.fn().mockResolvedValue(undefined),
      control: vi.fn().mockResolvedValue(undefined),
      subscribe: vi.fn(() => {
        const events: AgentEvent[] = subscriptions++ === 0
          ? [
              { id: 'initial-answer', runId: 'run-1', type: 'assistant', text: 'Initial answer.', createdAt: new Date().toISOString() },
              { id: 'initial-done', runId: 'run-1', type: 'status', payload: { status: 'completed' }, createdAt: new Date().toISOString() },
            ]
          : subscriptions === 2
            ? [{ id: 'follow-up-failure', runId: 'run-1', type: 'status', payload: { status: 'errored', error: 'UPSTREAM_ERROR', message: 'The follow-up timed out.' }, createdAt: new Date().toISOString() }]
            : [{ id: 'retry-done', runId: 'run-2', type: 'status', payload: { status: 'completed' }, createdAt: new Date().toISOString() }];
        return { [Symbol.asyncIterator]: async function* () { yield* events; } };
      }),
    };

    render(
      <MemoryRouter>
        <AgentRuntimeContext.Provider value={{ runtime, open: true, openPanel: () => {}, closePanel: () => {}, togglePanel: () => {} }}>
          <AssistantPanel />
        </AgentRuntimeContext.Provider>
      </MemoryRouter>,
    );

    const composer = screen.getByRole('textbox', { name: /ask a question/i });
    await user.type(composer, 'First question');
    await user.keyboard('{Enter}');
    await screen.findByText('Initial answer.');

    await user.type(composer, 'Follow-up failed');
    await user.keyboard('{Enter}');
    await screen.findByText('The follow-up timed out.');
    const alert = screen.getByRole('alert');
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(createRun).toHaveBeenCalledTimes(2);
      expect(createRun).toHaveBeenLastCalledWith({ goal: 'Follow-up failed' });
    });
  });
});
