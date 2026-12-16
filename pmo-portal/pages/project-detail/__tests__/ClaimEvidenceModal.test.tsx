import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ProjectDocumentRow } from '@/src/lib/db/documents';
import ClaimEvidenceModal from '../ClaimEvidenceModal';

const doc = (id: string, title: string, status: ProjectDocumentRow['status'], filePath: string | null): ProjectDocumentRow => ({
  id, org_id: 'o', project_id: 'p', code: null, category: 'Report', category_id: 'cat-report', title, revision: 'A',
  status, doc_date: null, author_id: null, file_path: filePath, created_at: '', parent_document_id: null,
  source: filePath ? 'upload' : null,
  ms_drive_id: null, ms_item_id: null, ms_web_url: null, ms_item_name: null, ms_item_kind: null,
  ms_linked_by: null, ms_linked_at: null, ms_last_verified_at: null,
  ms_content_tag_at_issue: null, ms_version_id_at_issue: null, ms_drift_state: null,
  ms_check_claim: null, ms_check_claimed_at: null, work_order_id: null,
});
const DOCS = [
  doc('doc-1', 'Progress report', 'Issued', 'docs/report.pdf'),
  doc('doc-2', 'Draft report', 'Draft', 'docs/draft.pdf'),
  doc('doc-3', 'Report without file', 'Issued', null),
  doc('doc-4', 'Client acceptance', 'Approved', 'docs/bast.pdf'),
];

function renderModal(documents = DOCS, attached = ['doc-4'], earlier: string[] = []) {
  const onAttach = vi.fn().mockResolvedValue(undefined);
  render(<ToastProvider><ClaimEvidenceModal documents={documents} attachedDocumentIds={attached} earlierDocumentIds={earlier} onClose={vi.fn()} onAttach={onAttach} onError={vi.fn()} /></ToastProvider>);
  return { onAttach, user: userEvent.setup() };
}

describe('ClaimEvidenceModal', () => {
  it('searches past the first 100 document rows by code and attaches the selected ID', async () => {
    const docs = Array.from({ length: 105 }, (_, index) =>
      doc(`ordinary-${index}`, `Ordinary report ${index}`, 'Issued', 'docs/ordinary.pdf'));
    docs.push({ ...doc('selected-id', 'Final inspection', 'Approved', 'docs/final.pdf'), code: 'QA-998' });
    const { user, onAttach } = renderModal(docs, []);
    const picker = screen.getByRole('combobox', { name: 'Evidence document' });
    await user.click(picker);
    const search = await screen.findByRole('combobox', { name: /^Search /i });
    await user.type(search, 'not-a-document');
    expect(await screen.findByText(/No document matches/)).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'QA-998');
    expect(await screen.findByRole('option', { name: /QA-998.*Final inspection/ })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(picker).toHaveTextContent('QA-998 · Final inspection (Approved, rev A)');
    await user.click(screen.getByRole('button', { name: 'Attach' }));
    expect(onAttach).toHaveBeenCalledExactlyOnceWith('selected-id');
  });

  it('keeps the selected document after a partial failure and retries only unfinished attachments', async () => {
    const onAttach = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<ToastProvider><ClaimEvidenceModal documents={DOCS} attachedDocumentIds={[]} earlierDocumentIds={['doc-1']} onClose={onClose} onAttach={onAttach} onError={vi.fn()} /></ToastProvider>);
    const user = userEvent.setup();
    const picker = screen.getByRole('combobox', { name: 'Evidence document' });
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'Client acceptance (Approved, rev A)' }));
    await user.click(screen.getByRole('button', { name: 'Attach' }));
    await screen.findByRole('alert', { name: 'Save failed' });
    expect(onClose).not.toHaveBeenCalled();
    expect(picker).toHaveTextContent('Client acceptance (Approved, rev A)');
    expect(screen.queryByRole('checkbox', { name: /Progress report/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Attach' }));
    expect(onAttach.mock.calls.map((c) => c[0])).toEqual(['doc-1', 'doc-4', 'doc-4']);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('AC-PB-020 offers only issued or approved documents with a file that are not already attached', async () => {
    const { user } = renderModal();
    await user.click(screen.getByRole('combobox', { name: 'Evidence document' }));
    expect(await screen.findByRole('option', { name: 'Progress report (Issued, rev A)' })).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it('AC-PB-020 attaching sends the chosen document', async () => {
    const { onAttach, user } = renderModal();
    const picker = screen.getByRole('combobox', { name: 'Evidence document' });
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'Progress report (Issued, rev A)' }));
    expect(picker).toHaveTextContent('Progress report (Issued, rev A)');
    await user.click(screen.getByRole('button', { name: 'Clear document' }));
    expect(screen.getByRole('button', { name: 'Attach' })).toBeDisabled();
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'Progress report (Issued, rev A)' }));
    await user.click(screen.getByRole('button', { name: 'Attach' }));
    expect(onAttach).toHaveBeenCalledWith('doc-1');
  });

  it('AC-PB-020 with no eligible document it says so and cannot submit', () => {
    renderModal([DOCS[1], DOCS[2]], []);
    expect(screen.getByText('No issued or approved document with a file on this project.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Attach' })).toBeDisabled();
  });

  it('keeps source recovery and uses current attachment exclusions when the picker reopens', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onAttach = vi.fn();
    const props = { documents: DOCS, onClose: vi.fn(), onError: vi.fn(), onRetry, onAttach };
    const { rerender } = render(<ToastProvider><ClaimEvidenceModal {...props} attachedDocumentIds={[]} sourcePending /></ToastProvider>);
    expect(screen.queryByRole('combobox', { name: 'Evidence document' })).not.toBeInTheDocument();
    rerender(<ToastProvider><ClaimEvidenceModal {...props} attachedDocumentIds={[]} sourceError="Evidence unavailable" /></ToastProvider>);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Attach' })).toBeDisabled();

    rerender(<ToastProvider><ClaimEvidenceModal {...props} attachedDocumentIds={[]} /></ToastProvider>);
    await user.click(screen.getByRole('combobox', { name: 'Evidence document' }));
    await user.click(await screen.findByRole('option', { name: /Progress report/ }));
    rerender(<ToastProvider><ClaimEvidenceModal {...props} attachedDocumentIds={['doc-1']} /></ToastProvider>);
    expect(screen.getByRole('button', { name: 'Attach' })).toBeDisabled();
    await user.click(screen.getByRole('combobox', { name: 'Evidence document' }));
    expect(await screen.findByRole('option', { name: /Client acceptance/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Progress report/ })).not.toBeInTheDocument();
    expect(onAttach).not.toHaveBeenCalled();
  });

  it('BQ10 the documents used on earlier claims of this work order come pre-ticked and attach in one confirm', async () => {
    const docs = [...DOCS, doc('doc-5', 'Inspection test plan', 'Approved', 'docs/itp.pdf')];
    const { onAttach, user } = renderModal(docs, ['doc-4'], ['doc-1', 'doc-5', 'doc-4', 'doc-2']);
    // Only what could be attached now is offered: doc-4 is already on this claim, doc-2 is a draft.
    expect(screen.getByRole('checkbox', { name: /Progress report/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Inspection test plan/ })).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Client acceptance/ })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Draft report/ })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: /Inspection test plan/ }));
    await user.click(screen.getByRole('button', { name: 'Attach' }));
    expect(onAttach.mock.calls.map((c) => c[0])).toEqual(['doc-1']);
  });
});
