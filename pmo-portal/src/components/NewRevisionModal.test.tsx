import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NewRevisionModal } from './NewRevisionModal';
import type { ProjectDocumentRow } from '@/src/lib/db/documents';

const baseDoc: ProjectDocumentRow = {
  id: 'parent-1',
  project_id: 'proj-1',
  org_id: 'org-1',
  title: 'Foundation general arrangement',
  code: 'DWG-001',
  category: 'Drawing',
  category_id: 'cat-drawing',
  revision: 'A',
  status: 'Approved',
  author_id: 'user-1',
  doc_date: '2026-05-10',
  file_path: 'org-1/proj-1/parent-1/foundation-ga.pdf',
  parent_document_id: null,
  created_at: '2026-05-10T00:00:00Z',
  source: 'upload',
  ms_drive_id: null,
  ms_item_id: null,
  ms_web_url: null,
  ms_item_name: null,
  ms_item_kind: null,
  ms_linked_by: null,
  ms_linked_at: null,
  ms_last_verified_at: null,
  ms_content_tag_at_issue: null,
  ms_version_id_at_issue: null,
  ms_drift_state: null,
  ms_check_claim: null,
  ms_check_claimed_at: null,
  work_order_id: null,
};

describe('NewRevisionModal', () => {
  it('AC-DOC-084: pre-fills title, code, category, auto-bumped revision, and does not carry the file', () => {
    render(
      <NewRevisionModal parent={baseDoc} onSubmit={vi.fn()} onClose={vi.fn()} loading={false} />,
    );

    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Foundation general arrangement');
    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('DWG-001');
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('Drawing');
    expect(screen.getByRole('textbox', { name: 'Revision' })).toHaveValue('B');
    expect(screen.getByLabelText('Document date')).toHaveValue('');
    expect(screen.queryByText('foundation-ga.pdf')).not.toBeInTheDocument();
  });

  it('AC-DOC-052: letter revision auto-bumps (A→B)', () => {
    render(
      <NewRevisionModal parent={baseDoc} onSubmit={vi.fn()} onClose={vi.fn()} loading={false} />,
    );

    expect(screen.getByRole('textbox', { name: 'Revision' })).toHaveValue('B');
  });

  it('AC-DOC-052: digit revision auto-bumps (3→4)', () => {
    render(
      <NewRevisionModal
        parent={{ ...baseDoc, revision: '3' }}
        onSubmit={vi.fn()}
        onClose={vi.fn()}
        loading={false}
      />,
    );

    expect(screen.getByRole('textbox', { name: 'Revision' })).toHaveValue('4');
  });

  it.each([['9', '10'], ['19', '20'], ['99', '100'], ['Rev009', 'Rev010']])(
    'suggests the next full numeric suffix for %s', (revision, expected) => {
      render(<NewRevisionModal parent={{ ...baseDoc, revision }} onSubmit={vi.fn()} onClose={vi.fn()} loading={false} />);
      expect(screen.getByRole('textbox', { name: 'Revision' })).toHaveValue(expected);
    },
  );

  it('AC-DOC-084: Create revision stays disabled until Title is non-empty', async () => {
    const user = userEvent.setup();

    render(
      <NewRevisionModal parent={baseDoc} onSubmit={vi.fn()} onClose={vi.fn()} loading={false} />,
    );

    const title = screen.getByRole('textbox', { name: 'Title' });
    const createButton = screen.getByRole('button', { name: 'Create revision' });

    expect(createButton).toBeEnabled();

    await user.clear(title);
    expect(createButton).toBeDisabled();

    await user.type(title, 'Updated title');
    expect(createButton).toBeEnabled();
  });

  it('AC-DCV-013 the revision form shows the parent\'s category locked, with the reason', () => {
    render(<NewRevisionModal parent={baseDoc} onSubmit={vi.fn()} onClose={vi.fn()} loading={false} />);
    expect(screen.getByRole('combobox', { name: 'Category' })).toBeDisabled();
    expect(screen.getByText('A revision stays in the category of the document it revises.')).toBeInTheDocument();
  });

  it('C1: submits edited revision fields, including document date', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <NewRevisionModal parent={baseDoc} onSubmit={onSubmit} onClose={vi.fn()} loading={false} />,
    );

    await user.clear(screen.getByRole('textbox', { name: 'Title' }));
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Edited title');
    await user.clear(screen.getByRole('textbox', { name: 'Code' }));
    await user.type(screen.getByRole('textbox', { name: 'Code' }), 'DWG-009');
    // FR-DCV-009: a revision keeps its parent's category; the control is shown, locked.
    expect(screen.getByRole('combobox', { name: 'Category' })).toBeDisabled();
    await user.clear(screen.getByRole('textbox', { name: 'Revision' }));
    await user.type(screen.getByRole('textbox', { name: 'Revision' }), 'C');
    await user.type(screen.getByLabelText('Document date'), '2026-06-12');
    await user.click(screen.getByRole('button', { name: 'Create revision' }));

    expect(onSubmit).toHaveBeenCalledWith({
      title: 'Edited title',
      code: 'DWG-009',
      category: 'Drawing',
      revision: 'C',
      doc_date: '2026-06-12',
    });
  });

  it('AC-DOC-084: subtitle matches the approved design copy and the modal is a dialog', () => {
    render(
      <NewRevisionModal parent={baseDoc} onSubmit={vi.fn()} onClose={vi.fn()} loading={false} />,
    );

    expect(
      screen.getByText(
        'Create the next revision of this document. The file can be uploaded once the revision is created.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'New revision' })).toHaveAttribute('aria-modal', 'true');
  });

  it('F7: a revision made from the latest Microsoft file does not promise a later upload', () => {
    render(
      <NewRevisionModal
        parent={{ ...baseDoc, source: 'onedrive', ms_item_kind: 'file' }}
        microsoft={{ drive_id: 'd', item_id: 'i', web_url: 'https://contoso.sharepoint.com/x.pdf', name: 'x.pdf', item_kind: 'file' }}
        onSubmit={vi.fn()}
        onClose={vi.fn()}
        loading={false}
      />,
    );
    expect(screen.queryByText(/can be uploaded once the revision is created/)).not.toBeInTheDocument();
    expect(screen.getByText('Create the next revision of this document. It links to the latest Microsoft file, so there is nothing to upload.')).toBeInTheDocument();
  });
});

describe('NewRevisionModal unsaved work (#2080)', () => {
  const open = () => {
    const onClose = vi.fn();
    render(<NewRevisionModal parent={baseDoc} onSubmit={vi.fn()} onClose={onClose} loading={false} />);
    return onClose;
  };

  it('closes an untouched form on Escape without a question', async () => {
    const onClose = open();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks before a changed form is dropped', async () => {
    const onClose = open();
    await userEvent.type(screen.getByRole('textbox', { name: 'Title' }), ' rev');
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
