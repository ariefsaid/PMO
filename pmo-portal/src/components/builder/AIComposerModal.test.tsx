/**
 * AIComposerModal — accessibility and error-state tests.
 * AC-AS-013: open/accessibility (role=dialog, aria-modal, labelled textarea, focus trap).
 * AC-AS-017: 422 error state (rephrase message, onComposed not called).
 * AC-AS-018: 429 error state (rate-limit message, onComposed not called).
 * NFR-AS-A11Y-001..003: focus trap, live region, aria-describedby.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

// ── Hoisted mocks ────────────────────────────────────────────────────────────
const {
  mockCompose,
  mockStatus,
  mockError,
} = vi.hoisted(() => ({
  mockCompose: vi.fn(),
  mockStatus: { value: 'idle' as string },
  mockError: { value: null as string | null },
}));

vi.mock('@/src/hooks/useAIComposer', () => ({
  // Mirror the REAL hook's observable contract: compose() transitions status and
  // (on failure) sets the error through React state, so the consumer re-renders and
  // reads the fresh values. The module-variable mock below forces that re-render
  // explicitly — the component itself renders the hook's error directly.
  useAIComposer: () => {
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    return {
      compose: async (prompt: string) => {
        mockStatus.value = 'loading';
        try {
          return await mockCompose(prompt);
        } finally {
          mockStatus.value = mockError.value ? 'error' : 'idle';
          rerender();
        }
      },
      get status() {
        return mockStatus.value;
      },
      get error() {
        return mockError.value;
      },
    };
  },
}));

import AIComposerModal from './AIComposerModal';
import type { CompositionSpec } from '@/src/lib/viewspec/types';

const VALID_SPEC: CompositionSpec = {
  version: 1,
  panels: [
    {
      id: 'p1',
      primitive: 'KPITile',
      querySpec: { entity: 'projects', select: ['id', 'contract_value'], aggregate: { fn: 'sum', column: 'contract_value', alias: 'total' } },
    },
  ],
};

function renderModal(props: Partial<React.ComponentProps<typeof AIComposerModal>> = {}) {
  const onClose = vi.fn();
  const onComposed = vi.fn();
  const { unmount, rerender } = render(
    <AIComposerModal
      open={true}
      onClose={onClose}
      onComposed={onComposed}
      {...props}
    />,
  );
  return { onClose, onComposed, unmount, rerender };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockStatus.value = 'idle';
  mockError.value = null;
  mockCompose.mockResolvedValue(null);
});

describe('AIComposerModal — accessibility (AC-AS-013)', () => {
  it('AC-AS-013 renders role=dialog, aria-modal, a labelled textarea', () => {
    renderModal();

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // aria-labelledby must resolve to a heading
    const labelId = dialog.getAttribute('aria-labelledby');
    expect(labelId).toBeTruthy();
    const heading = document.getElementById(labelId!);
    expect(heading).toBeTruthy();
    expect(heading!.textContent).toMatch(/compose with ai/i);

    // Labelled textarea
    const textarea = screen.getByLabelText(/describe the view you want/i);
    expect(textarea.tagName).toBe('TEXTAREA');
  });

  it('#2130: opens with the house dialog entrance and adds no exit animation', () => {
    renderModal();
    expect(screen.getByRole('dialog')).toHaveClass(
      'confirm-anim', 'origin-center', 'motion-reduce:animate-none', 'data-ending-style:animate-none!',
    );
  });

  it('CMP-009: acquires background inert on the app shell while open and releases on close', () => {
    const shell = document.createElement('div');
    shell.setAttribute('data-app-shell', 'root');
    document.body.appendChild(shell);
    try {
      const { rerender } = renderModal({ open: false });
      expect(shell).not.toHaveAttribute('inert');

      rerender(<AIComposerModal open={true} onClose={vi.fn()} onComposed={vi.fn()} />);
      expect(shell).toHaveAttribute('inert');

      rerender(<AIComposerModal open={false} onClose={vi.fn()} onComposed={vi.fn()} />);
      expect(shell).not.toHaveAttribute('inert');
    } finally {
      shell.remove();
    }
  });

  it('AC-AS-013 focus moves into the dialog on open', async () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    // Base UI applies the popup's initial focus (the prompt textarea) on the NEXT FRAME.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it('AC-AS-013 Escape key calls onClose', async () => {
    const { onClose } = renderModal();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not render when open=false', () => {
    render(
      <AIComposerModal open={false} onClose={vi.fn()} onComposed={vi.fn()} />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Cancel button calls onClose', async () => {
    const { onClose } = renderModal();
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has an aria-live region for loading/error announcements (NFR-AS-A11Y-002/003)', () => {
    renderModal();
    const liveRegion = screen.getByRole('dialog').querySelector('[aria-live]');
    expect(liveRegion).toBeTruthy();
  });
});

describe('AIComposerModal — happy path', () => {
  it('calls compose and then onComposed when compose resolves a spec', async () => {
    mockCompose.mockResolvedValue(VALID_SPEC);
    const { onComposed, onClose } = renderModal();

    const textarea = screen.getByLabelText(/describe the view you want/i);
    await userEvent.type(textarea, 'show me project KPIs');
    await userEvent.click(screen.getByRole('button', { name: /generate/i }));

    await waitFor(() => {
      expect(mockCompose).toHaveBeenCalledWith('show me project KPIs');
      expect(onComposed).toHaveBeenCalledWith(VALID_SPEC);
      expect(onClose).toHaveBeenCalled();
    });
  });
});

describe('AIComposerModal — error states', () => {
  it('AC-AS-017 shows the rephrase error and does not call onComposed when compose returns null (422)', async () => {
    // Mock compose to return null with a 422-style error message
    mockCompose.mockImplementation(async () => {
      mockError.value = "Couldn't generate a valid view for that description. Try rephrasing or being more specific.";
      return null;
    });

    const { onComposed } = renderModal();

    const textarea = screen.getByLabelText(/describe the view you want/i);
    await userEvent.type(textarea, 'something vague');
    await userEvent.click(screen.getByRole('button', { name: /generate/i }));

    await waitFor(() => {
      expect(mockCompose).toHaveBeenCalled();
      expect(onComposed).not.toHaveBeenCalled();
    });
    // AC-AS-017: the error string must be visible in the live region
    await waitFor(() =>
      expect(screen.getByText(/try rephrasing or being more specific/i)).toBeInTheDocument(),
    );
  });

  it('AC-AS-018 shows a rate-limit error (429) and does not call onComposed', async () => {
    mockCompose.mockImplementation(async () => {
      mockError.value = "You've reached the AI compose limit. Try again later.";
      return null;
    });

    const { onComposed } = renderModal();

    const textarea = screen.getByLabelText(/describe the view you want/i);
    await userEvent.type(textarea, 'something');
    await userEvent.click(screen.getByRole('button', { name: /generate/i }));

    await waitFor(() => {
      expect(onComposed).not.toHaveBeenCalled();
    });
    // AC-AS-018: the rate-limit error must be visible in the live region
    await waitFor(() =>
      expect(screen.getByText(/limit/i)).toBeInTheDocument(),
    );
  });

  it('editing the prompt after a failed compose keeps the hook error visible until the next compose', async () => {
    // Characterization (OE08-002): the modal displays the HOOK's error directly —
    // no mirrored local copy. The hook clears its error only at the next compose()
    // start, so editing the prompt leaves the last failure on screen (the shipped
    // interaction semantics this component has always had).
    mockCompose.mockImplementation(async () => {
      mockError.value = "Couldn't generate a valid view for that description. Try rephrasing or being more specific.";
      return null;
    });
    const { onComposed } = renderModal();

    const textarea = screen.getByLabelText(/describe the view you want/i);
    await userEvent.type(textarea, 'something vague');
    await userEvent.click(screen.getByRole('button', { name: /generate/i }));
    await waitFor(() =>
      expect(screen.getByText(/try rephrasing or being more specific/i)).toBeInTheDocument(),
    );

    await userEvent.type(textarea, ' — revised');
    expect(screen.getByText(/try rephrasing or being more specific/i)).toBeInTheDocument();
    expect(onComposed).not.toHaveBeenCalled();
  });
});

describe('AIComposerModal — character counter', () => {
  it('shows a character counter (max 2000)', () => {
    renderModal();
    // The modal should display something about the char limit
    expect(screen.getByRole('dialog').textContent).toMatch(/2000/);
  });
});

describe('AIComposerModal unsaved prompt (#2080)', () => {
  it.each(['Escape', 'Cancel'])('closes an empty prompt on %s without a question', async (exit) => {
    const { onClose } = renderModal();
    if (exit === 'Escape') await userEvent.keyboard('{Escape}');
    else await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each(['Escape', 'Cancel'])('asks before %s drops a typed prompt; Keep editing keeps it, Discard closes', async (exit) => {
    const { onClose } = renderModal();
    const prompt = screen.getByLabelText(/describe the view you want/i);
    const leave = async () => {
      if (exit === 'Escape') await userEvent.type(prompt, '{Escape}');
      else await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    };
    await userEvent.type(prompt, 'late projects');
    await leave();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(prompt).toHaveValue('late projects');

    await leave();
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes without a question after the view is composed', async () => {
    mockCompose.mockResolvedValue(VALID_SPEC);
    const { onClose } = renderModal();
    await userEvent.type(screen.getByLabelText(/describe the view you want/i), 'late projects');
    await userEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});
