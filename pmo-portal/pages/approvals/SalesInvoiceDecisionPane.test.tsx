import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
const { submit, evidence } = vi.hoisted(() => ({ submit: vi.fn().mockResolvedValue(undefined), evidence: { projectError: false, projectMissing: false, invoiceError: false, author: 'author', coauthors: [] as string[] | undefined, linesMissing: false, preview: 'ready' as 'ready' | 'loading' | 'error', refetch: vi.fn() } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me' } }) }));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({ useInvoicesAwaitingViewer: () => ({ rows: [{ id: 'inv1', customer_name: 'Customer', pmo_native: true, author_user_id: evidence.author, author_user_ids: evidence.coauthors, native_lines: evidence.linesMissing ? undefined : [] }], isPending: false, isError: evidence.invoiceError, refetch: evidence.refetch }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useInvoiceProjectOptions: () => ({ data: evidence.projectMissing ? undefined : [], isPending: false, isError: evidence.projectError, refetch: evidence.refetch }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => ({ data: evidence.preview === 'error' ? [] : [{ id: evidence.author, full_name: 'Author' }], isPending: evidence.preview === 'loading', isError: false, refetch: evidence.refetch }) }));
vi.mock('@/src/hooks/useRevenue', () => ({ useRevenueMutations: () => ({ submitInvoice: { mutateAsync: submit, isPending: false } }) }));
vi.mock('@/src/hooks/useCommandIntent', () => ({ useCommandIntentMap: () => ({ intentFor: () => 'intent', release: vi.fn() }) }));
vi.mock('@/src/components/blocks/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('./SalesInvoiceApprovalRow', () => ({ SalesInvoiceApprovalRow: () => null, SalesInvoiceApprovalPreview: ({ onEvidenceStateChange }: { onEvidenceStateChange?: (value: 'ready' | 'loading' | 'error') => void }) => { React.useEffect(() => { onEvidenceStateChange?.(evidence.preview); }, [onEvidenceStateChange]); return <div>Invoice evidence</div>; } }));
import { DecisionBarProvider } from '@/src/components/blocks/DecisionBar';
import { SalesInvoiceApprovalSection } from './SalesInvoiceApprovalSection';
it('opens invoice evidence with its existing approval action and advances after success', async () => {
  const onDecided = vi.fn();
  render(<SalesInvoiceApprovalSection selectedInvoiceId="inv1" onDecided={onDecided} />);
  expect(screen.getByText('Invoice evidence')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /^approve$/i }));
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /approve invoice/i }));
  expect(submit).toHaveBeenCalledWith({ siId: 'inv1', intent: 'intent' });
  expect(onDecided).toHaveBeenCalledOnce();
});


it('disables the invoice decision and offers retry when the project evidence fails', () => {
  evidence.projectError = true;
  try {
    render(<SalesInvoiceApprovalSection selectedInvoiceId="inv1" />);
    expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
    expect(screen.getByText(/evidence has not loaded/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry|try again/i })).toBeInTheDocument();
  } finally { evidence.projectError = false; }
});

it('disables the invoice decision when its author evidence is missing', () => {
  evidence.preview = 'error';
  try {
    render(<SalesInvoiceApprovalSection selectedInvoiceId="inv1" />);
    expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
    expect(screen.getByText(/evidence has not loaded/i)).toBeInTheDocument();
  } finally { evidence.preview = 'ready'; }
});


it('disables approval when the invoice project evidence is missing', () => {
  evidence.projectMissing = true;
  try {
    render(<SalesInvoiceApprovalSection selectedInvoiceId="inv1" />);
    expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
  } finally { evidence.projectMissing = false; }
});


it('disables approval and explains a synthetic invoice authored by the viewer', () => {
  evidence.author = 'me';
  try {
    render(<SalesInvoiceApprovalSection selectedInvoiceId="inv1" />);
    expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
    expect(screen.getByText(/another user must approve/i)).toBeInTheDocument();
  } finally { evidence.author = 'author'; }
});


it('keeps the invoice action disabled when the invoice source fails', () => {
  evidence.invoiceError = true;
  try {
    render(<SalesInvoiceApprovalSection selectedInvoiceId="inv1" />);
    expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
    expect(screen.getByText(/evidence has not loaded/i)).toBeInTheDocument();
  } finally { evidence.invoiceError = false; }
});


it('blocks an earlier invoice author even when another author is named last', () => {
  evidence.coauthors = ['me', 'author'];
  try {
    render(<SalesInvoiceApprovalSection selectedInvoiceId="inv1" />);
    expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
    expect(screen.getByText(/another user must approve/i)).toBeInTheDocument();
  } finally { evidence.coauthors = []; }
});


it('blocks a native invoice with missing line evidence', () => {
  evidence.linesMissing = true;
  try {
    render(<SalesInvoiceApprovalSection selectedInvoiceId="inv1" />);
    expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
  } finally { evidence.linesMissing = false; }
});

it('blocks a native invoice whose author set is missing', () => {
  evidence.coauthors = undefined;
  try {
    render(<SalesInvoiceApprovalSection selectedInvoiceId="inv1" />);
    expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
  } finally { evidence.coauthors = []; }
});

it('places invoice actions in the shared queue bar', () => {
  const Harness = () => {
    const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
    return <DecisionBarProvider target={target}><section aria-label="Evidence"><SalesInvoiceApprovalSection selectedInvoiceId="inv1" /></section><div ref={setTarget} role="region" aria-label="Decision bar" /></DecisionBarProvider>;
  };
  render(<Harness />);
  expect(within(screen.getByRole('region', { name: 'Decision bar' })).getByRole('button', { name: /^approve$/i })).toBeEnabled();
  expect(within(screen.getByRole('region', { name: 'Evidence' })).queryByRole('button', { name: /^approve$/i })).toBeNull();
});
