import React from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentRuntimeProvider } from './AgentRuntimeProvider';
import { useAgentRuntimeContext } from './AgentRuntimeContext';

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    session: { access_token: 'test-jwt' },
    currentUser: null,
    role: null,
    loading: false,
    profileError: null,
    signInWithPassword: vi.fn(),
    signInWithMagicLink: vi.fn(),
    signOut: vi.fn(),
  }),
}));

vi.mock('./pmoNativeRuntime', () => ({
  PmoNativeRuntime: class {
    createRun = vi.fn();
    followUp = vi.fn();
    control = vi.fn();
    subscribe = vi.fn();
  },
}));

vi.mock('@/src/lib/features', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/lib/features')>(),
  isFeatureEnabled: (key: string) => key === 'agentAssistant',
  FEATURES: { agentAssistant: true },
}));

type Analytics = typeof import('@/src/lib/analytics');
vi.mock('@/src/lib/analytics', async importOriginal => ({
  ...await importOriginal<Analytics>(),
  trackAgentPanelOpened: vi.fn<Analytics['trackAgentPanelOpened']>(),
} satisfies Analytics));

describe('AgentRuntimeProvider openRun (#3078)', () => {
  it('openRun opens the panel and holds the run id until the panel clears it', () => {
    let ctx: ReturnType<typeof useAgentRuntimeContext> | null = null;
    const Probe = () => {
      ctx = useAgentRuntimeContext();
      return null;
    };
    render(
      <AgentRuntimeProvider>
        <Probe />
      </AgentRuntimeProvider>,
    );
    act(() => ctx!.openRun!('run-7'));
    expect(ctx!.open).toBe(true);
    expect(ctx!.pendingRunId).toBe('run-7');
    act(() => ctx!.clearPendingRun!());
    expect(ctx!.pendingRunId).toBeNull();
    expect(ctx!.open).toBe(true);
  });
});

describe('AgentRuntimeProvider prefill', () => {
  it('AC-AT2-008 openPanel(prefill) seeds composer; openPanel() unchanged', () => {
    let ctx: ReturnType<typeof useAgentRuntimeContext> | null = null;
    const Probe = () => {
      ctx = useAgentRuntimeContext();
      return <div data-testid="open-state">{ctx.open ? 'open' : 'closed'}</div>;
    };

    render(
      <AgentRuntimeProvider>
        <Probe />
      </AgentRuntimeProvider>,
    );

    act(() => ctx!.openPanel('over budget cases'));
    expect(ctx!.open).toBe(true);
    expect(ctx!.pendingPrefill).toBe('over budget cases');
    act(() => ctx!.clearPrefill!());
    expect(ctx!.pendingPrefill).toBeNull();

    act(() => ctx!.closePanel());
    act(() => ctx!.openPanel());
    expect(ctx!.open).toBe(true);
    expect(ctx!.pendingPrefill).toBeNull();
  });
});
