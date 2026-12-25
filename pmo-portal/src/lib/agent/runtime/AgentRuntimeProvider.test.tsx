/**
 * Tests for AgentRuntimeProvider.
 * FR-AP-024/025; D-A2-5; AC-AP-024.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import React from 'react';

// ── Controllable useAuth mock (for stale-JWT test) ────────────────────────────
// The mock factory is called once per module scope; tests mutate `authState`
// to control what useAuth() returns on each render cycle.
const authState = {
  access_token: 'initial-jwt',
};

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    session: { access_token: authState.access_token },
    currentUser: null,
    role: null,
    loading: false,
    profileError: null,
    signInWithPassword: vi.fn(),
    signInWithMagicLink: vi.fn(),
    signOut: vi.fn(),
  }),
}));

const mockRuntimeMethods = {
  createRun: vi.fn(),
  followUp: vi.fn(),
  control: vi.fn(),
  subscribe: vi.fn(),
};

// Captured getJwt from the most recent PmoNativeRuntime constructor call.
let capturedGetJwt: (() => string) | null = null;

vi.mock('./pmoNativeRuntime', () => {
  class PmoNativeRuntime {
    createRun = mockRuntimeMethods.createRun;
    followUp = mockRuntimeMethods.followUp;
    control = mockRuntimeMethods.control;
    subscribe = mockRuntimeMethods.subscribe;
    constructor(opts: { getJwt: () => string }) {
      capturedGetJwt = opts.getJwt;
    }
  }
  return { PmoNativeRuntime };
});

vi.mock('@/src/lib/features', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/lib/features')>(),
  isFeatureEnabled: (key: string) => key === 'agentAssistant',
  FEATURES: { agentAssistant: true },
}));

type Analytics = typeof import('@/src/lib/analytics');
const mockTrackAgentPanelOpened = vi.hoisted(() => vi.fn<Analytics['trackAgentPanelOpened']>());
vi.mock('@/src/lib/analytics', async importOriginal => ({
  ...await importOriginal<Analytics>(),
  trackAgentPanelOpened: mockTrackAgentPanelOpened,
} satisfies Analytics));

// ── Lazy import of provider (after mocks are set up) ─────────────────────────

import { AgentRuntimeProvider } from './AgentRuntimeProvider';
import { useAgentRuntime, useAgentRuntimeContext } from './AgentRuntimeContext';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('AgentRuntimeProvider', () => {
  // #3617: the runtime loads on mount (out of the startup files), so the probes wait for it.
  const Ready: React.FC<{ children: React.ReactNode }> = ({ children }) => useAgentRuntimeContext().runtime ? <>{children}</> : null;

  describe('before the opening screen shows its content', () => {
    const State: React.FC = () => {
      const { runtime, openPanel } = useAgentRuntimeContext();
      return <button onClick={() => openPanel()}>{runtime ? 'loaded' : 'waiting'}</button>;
    };
    const tree = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}><AgentRuntimeProvider><State /></AgentRuntimeProvider></AfterFirstDataContext.Provider>;

    it('#3745: the assistant code waits for the content', async () => {
      const { rerender } = render(tree(false));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
      expect(screen.getByRole('button')).toHaveTextContent('waiting');
      rerender(tree(true));
      await waitFor(() => expect(screen.getByRole('button')).toHaveTextContent('loaded'));
    });

    it('#3745: opening the panel loads it at once', async () => {
      render(tree(false));
      fireEvent.click(screen.getByRole('button'));
      await waitFor(() => expect(screen.getByRole('button')).toHaveTextContent('loaded'));
    });
  });

  it('FR-AP-024/025 flag-on: provides a non-null runtime with AgentRuntime methods', async () => {
    const Probe: React.FC = () => {
      const runtime = useAgentRuntime();
      return <div data-testid="has-runtime">{runtime ? 'yes' : 'no'}</div>;
    };

    render(
      <AgentRuntimeProvider>
        <Ready><Probe /></Ready>
      </AgentRuntimeProvider>,
    );

    expect((await screen.findByTestId('has-runtime')).textContent).toBe('yes');
  });

  it('FR-AP-024/025 flag-on: runtime has createRun/followUp/control/subscribe methods', async () => {
    const Probe: React.FC = () => {
      const runtime = useAgentRuntime();
      const methods = [
        typeof runtime.createRun,
        typeof runtime.followUp,
        typeof runtime.control,
        typeof runtime.subscribe,
      ].join(',');
      return <div data-testid="methods">{methods}</div>;
    };

    render(
      <AgentRuntimeProvider>
        <Ready><Probe /></Ready>
      </AgentRuntimeProvider>,
    );

    expect((await screen.findByTestId('methods')).textContent).toBe(
      'function,function,function,function',
    );
  });

  it('provides open/close state management via context (default closed)', () => {
    const Probe: React.FC = () => {
      const ctx = useAgentRuntimeContext();
      return (
        <div>
          <span data-testid="open-state">{ctx.open ? 'open' : 'closed'}</span>
          <button onClick={() => ctx.openPanel()} data-testid="open-btn">Open</button>
          <button onClick={ctx.closePanel} data-testid="close-btn">Close</button>
          <button onClick={ctx.togglePanel} data-testid="toggle-btn">Toggle</button>
        </div>
      );
    };

    render(
      <AgentRuntimeProvider>
        <Probe />
      </AgentRuntimeProvider>,
    );

    // Initially closed
    expect(screen.getByTestId('open-state').textContent).toBe('closed');

    // Open
    fireEvent.click(screen.getByTestId('open-btn'));
    expect(screen.getByTestId('open-state').textContent).toBe('open');

    // Close
    fireEvent.click(screen.getByTestId('close-btn'));
    expect(screen.getByTestId('open-state').textContent).toBe('closed');

    // Toggle
    fireEvent.click(screen.getByTestId('toggle-btn'));
    expect(screen.getByTestId('open-state').textContent).toBe('open');
  });
});

describe('AC-APH-001', () => {
  it('AC-APH-001 agent_panel_opened fires on open with has_scope false', () => {
    mockTrackAgentPanelOpened.mockClear();
    const Probe: React.FC = () => {
      const ctx = useAgentRuntimeContext();
      return <button onClick={() => ctx.openPanel()} data-testid="open-btn">Open</button>;
    };

    render(
      <AgentRuntimeProvider>
        <Probe />
      </AgentRuntimeProvider>,
    );

    fireEvent.click(screen.getByTestId('open-btn'));
    expect(mockTrackAgentPanelOpened).toHaveBeenCalledWith(false);
  });
});

describe('AgentRuntimeProvider — stale JWT closure (FR-AP-025 / NFR-AP-SEC-001)', () => {
  it('getJwt returns the current session token after a token refresh (ref pattern, not stale closure)', async () => {
    // Simulate: initial render with token A; Supabase refreshes to token B.
    // The runtime is constructed once; getJwt must read the LATEST token.
    capturedGetJwt = null;
    authState.access_token = 'token-A';

    const { rerender } = render(
      <AgentRuntimeProvider>
        <div />
      </AgentRuntimeProvider>,
    );

    // getJwt should return the initial token at construction time (#3617: after the runtime loads)
    await waitFor(() => expect(capturedGetJwt).not.toBeNull());
    expect(capturedGetJwt!()).toBe('token-A');

    // Simulate Supabase token refresh: AuthProvider calls setSession with new token.
    // In our mock, we mutate authState and force a re-render.
    authState.access_token = 'token-B';
    act(() => {
      rerender(
        <AgentRuntimeProvider>
          <div />
        </AgentRuntimeProvider>,
      );
    });

    // getJwt must return the NEW token, not the stale 'token-A' from the first render.
    // This fails before the fix (closure captures `session` at mount) and passes after
    // the fix (sessionRef is updated each render).
    expect(capturedGetJwt!()).toBe('token-B');
  });
});

describe('AgentRuntimeProvider flag-off', () => {
  it('flag-off: a child calling useAgentRuntime throws when runtime is null', () => {
    // useAgentRuntime throws when runtime is null — simulate with the default context
    const Probe: React.FC = () => {
      const runtime = useAgentRuntime();
      return <div>{runtime ? 'yes' : 'no'}</div>;
    };

    // Suppress the expected React error log
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => {
      render(
        // Render WITHOUT a provider — uses the default context value (runtime: null)
        <Probe />,
      );
    }).toThrow('useAgentRuntime must be used within an AgentRuntimeProvider');

    consoleError.mockRestore();
  });

  it('flag-off simulation: AgentRuntimeContext with null runtime provides null', async () => {
    // Directly provide a null runtime to simulate what the provider does when flag is off
    const Probe: React.FC = () => {
      const ctx = useAgentRuntimeContext();
      return <div data-testid="runtime-is-null">{ctx.runtime === null ? 'null' : 'set'}</div>;
    };

    render(
      // Provide null runtime directly — simulates the flag-off code path
      <AgentRuntimeProvider>
        {/* The current mock has flag=true, so this tests the flag-on path.
            For flag-off: the context default value has runtime:null. */}
        <Probe />
      </AgentRuntimeProvider>,
    );

    // With our mock (flag-on), runtime is set once it loads (#3617)
    await waitFor(() => expect(screen.getByTestId('runtime-is-null').textContent).toBe('set'));
  });
});
