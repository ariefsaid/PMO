import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import { useBudgetVersionActions } from '../BudgetVersionActions';

const createVersion = vi.fn();
const idle = { mutateAsync: vi.fn(), isPending: false };

const Harness: React.FC = () => {
  const actions = useBudgetVersionActions({
    projectId: 'p-1', versions: [], draftVersion: undefined, canActivate: false, canReturn: false, canConfirmActivation: false,
    hasOpenLineBuffers: false, soleOperator: false, activateBlockedReason: null, readinessMessages: [],
    archiveTargetsQuery: {}, activationPrecheckQuery: {},
    mutations: { createVersion: { mutateAsync: createVersion, isPending: false }, activate: idle, returnVersion: idle, resubmitVersion: idle, cloneVersion: idle, archive: idle, deleteDraft: idle, deleteLineItem: idle },
    setSelectedVersionId: vi.fn(), setDraftEditorOpen: vi.fn(), setBudgetView: vi.fn(),
  } as unknown as Parameters<typeof useBudgetVersionActions>[0]);
  return <>
    <button id="budget-versions-trigger" type="button" onClick={() => actions.setShowNewVersionForm(true)}>open</button>
    {actions.showNewVersionForm && actions.newVersionForm}
    {actions.budgetConfirm}
  </>;
};

async function openForm(Wrapper: React.FC<{ children: React.ReactNode }> = React.Fragment) {
  createVersion.mockReset();
  const user = userEvent.setup();
  render(<Wrapper><QueryClientProvider client={new QueryClient()}><ToastProvider><Harness /></ToastProvider></QueryClientProvider></Wrapper>);
  await user.click(screen.getByRole('button', { name: 'open' }));
  return user;
}

describe('#2081 the new budget version name works from the keyboard', () => {
  it('Enter asks for the same confirmation as Create and writes nothing yet', async () => {
    const user = await openForm();
    await user.type(screen.getByLabelText('Version name'), 'Budget v1{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Create budget version?' })).toHaveTextContent('Budget v1');
    expect(createVersion).not.toHaveBeenCalled();
  });

  it('Esc closes the form and returns the focus', async () => {
    const user = await openForm();
    await user.type(screen.getByLabelText('Version name'), 'Bud{Escape}');
    expect(screen.queryByLabelText('Version name')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'open' })).toHaveFocus());
  });

  it('an empty name does nothing on Enter, and Create says why it is off until a name is typed', async () => {
    const user = await openForm();
    const field = screen.getByLabelText('Version name');
    await user.type(field, '{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Enter a version name first')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create' })).toHaveAccessibleDescription('Enter a version name first');
    await user.type(field, 'B');
    expect(screen.queryByText('Enter a version name first')).not.toBeInTheDocument();
  });

  it('gives the reason in Bahasa', async () => {
    await openForm(({ children }) => <BahasaProvider>{children}</BahasaProvider>);
    expect(screen.getByText('Isi nama versi dulu')).toBeVisible();
  });
});
