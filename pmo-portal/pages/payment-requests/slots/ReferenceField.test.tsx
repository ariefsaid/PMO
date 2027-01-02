import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc } }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
import { ReferenceField } from './ReferenceField';

const show = (reference: string | null, canEdit = true) => {
  render(<QueryClientProvider client={new QueryClient()}><ReferenceField entity="bill" entityId="bill-1" reference={reference} canEdit={canEdit} /></QueryClientProvider>);
  return userEvent.setup();
};
beforeEach(() => rpc.mockReset().mockResolvedValue({ data: null, error: null }));

describe('accounting reference of one record', () => {
  it('shows a reader the value as text, without an action', () => {
    show('ACC-1', false);
    expect(screen.getByText('Accounting reference')).toBeInTheDocument();
    expect(screen.getByText('ACC-1')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('adds a reference to a record that has none', async () => {
    const user = show(null);
    expect(screen.getByText('None yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add a reference' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(screen.getByLabelText(/accounting reference/i), ' ACC-2 {Enter}');
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0][1]).toEqual({ p_entity_type: 'bill', p_entity_id: 'bill-1', p_reference: 'ACC-2' });
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  it('does not save a text above 60 characters, and Escape leaves the value', async () => {
    const user = show('ACC-1');
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const field = screen.getByLabelText(/accounting reference/i);
    expect(field).toHaveValue('ACC-1');
    await user.clear(field);
    await user.type(field, 'x'.repeat(60));
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    await user.type(field, 'x');
    expect(screen.getByText('The reference is too long. Use up to 60 characters.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.keyboard('{Enter}{Escape}');
    expect(rpc).not.toHaveBeenCalled();
    expect(screen.getByText('ACC-1')).toBeInTheDocument();
  });

  it('removes the stored reference when the text is cleared', async () => {
    const user = show('ACC-1');
    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(screen.getByLabelText(/accounting reference/i));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(rpc.mock.calls[0]?.[1]).toEqual({ p_entity_type: 'bill', p_entity_id: 'bill-1', p_reference: '' }));
  });

  it('keeps the typed text and says why when the save is refused', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'only Finance or an Admin sets a reference' } });
    const user = show('ACC-1');
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.type(screen.getByLabelText(/accounting reference/i), '9');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByLabelText(/accounting reference/i)).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByLabelText(/accounting reference/i)).toHaveValue('ACC-19');
  });
});
