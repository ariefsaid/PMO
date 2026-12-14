import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

const modules = vi.hoisted(() => ({ materials: 0 }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('./work-orders/WorkOrdersBoard', () => ({ WorkOrdersBoard: ({ sectionNavigation }: { sectionNavigation: React.ReactNode }) => <div>{sectionNavigation}Work orders ready</div> }));
vi.mock('./workOrders/OwnerMaterialRollup', () => {
  modules.materials++;
  return { OwnerMaterialRollup: ({ sectionNavigation }: { sectionNavigation: React.ReactNode }) => <div>{sectionNavigation}Materials ready</div> };
});

import WorkOrders from './WorkOrders';

it('loads the materials view when it is selected', async () => {
  render(<MemoryRouter><WorkOrders /></MemoryRouter>);
  expect(screen.getByText('Work orders ready')).toBeInTheDocument();
  expect(modules.materials).toBe(0);
  await userEvent.click(screen.getByTestId('wo-view-materials'));
  expect(await screen.findByText('Materials ready')).toBeInTheDocument();
  expect(modules.materials).toBe(1);
});
