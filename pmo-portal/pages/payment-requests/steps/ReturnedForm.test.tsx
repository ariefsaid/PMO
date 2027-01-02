import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PaymentRequestDetail, PaymentRequestFields } from '@/src/lib/paymentRequests/contract';
import type { FormFile } from '../documentFiles';
import { ReturnedForm } from './ReturnedForm';
import { detailOf, step } from './testDetail';
import { draw } from './testWrap';

const stored = (id: string, uploaded_at = '2026-11-01T00:00:00Z') => ({ id, name: `${id}.pdf`, uploaded_at, replaces_file_id: null }) as unknown as PaymentRequestDetail['files'][number];
const inForm = (file: PaymentRequestDetail['files'][number]): FormFile => ({ key: file.id, name: file.name, state: 'ready', documents: ['rd1'], saved: file });
const event = (kind: string, at: string, data: object = {}) => ({ id: `${kind}-${at}`, kind, actor_id: null, actor_name: null, at, comment: null, data }) as unknown as PaymentRequestDetail['events'][number];
const returned = (over: Parameters<typeof detailOf>[0] = {}) => detailOf({
  steps: [step('project', 'done', { decided_by_name: 'Budi' }), step('documents', 'returned', { decided_by: 'u-l', decided_by_name: 'Lina', decided_at: '2026-11-04T01:55:00Z', comment: 'No stamp on the record' }), step('tax', 'not_used')],
  documents: [{ id: 'd1', required_document_id: 'rd1', name: 'Handover record', tax_document: false, file_ids: ['f1'] } as never],
  files: [stored('f1')], events: [event('sent', '2026-11-02T00:00:00Z')], ...over, request: { status: 'returned', ...over.request },
});
const show = (detail: PaymentRequestDetail, fields: Partial<PaymentRequestFields> = {}, files: FormFile[] = detail.files.map(inForm)) => draw(<ReturnedForm detail={detail} form={{ fields: fields as PaymentRequestFields, files }} />);
const steps = () => within(screen.getByRole('region', { name: 'After you send again' })).getAllByRole('listitem').map((li) => li.textContent);
const KEPT = 'Project approval stays validRepeated if you change the amount';

describe('ReturnedForm', () => {
  it('puts the comment with its person first, and has no field and no button of its own', () => {
    show(returned());
    expect(screen.getByText('Lina returned this request to you')).toBeInTheDocument();
    expect(screen.getByText('“No stamp on the record”')).toBeInTheDocument();
    for (const role of ['textbox', 'button', 'combobox']) expect(screen.queryByRole(role)).not.toBeInTheDocument();
  });
  it('lists the returned step, and keeps a finished step whose facts are the same', () => {
    const detail = returned();
    show(detail, { amount: detail.request.amount, invoice_number: detail.request.invoice_number });
    expect(steps()).toEqual(['Document checkNot finished', KEPT]);
  });
  it('a changed amount repeats the finished step', () => {
    show(returned(), { amount: 1200 });
    expect(steps()[0]).toBe('Project approvalYou changed what it checks');
  });
  it('the fast track replaces the other steps', () => {
    show(returned(), { handling: 'fast_track' });
    expect(steps()).toEqual(['Fast track checkNot finished']);
  });
  it.each<[string, Parameters<typeof detailOf>[0], FormFile[] | undefined]>([
    ['a new file in the form', {}, [inForm(stored('f1')), { key: 'n', name: 'n.pdf', state: 'ready', documents: ['rd1'] }]],
    ['a file taken out in the form', {}, []],
    ['a file stored after the last send', { files: [stored('f1', '2026-11-04T02:00:00Z')] }, undefined],
    ['a file taken out after the last send', { events: [event('sent', '2026-11-02T00:00:00Z'), event('file_unlinked', '2026-11-04T02:00:00Z', { document_id: 'd1' })] }, undefined],
  ])('%s names its document', (_name, over, files) => {
    show(returned(over), {}, files);
    expect(steps()).toEqual(['Document checkHandover record changed', KEPT]);
  });
  it('a file that was taken out before the last send changes nothing', () => {
    show(returned({ events: [event('file_unlinked', '2026-11-01T02:00:00Z', { document_id: 'd1' }), event('sent', '2026-11-02T00:00:00Z')] }));
    expect(steps()).toEqual(['Document checkNot finished', KEPT]);
  });
});
