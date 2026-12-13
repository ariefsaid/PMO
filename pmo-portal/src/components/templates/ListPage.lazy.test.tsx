import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => ({ drawer: 0 }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => false }));
vi.mock('./Drawer', () => {
  loaded.drawer++;
  return { Drawer: ({ children }: { children: React.ReactNode }) => <div role="dialog">{children}</div> };
});
import { ListPage } from './ListPage';

it('loads the mobile legacy filter drawer only when the filter is opened', async () => {
  render(<MemoryRouter><ListPage title="Orders" filters={<span>Filter choices</span>}><p>Rows</p></ListPage></MemoryRouter>);
  expect(screen.getByText('Rows')).toBeInTheDocument();
  expect(loaded.drawer).toBe(0);
  await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('Filter choices');
  expect(loaded.drawer).toBe(1);
});

it('keeps the mobile filter count visible and mounts the builder only on first opening', async () => {
  let mounts = 0;
  function Builder() {
    React.useEffect(() => { mounts++; }, []);
    return <input aria-label="Draft filter" />;
  }
  render(<MemoryRouter><ListPage title="Orders" searchConfig={{ value: '', onChange: () => {}, ariaLabel: 'Search' }}
    filterBuilder={<Builder />} activeFilterCount={2} deferMobileFilterBuilder><p>Rows</p></ListPage></MemoryRouter>);
  expect(screen.getByTestId('mobile-toolbar-count')).toHaveTextContent('2');
  expect(mounts).toBe(0);
  await userEvent.click(screen.getByRole('button', { name: /Options/ }));
  const input = await screen.findByRole('textbox', { name: 'Draft filter' });
  await userEvent.type(input, 'draft');
  await userEvent.click(screen.getByRole('button', { name: /Options/ }));
  await userEvent.click(screen.getByRole('button', { name: /Options/ }));
  expect(screen.getByRole('textbox', { name: 'Draft filter' })).toHaveValue('draft');
  expect(mounts).toBe(1);
});
