import React from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

const builders = vi.hoisted(() => ({ settings: vi.fn(() => []) }));
vi.mock('@/src/lib/orgSettingsPalette', () => ({ buildSettingsPaletteItems: builders.settings }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useRecordSearch', () => ({ useRecordSearch: () => ({ records: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('../CommandPalette', () => ({ CommandPalette: () => null }));

import { Breadcrumb } from '../Breadcrumb';
import { CommandPaletteHost } from '../CommandPaletteHost';
import { UserRole } from '@/types';

it('observes the page content rather than the document', () => {
  const observe = vi.spyOn(MutationObserver.prototype, 'observe');
  const view = render(<><Breadcrumb parts={[{ label: 'Projects' }]} /><main /></>);
  expect(observe.mock.calls.map(([target]) => target)).toEqual([view.container.querySelector('main')]);
  observe.mockRestore();
});

it('does not build palette items until the palette opens', () => {
  const host = (open: boolean) => <MemoryRouter><CommandPaletteHost open={open} onClose={() => {}} returnFocusTo={null} realRole={UserRole.Admin} isOperator={false} needsOperatorRecovery={false} orgFeatures={{}} userViewsEntitled={false} userViewsList={[]} /></MemoryRouter>;
  const view = render(host(false));
  expect(builders.settings).not.toHaveBeenCalled();
  view.rerender(host(true));
  expect(builders.settings).toHaveBeenCalledTimes(1);
});
