/**
 * #3078 — a run requested through the context (the notification bell) is resumed by the panel's own hook,
 * so the transcript shows in the panel the user sees.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { AgentRuntimeContext } from '@/src/lib/agent/runtime/AgentRuntimeContext';
import type { AgentRuntime } from '@/src/lib/agent/runtime/port';
import { AssistantPanel } from './AssistantPanel';

const listEvents = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/db/agentEvents', () => ({ listRunEvents: listEvents, rateAgentEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/src/lib/db/agentThreads', () => ({ listAgentThreads: vi.fn().mockResolvedValue([]) }));
vi.mock('@/src/lib/db/agentRuns', () => ({
  getRunHeartbeat: vi.fn().mockResolvedValue({ last_progress_at: new Date().toISOString(), status: 'completed' }),
}));

const adoptRun = vi.fn();
const runtime = { createRun: vi.fn(), followUp: vi.fn(), control: vi.fn(), subscribe: vi.fn(), adoptRun } as unknown as AgentRuntime;

describe('AssistantPanel pending run', () => {
  it('loads the requested run in its own hook and clears the request', async () => {
    listEvents.mockResolvedValue([]);
    const clearPendingRun = vi.fn();
    render(
      <AgentRuntimeContext.Provider
        value={{ runtime, open: true, openPanel: () => {}, closePanel: () => {}, togglePanel: () => {}, pendingRunId: 'run-9', clearPendingRun }}
      >
        <MemoryRouter><AssistantPanel /></MemoryRouter>
      </AgentRuntimeContext.Provider>,
    );
    await waitFor(() => expect(listEvents).toHaveBeenCalledWith('run-9'));
    await waitFor(() => expect(adoptRun).toHaveBeenCalledWith('run-9', expect.anything(), undefined));
    expect(clearPendingRun).toHaveBeenCalled();
  });
});
