import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect, vi } from "vitest";
import { AppError } from "@/src/lib/appError";
import WorkOrderAcceptanceModal from "./WorkOrderAcceptanceModal";

it.each(['final', 'date'])("warns before discarding a %s-only acceptance edit", async (field) => {
 render(<WorkOrderAcceptanceModal workOrder={{id: "wo", title: "Order", wo_number: null, status: "Issued"}} boqItems={[]} allocations={[]} acceptances={[]} documents={[]} today="2026-11-01" draft={null} onClose={vi.fn()} onSave={vi.fn()} onError={vi.fn()} />);
 if (field === 'final') await userEvent.click(screen.getByLabelText("This is the final BAST"));
 else {
   await userEvent.clear(screen.getByLabelText(/BAST date/));
   await userEvent.type(screen.getByLabelText(/BAST date/), '2026-10-30');
 }
 await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
 expect(await screen.findByText(/Discard your changes/i)).toBeInTheDocument();
});

it('closes an unchanged prefilled acceptance without a discard warning', async () => {
 const onClose = vi.fn();
 const draft = { acceptance_date: '2026-11-01', is_final: true, document_id: null, note: 'Recorded', lines: [] } as unknown as NonNullable<React.ComponentProps<typeof WorkOrderAcceptanceModal>['draft']>;
 render(<WorkOrderAcceptanceModal workOrder={{id: 'wo', title: 'Order', wo_number: null, status: 'Issued'}} boqItems={[]} allocations={[]} acceptances={[]} documents={[]} today="2026-11-01" draft={draft} onClose={onClose} onSave={vi.fn()} onError={vi.fn()} />);
 await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
 expect(onClose).toHaveBeenCalled();
 expect(screen.queryByText(/Discard your changes/i)).not.toBeInTheDocument();
});

it('#3798: sends the version of the draft it opened, and an older copy keeps the form open', async () => {
 const onSave = vi.fn().mockRejectedValue(new AppError('SAV_CHANGED: this acceptance changed since it was opened', 'SAV02'));
 const draft = { id: 'acc', prepared_at: '2026-11-01T03:04:05.123456+00:00', acceptance_date: '2026-11-01', is_final: false, document_id: null, note: null, lines: [{ boq_item_id: 'b', quantity: 4 }] } as unknown as NonNullable<React.ComponentProps<typeof WorkOrderAcceptanceModal>['draft']>;
 const boq = [{ id: 'b', item_code: 'B', description: 'Beam', unit: 'm', earning_basis: 'quantity', line_no: 1, created_at: '2026-01-01' }] as unknown as React.ComponentProps<typeof WorkOrderAcceptanceModal>['boqItems'];
 const allocations = [{ id: 'l', boq_item_id: 'b', quantity: 10 }] as unknown as React.ComponentProps<typeof WorkOrderAcceptanceModal>['allocations'];
 render(<WorkOrderAcceptanceModal workOrder={{id: 'wo', title: 'Order', wo_number: null, status: 'Issued'}} boqItems={boq} allocations={allocations} acceptances={[]} documents={[]} today="2026-11-01" draft={draft} onClose={vi.fn()} onSave={onSave} onError={vi.fn()} />);
 await userEvent.click(screen.getByRole('button', { name: 'Save BAST' }));
 expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ acceptanceId: 'acc', openedPreparedAt: '2026-11-01T03:04:05.123456+00:00' }));
 expect(await screen.findByRole('button', { name: 'Reload' })).toBeInTheDocument();
});
