import React, { Profiler } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Chat } from './Chat';
import type { TranscriptEntry } from '@/src/hooks/useAssistantPanel';
import type { AgentEvent } from '@/src/lib/agent/runtime/port';
import { WIDGET_PAYLOAD_SCHEMA } from '@/src/lib/agent/widgets/schema';

vi.mock('@/src/lib/features', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/features')>();
  return {
    ...actual,
    isFeatureEnabled: (key: string) => key === 'agentAssistant' || actual.isFeatureEnabled(key as never),
  };
});

function entry(event: AgentEvent): TranscriptEntry {
  return { key: event.id, event };
}

function tableEntry(index: number): TranscriptEntry {
  return entry({
    id: `table-${index}`,
    runId: 'profile-run',
    type: 'artifact',
    payload: { kind: 'widget', widget: { kind: 'data_table', columns: [{ key: 'name', label: 'Name' }], rows: [{ name: `Record ${index}` }] } },
    createdAt: '2026-11-28T12:00:00.000Z',
  });
}

describe('AssistantPanel stream profile', () => {
  it('keeps five validated record tables stable while streamed answer text changes', () => {
    const widgetEntries = Array.from({ length: 5 }, (_, index) => tableEntry(index + 1));
    const firstAnswer = entry({ id: 'answer', runId: 'profile-run', type: 'assistant', text: 'The first part', createdAt: '2026-11-28T12:00:01.000Z' });
    const secondAnswer = entry({ id: 'answer', runId: 'profile-run', type: 'assistant', text: 'The first part, then more', createdAt: '2026-11-28T12:00:01.000Z' });
    const parse = vi.spyOn(WIDGET_PAYLOAD_SCHEMA, 'safeParse');
    const durations: number[] = [];
    const onRender: React.ProfilerOnRenderCallback = (_id, _phase, actualDuration) => durations.push(actualDuration);
    const renderChat = (transcript: TranscriptEntry[]) => (
      <Profiler id="assistant-panel" onRender={onRender}>
        <MemoryRouter><Chat transcript={transcript} phase="running" /></MemoryRouter>
      </Profiler>
    );

    const { rerender } = render(renderChat([...widgetEntries, firstAnswer]));
    expect(parse).toHaveBeenCalledTimes(5);
    rerender(renderChat([...widgetEntries, secondAnswer]));

    expect(parse).toHaveBeenCalledTimes(5);
    expect(durations).toHaveLength(2);
    expect(durations.every(Number.isFinite)).toBe(true);
    parse.mockRestore();
  });
});
