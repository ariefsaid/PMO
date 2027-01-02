import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ save: vi.fn(), send: vi.fn(), cancel: vi.fn(), context: null as unknown, rows: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-req', org_id: 'o' } }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => ({ data: undefined, isPending: false, isError: false }), useVendorOptions: (o: { enabled?: boolean }) => ({ data: o.enabled ? [{ value: 'v7', label: 'Registered Crane' }] : undefined, isPending: false, isError: false }) }));
vi.mock('../RequiredDocumentRows', () => ({ RequiredDocumentRows: (props: { canEdit: boolean }) => <div>documents {String(props.canEdit)}</div> }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  usePaymentRequestContext: () => ({ data: h.context }),
  usePaymentRequestMutations: () => ({ saveDraft: { mutateAsync: h.save, isPending: false }, send: { mutateAsync: h.send, isPending: false }, cancel: { mutateAsync: h.cancel, isPending: false } }),
}));
import { ReturnedForm } from './ReturnedForm';
import { detailOf, step } from './testDetail';
import { draw } from './testWrap';

const returned = (over: Parameters<typeof detailOf>[0] = {}) => detailOf({
  steps: [step('project', 'done', { decided_by_name: 'Budi' }), step('documents', 'returned', { decided_by: 'u-l', decided_by_name: 'Lina', decided_at: '2026-11-04T01:55:00Z', comment: 'No stamp on the record' }), step('tax', 'not_used')],
  documents: [{ id: 'd1', name: 'Handover record', tax_document: false, file_ids: ['f2'] } as never],
  files: [{ id: 'f2', name: 'b.pdf', uploaded_at: '2026-11-04T02:00:00Z', replaces_file_id: 'f1' } as never],
  ...over, request: { status: 'returned', description: 'Crane, October', ...over.request }, may: { edit: true, send: true, cancel: true, ...over.may },
});
const send = () => screen.getByRole('button', { name: 'Send again' });
const steps = () => within(screen.getByRole('region', { name: 'After you send again' })).getAllByRole('listitem').map((li) => li.textContent);

describe('ReturnedForm', () => {
  beforeEach(() => {
    vi.clearAllMocks(); h.save.mockResolvedValue({}); h.send.mockResolvedValue({}); h.cancel.mockResolvedValue({});
    h.context = { channels: [{ id: 'c1', name: 'Bank transfer' }], fast_track_enabled: true };
  });

  it('puts the comment with its person and time first, and the documents can change', () => {
    draw(<ReturnedForm detail={returned()} />);
    expect(screen.getByText('Lina returned this request to you')).toBeInTheDocument();
    expect(screen.getByText('“No stamp on the record”')).toBeInTheDocument();
    expect(screen.getByText('documents true')).toBeInTheDocument();
  });
  it('lists what repeats, and the list follows a change of the amount', () => {
    draw(<ReturnedForm detail={returned()} />);
    expect(steps()).toEqual(['Document checkHandover record changed', 'Project approval stays validRepeated if you change the amount']);
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '1200' } });
    expect(steps()[0]).toMatch(/^Project approval/);
  });
  it('saves only what changed, then sends', async () => {
    draw(<ReturnedForm detail={returned()} />);
    fireEvent.change(screen.getByLabelText(/Invoice number/), { target: { value: 'INV-2' } });
    await userEvent.click(send());
    await waitFor(() => expect(h.send).toHaveBeenCalledWith('r1'));
    expect(h.save).toHaveBeenCalledWith({ requestId: 'r1', fields: { invoice_number: 'INV-2' } });
  });
  it('sends without a save when nothing changed', async () => {
    draw(<ReturnedForm detail={returned()} />);
    await userEvent.click(send());
    await waitFor(() => expect(h.send).toHaveBeenCalled());
    expect(h.save).not.toHaveBeenCalled();
  });
  it('names the first missing item, and a save always works', async () => {
    draw(<ReturnedForm detail={returned({ documents: [{ id: 'd1', name: 'Handover record', tax_document: false, file_ids: [] } as never] })} />);
    expect(send()).toBeDisabled();
    expect(send()).toHaveAccessibleDescription('Attach Handover record');
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: '' } });
    expect(send()).toHaveAccessibleDescription('Fill in the description');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ requestId: 'r1', fields: { description: '' } }));
  });
  it('the fast track needs a reason and is absent when it is off', async () => {
    const { unmount } = draw(<ReturnedForm detail={returned()} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Fast track' }));
    expect(send()).toHaveAccessibleDescription('Give the reason');
    await userEvent.type(screen.getByLabelText(/Reason/), 'Crane leaves');
    expect(steps()).toEqual(['Fast track checkNot finished']);
    expect(send()).toBeEnabled();
    unmount();
    h.context = { channels: null, fast_track_enabled: false };
    draw(<ReturnedForm detail={returned()} />);
    expect(screen.queryByRole('radio', { name: 'Fast track' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Payment channel/)).not.toBeInTheDocument();
  });
  it('a document without a number keeps its kind instead', () => {
    draw(<ReturnedForm detail={returned({ request: { invoice_number: null, no_number_kind: 'Receipt' } })} />);
    expect(screen.queryByLabelText(/Invoice number/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Kind of document/)).toHaveValue('Receipt');
  });
  it('a request with its own purchase can take the supplier record', async () => {
    draw(<ReturnedForm detail={returned({ request: { purchase_made_by_request: true, supplier_id: null, supplier_name: null, new_supplier_name: 'New Crane' } })} />);
    await userEvent.click(screen.getByRole('combobox', { name: /Supplier/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Registered Crane/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ requestId: 'r1', fields: { supplier_id: 'v7', new_supplier_name: null } }));
  });
  it('a request with its own purchase can still change its kind', async () => {
    draw(<ReturnedForm detail={returned({ request: { purchase_made_by_request: true } })} />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Kind/ }), 'service');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ requestId: 'r1', fields: { doc_kind: 'service' } }));
  });
  it('a refused send keeps the fields, says why and puts the cursor on the field', async () => {
    h.send.mockRejectedValue(Object.assign(new Error('PR_DUPLICATE_INVOICE: this supplier invoice number is in use'), { code: '23514' }));
    draw(<ReturnedForm detail={returned()} />);
    await userEvent.click(send());
    expect(await screen.findByText(/already recorded or has an open request/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/Invoice number/)).toHaveFocus());
    expect(screen.getByLabelText(/Invoice number/)).toHaveAttribute('aria-invalid', 'true');
  });
  it('asks before it cancels', async () => {
    draw(<ReturnedForm detail={returned()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    expect(h.cancel).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel request' }));
    expect(h.cancel).toHaveBeenCalledWith({ id: 'r1' });
  });
  it('is absent for other people and other states', () => {
    const { container } = draw(<><ReturnedForm detail={returned({ may: { edit: false } })} /><ReturnedForm detail={detailOf({ may: { edit: true } })} /></>);
    expect(container).toBeEmptyDOMElement();
  });
});
