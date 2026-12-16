/**
 * MyViewsPage — "Compose with AI" entry (FR-AS-014, Task 23).
 * AC-AS tests for the My Views list page AI composer entry point.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';

// ── Hoisted mocks ────────────────────────────────────────────────────────────
const {
  mockIsFeatureEnabled,
  mockUseUserViews,
  mockUsePermission,
  mockArchive,
  mockToast,
  aiComposerModalCallbacks,
} = vi.hoisted(() => {
  const aiComposerModalCallbacks = { onComposed: null as null | ((spec: unknown) => void) };
  return {
    mockIsFeatureEnabled: vi.fn((key: string) => key === 'userViews' || key === 'aiComposer'),
    mockUseUserViews: vi.fn(() => ({
      data: [] as Array<Record<string, unknown>> | undefined,
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })),
    mockUsePermission: vi.fn(() => () => true),
    mockArchive: vi.fn(),
    mockToast: vi.fn(),
    aiComposerModalCallbacks,
  };
});

vi.mock('@/src/lib/features', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/lib/features')>(),
  isFeatureEnabled: (key: string) => mockIsFeatureEnabled(key),
  FEATURES: {},
}));

vi.mock('@/src/hooks/useUserViews', () => ({
  useUserViews: () => mockUseUserViews(),
  useUserViewMutations: () => ({
    archive: { mutateAsync: mockArchive, isPending: false },
  }),
}));

vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => mockUsePermission(),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'u1', org_id: 'org1' },
    session: { access_token: 'jwt' },
  }),
}));

vi.mock('@/src/components/blocks/Toast', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/blocks/Toast')>();
  return { ...actual, useToast: () => ({ toast: mockToast }) };
});

vi.mock('@/src/hooks/useAIComposer', () => ({
  useAIComposer: () => ({ compose: vi.fn(), status: 'idle', error: null }),
}));

// Stub AIComposerModal — captures onComposed for tests
vi.mock('@/src/components/builder/AIComposerModal', () => ({
  default: ({
    open,
    onClose,
    onComposed,
  }: {
    open: boolean;
    onClose: () => void;
    onComposed: (spec: unknown) => void;
  }) => {
    aiComposerModalCallbacks.onComposed = open ? onComposed : null;
    if (!open) return null;
    return (
      <div data-testid="ai-composer-modal">
        <button onClick={onClose}>ModalCancel</button>
      </div>
    );
  },
}));

type CapturedListProps = import('@/src/components/templates/ListPage').ListPageProps;
const listProps = vi.hoisted(() => ({ calls: [] as CapturedListProps[] }));
vi.mock('@/src/components/templates/ListPage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/templates/ListPage')>();
  return {
    ...actual,
    ListPage: (props: CapturedListProps) => {
      listProps.calls.push(props);
      return React.createElement(actual.ListPage, props);
    },
  };
});

import MyViewsPage from './MyViewsPage';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';

const SAMPLE_SPEC = {
  version: 1 as const,
  panels: [
    {
      id: 'p1',
      primitive: 'DataTable',
      querySpec: { entity: 'projects' as const, select: ['id', 'name'] },
    },
  ],
};

function renderMyViews() {
  return render(
    <FinanceI18nTestProvider>
      <MemoryRouter initialEntries={['/views']}>
        <Routes>
          <Route path="/views" element={<MyViewsPage />} />
          <Route path="/views/new" element={<div data-testid="builder-page" />} />
        </Routes>
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  await financeTestI18n.changeLanguage('en');
  mockIsFeatureEnabled.mockImplementation(
    (key: string) => key === 'userViews' || key === 'aiComposer',
  );
});

describe('MyViewsPage — "Compose with AI" entry (FR-AS-014)', () => {
  it('AC-L10N-B01 renders the page title and action in Bahasa from the shipped catalogue', async () => {
    await financeTestI18n.changeLanguage('id');
    renderMyViews();
    expect(await screen.findByRole('heading', { name: 'Tampilan Saya' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buat tampilan dengan AI' })).toBeInTheDocument();
  });

  it('renders a "Compose view with AI" button (exact accessible name per FR-AS-014) when userViews+aiComposer are enabled', () => {
    renderMyViews();
    // FR-AS-014: the button's accessible name must be "Compose view with AI" (not "Compose with AI")
    expect(screen.getByRole('button', { name: /compose view with ai/i })).toBeInTheDocument();
  });

  it('hides the "Compose view with AI" button when userViews is false', () => {
    mockIsFeatureEnabled.mockImplementation(
      (key: string) => key === 'aiComposer', // userViews off
    );
    renderMyViews();
    expect(screen.queryByRole('button', { name: /compose view with ai/i })).not.toBeInTheDocument();
  });

  it('hides the "Compose view with AI" button when aiComposer is false', () => {
    mockIsFeatureEnabled.mockImplementation(
      (key: string) => key === 'userViews', // aiComposer off
    );
    renderMyViews();
    expect(screen.queryByRole('button', { name: /compose view with ai/i })).not.toBeInTheDocument();
  });

  it('opens the AIComposerModal when the button is clicked', async () => {
    renderMyViews();
    await userEvent.click(screen.getByRole('button', { name: /compose view with ai/i }));
    expect(screen.getByTestId('ai-composer-modal')).toBeInTheDocument();
  });

  it('navigates to /views/new carrying the composed spec when onComposed fires', async () => {
    renderMyViews();
    await userEvent.click(screen.getByRole('button', { name: /compose view with ai/i }));

    // Trigger the onComposed callback
    aiComposerModalCallbacks.onComposed?.(SAMPLE_SPEC);

    await waitFor(() => {
      expect(screen.getByTestId('builder-page')).toBeInTheDocument();
    });
  });
});

// C13 (GLM my-views #3): a shared row must say whose view it is, so a teammate knows whom to ask.
describe('MyViewsPage — C13 row provenance', () => {
  it('marks the viewer’s own views and says a shared row belongs to a teammate', () => {
    mockUseUserViews.mockReturnValue({
      data: [
        { id: 'v1', user_id: 'u1', name: 'My pipeline', description: null, scope: 'private', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', archived_at: null },
        { id: 'v2', user_id: 'u9', name: 'Team pipeline', description: null, scope: 'shared_org', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', archived_at: null },
      ],
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    });
    renderMyViews();

    expect(screen.getByRole('columnheader', { name: 'Owner' })).toBeInTheDocument();
    const mine = screen.getByText('My pipeline').closest('tr')!;
    const shared = screen.getByText('Team pipeline').closest('tr')!;
    expect(within(mine).getByText('You')).toBeInTheDocument();
    expect(within(shared).getByText(/A teammate/)).toBeInTheDocument();
    expect(within(shared).getByText(/shared with the organisation/i)).toBeInTheDocument();
  });
});

describe('MyViewsPage — #3546 list counts wait for the views answer', () => {
  const lastListProps = () => listProps.calls[listProps.calls.length - 1];
  const answer = (value: Partial<ReturnType<typeof mockUseUserViews>>) =>
    mockUseUserViews.mockReturnValue({ data: undefined, isPending: false, isError: false, refetch: vi.fn(), ...value });

  beforeEach(() => {
    listProps.calls = [];
  });

  it('withholds the count, showing range and search result count while the read is pending', () => {
    answer({ isPending: true });
    renderMyViews();
    expect(lastListProps()).toMatchObject({ count: undefined, showing: undefined, searchConfig: { resultCount: undefined } });
  });

  it('withholds the same figures when the read fails', () => {
    answer({ isError: true });
    renderMyViews();
    expect(lastListProps()).toMatchObject({ count: undefined, showing: undefined, searchConfig: { resultCount: undefined } });
  });

  it('reports a successful empty answer as a numeric zero', () => {
    answer({ data: [] });
    renderMyViews();
    expect(lastListProps()).toMatchObject({ count: 0, searchConfig: { resultCount: 0 } });
  });

  it('reports the loaded total once the read succeeds', () => {
    answer({ data: [{ id: 'v1', user_id: 'u1', name: 'My pipeline', description: null, scope: 'private', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', archived_at: null }] });
    renderMyViews();
    expect(lastListProps()).toMatchObject({ count: 1, showing: { shown: 1, total: 1 }, searchConfig: { resultCount: 1 } });
  });
});
