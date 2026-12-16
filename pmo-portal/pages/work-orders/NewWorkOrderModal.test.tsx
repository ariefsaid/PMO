import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
const h = vi.hoisted(() => ({ create: vi.fn().mockResolvedValue({}) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({useWorkOrderMutations: () => ({create: {mutateAsync: h.create}})}));
vi.mock('@/src/components/blocks/Toast', async (original) => ({...await original<object>(), useToast: () => ({toast: vi.fn()})}));
vi.mock('@/src/hooks/useOrgQuery', () => ({useOrgQuery: (key: string[]) => ({data: [{id: key[1], name: key[1] === 'area' ? 'North' : 'Delivery', archived_at: null}]})}));
import { pickOption } from '@/src/test/pickCombobox';
import { NewWorkOrderModal } from './NewWorkOrderModal';
describe('standalone SPK lists', () => {
  it('AC-SPKT-004 loads organisation lists and sends selections with inherited tax', async () => {
    render(<MemoryRouter><NewWorkOrderModal projects={[{value: 'p1', label: 'Works', currency: 'USD', tax: {treatment: 'exclusive', rate: 0, numerator: 1, denominator: 1}}]} projectId="p1" onClose={vi.fn()} /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText(/Title/), 'Order');
    await userEvent.type(screen.getByTestId('wo-order-value'), '500');
    await pickOption(screen.getByRole('combobox', { name: /^Area/ }), /North/);
    await pickOption(screen.getByRole('combobox', { name: /^Group/ }), /Delivery/);
    await userEvent.click(screen.getByRole('button', {name: 'Create draft'}));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith({projectId: 'p1', input: expect.objectContaining({areaId: 'area', groupId: 'group', taxRate: 0, taxAmount: 0})}));
  });
});
