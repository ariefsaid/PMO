/** #3708: who may confirm a waiting contract value, what each person reads, and what a refused confirmation leaves on screen. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { AppError } from '@/src/lib/appError';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const box = vi.hoisted(() => ({ role: 'Finance', me: 'u-fin', inScope: true, confirm: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: box.me, full_name: 'Rina Kusuma', org_id: 'o1' }, role: box.role }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: box.role, effectiveRole: box.role }), useRealRole: () => box.role }));
vi.mock('@/src/hooks/useProjectMoneyScope', () => ({ useProjectMoneyInScope: () => box.inScope, useMayViewProjectMoney: () => box.inScope }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectMutations: () => ({ confirmContractValue: { mutateAsync: box.confirm, isPending: false } }) }));

import { AwaitingFacts, AwaitingHolderLine, AwaitingNotice, ConfirmContractValueAction, useAwaitingViewer } from '../ContractValueAwaiting';

const project = {
  id: 'p1', name: 'Gudang Logistik Cikarang', code: null, pmo_project_number: 'KBS-2026-014', status: 'Ongoing Project', currency: 'IDR',
  contract_value: 4_850_000_000, contract_value_awaiting: true, contract_value_set_by: 'u-pm', contract_value_set_at: '2026-12-23T03:42:00Z',
  value_author: { full_name: 'Budi Santoso' }, customer_contract_ref: 'KBS/CPO-2026-0412', contract_date: '2026-11-18',
  created_at: '2026-12-23T03:42:00Z', tax_treatment: 'exclusive',
} as unknown as ProjectWithRefs;

const Header: React.FC<{ project?: ProjectWithRefs }> = ({ project: p = project }) => {
  const viewer = useAwaitingViewer(p);
  return <>
    <output>{viewer ?? 'none'}</output>
    {viewer && <><AwaitingHolderLine viewer={viewer} onHistory={() => {}} /><AwaitingFacts project={p} /><AwaitingNotice project={p} viewer={viewer} /></>}
    {viewer === 'confirmer' && <ConfirmContractValueAction project={p} />}
  </>;
};
const show = (role: string, me: string, p?: ProjectWithRefs) => { box.role = role; box.me = me; return render(<ToastProvider><Header project={p} /></ToastProvider>); };

describe('a contract value that waits for a second person', () => {
  beforeEach(() => { box.inScope = true; box.confirm.mockReset(); });

  it('tells the Project Manager who entered it that others confirm it, and offers no action', () => {
    show('Project Manager', 'u-pm');
    expect(screen.getByTestId('record-holder-line')).toHaveTextContent('Held by Admin, Executive or Finance. Next: confirming the contract value.');
    expect(screen.getByTestId('contract-value-awaiting')).toHaveTextContent(/You entered it on .*Invoices and work orders that rely on this value wait/);
    expect(screen.getByTestId('project-awaiting-facts')).toHaveTextContent(/Awaiting confirmation.*KBS\/CPO-2026-0412.*18 Nov 2026.*Already won, recorded/);
    expect(screen.queryByRole('button', { name: /confirm contract value/i })).toBeNull();
  });

  it('never offers the confirmation to the author, whatever their role', () => {
    show('Finance', 'u-pm');
    expect(screen.getByText('author')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm contract value/i })).toBeNull();
  });

  it.each(['Admin', 'Executive', 'Finance'])('%s confirms the figure they read', async (role) => {
    box.confirm.mockResolvedValue(undefined);
    show(role, 'u-fin');
    expect(screen.getByTestId('contract-value-awaiting')).toHaveTextContent(/Budi Santoso proposed the contract value/);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm contract value' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirm the contract value?' });
    expect(dialog).toHaveTextContent(/KBS-2026-014 · Gudang Logistik Cikarang/);
    expect(dialog).toHaveTextContent(/4[.,]850[.,]000[.,]000/);
    expect(box.confirm).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm value' }));
    await waitFor(() => expect(box.confirm).toHaveBeenCalledWith({ id: 'p1', value: 4_850_000_000 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the dialog open with the reason when the database refuses', async () => {
    box.confirm.mockRejectedValue(new AppError('AWP_VALUE_CHANGED: the contract value changed since it was read', 'PW006'));
    show('Finance', 'u-fin');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm contract value' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm value' }));
    expect(await within(dialog).findByRole('alert')).not.toHaveTextContent(/AWP_|PW006/);
  });

  it('shows another viewer the state without an action, and nothing to a person who may not see money', () => {
    const view = show('Project Manager', 'u-other');
    expect(screen.getByText('other')).toBeInTheDocument();
    expect(screen.getByTestId('contract-value-awaiting')).toHaveTextContent(/Budi Santoso entered it on/);
    view.unmount();
    box.inScope = false;
    show('Engineer', 'u-eng');
    expect(screen.getByText('none')).toBeInTheDocument();
  });

  it('says nothing about a value that is in force', () => {
    show('Finance', 'u-fin', { ...project, contract_value_awaiting: false } as ProjectWithRefs);
    expect(screen.getByText('none')).toBeInTheDocument();
  });
});
