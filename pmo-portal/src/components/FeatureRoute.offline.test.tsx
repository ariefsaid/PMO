import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { offlineFrame } from '@/src/auth/offlineFrame';

const read = vi.hoisted(() => ({ value: { data: undefined, isLoading: false, isError: false, refetch: vi.fn() } as Record<string, unknown> }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => read.value }));
import { FeatureRoute } from './FeatureRoute';

afterEach(() => act(() => offlineFrame.end()));

// #3201: with no connection the module answer never comes, and the held page was blank.
it('a held page says that it waits for a connection, and never shows the page before the answer', () => {
  const { container } = render(<FeatureRoute feature="procurement" element={<div>Purchases</div>} />);
  expect(container).toBeEmptyDOMElement();
  act(() => offlineFrame.start());
  expect(screen.getByText('Waiting for a connection…')).toBeInTheDocument();
  expect(screen.queryByText('Purchases')).toBeNull();
});
