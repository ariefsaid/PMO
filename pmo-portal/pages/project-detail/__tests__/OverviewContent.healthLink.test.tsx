import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

vi.mock('@/src/hooks/useProjectPosition', () => ({ useProjectAttention: () => ({ items: [], isPending: false, pendingSources: [], failedSources: [], myVisibleTaskKeys: new Set() }) }));
vi.mock('@/src/hooks/useProjectMoneyScope', () => ({ useMayViewProjectMoney: () => true }));
vi.mock('@/src/hooks/useProjectFinances', () => ({ useProjectFinances: () => ({ isLoading: false, isError: false }) }));
vi.mock('../lazyProjectChunks', () => ({ DocumentsTab: () => null, ProjectSCurve: () => null }));
vi.mock('../ProjectBlocks', () => ({ CostBlock: () => null, DeliveryBlock: () => null, MoneyBlock: () => null }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => null }));
vi.mock('../ProjectPerformance', () => ({ ProjectPerformance: () => null }));
vi.mock('../ProjectFinancesSection', () => ({ ProjectFinancesSection: () => null }));
vi.mock('../ProjectActivity', () => ({ MyOpenTasks: () => null }));
import OverviewContent from '../OverviewContent';

const show = (path: string) => render(<MemoryRouter initialEntries={[path]}><OverviewContent project={{ id: 'p1' } as ProjectWithRefs} isPipeline={false} lens="money" onOpen={vi.fn()} /></MemoryRouter>);

it('#2133: the link from the header health pill moves focus to Needs attention', () => {
  show('/projects/p1#pd-attention');
  expect(screen.getByRole('heading', { name: 'Needs attention' })).toHaveFocus();
});

it('#2133: opening the Overview without that link leaves focus alone', () => {
  show('/projects/p1');
  expect(screen.getByRole('heading', { name: 'Needs attention' })).not.toHaveFocus();
});
