/**
 * #2478: the search filters a work order's documents in the browser, so each typed character used to
 * filter and repaint every row before the character itself was painted. The filter now runs on the
 * deferred search value: a keystroke's urgent render keeps the rows it had, and the narrowed rows
 * land in the interruptible deferred render.
 *
 * Measurement conditions: jsdom, desktop table branch. `test/dataTableProbe.tsx` records what the
 * block hands the shared table and counts the rows it paints.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { paints, tableProbe, typeKeystrokes } from '@/test/dataTableProbe';
import type { ProjectDocumentRow } from '@/src/lib/db/documents';

vi.mock('@/src/components/templates/table/AutoPagedDataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/templates/table/AutoPagedDataTable')>();
  const { probeUiModule } = await import('@/test/dataTableProbe');
  const probe = probeUiModule({ DataTable: actual.AutoPagedDataTable } as typeof import('@/src/components/templates/table'));
  return { ...actual, AutoPagedDataTable: probe.DataTable };
});

// The block is the unit under test. Without a work order it renders alone, so the upload and folder
// slot (and its hooks) is not loaded.
vi.mock('./WorkOrderDocumentActions', () => ({ WorkOrderDocumentActions: () => null }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { document: { getSignedUrl: vi.fn() } } }));

import { DocumentsSection } from './DocumentsSection';

/** 60 documents. Odd numbers are drawings, even numbers are notes. */
const documents: ProjectDocumentRow[] = Array.from({ length: 60 }, (_, index) => {
  const n = index + 1;
  const drawing = n % 2 === 1;
  return {
    id: `doc-${n}`, org_id: 'org-1', project_id: 'p1', work_order_id: 'w1', author_id: 'user-pa',
    category: drawing ? 'Drawing' : 'Note', category_id: 'cat-1', code: null, created_at: '2026-11-01T00:00:00Z',
    doc_date: null, file_path: null, ms_check_claim: null, ms_check_claimed_at: null, ms_content_tag_at_issue: null,
    ms_drift_state: null, ms_drive_id: null, ms_item_id: null, ms_item_kind: null, ms_item_name: null,
    ms_last_verified_at: null, ms_linked_at: null, ms_linked_by: null, ms_version_id_at_issue: null, ms_web_url: null,
    parent_document_id: null, revision: null, source: null, status: 'Draft',
    title: `${drawing ? 'Drawing' : 'Note'} ${n}`,
  };
});

beforeEach(() => { tableProbe.reset(); });

describe('work order DocumentsSection — typing in the search (#2478)', () => {
  it('each keystroke keeps the rows it had and paints none; the filter runs on the deferred search value', async () => {
    render(<MemoryRouter><ToastProvider><DocumentsSection documents={documents} isPending={false} isError={false} onRetry={vi.fn()} /></ToastProvider></MemoryRouter>);
    const input = screen.getByRole('searchbox', { name: /search documents/i });
    expect(await screen.findByText('Drawing 1')).toBeInTheDocument();
    expect(screen.getByText('Note 2')).toBeInTheDocument();

    const typed = await typeKeystrokes(input, 'Note');

    console.info(`[perf #2478] 4 keystrokes (60 work-order documents): firstRenderPaints=${JSON.stringify(typed.firstRenderPaints)} burst=${JSON.stringify(paints(typed.renders))}`);
    // No keystroke's urgent render runs the filter or paints a row.
    expect(typed.firstRenderKeptRows).toEqual([true, true, true, true]);
    expect(typed.firstRenderPaints).toEqual([0, 0, 0, 0]);
    // The deferred renders apply the filter.
    expect(typed.renders.some((tableRender) => !tableRender.sameRows)).toBe(true);
    expect(input).toHaveValue('Note');
    expect(screen.getAllByText(/^Note \d+$/)).toHaveLength(30);
    expect(screen.queryByText('Drawing 1')).not.toBeInTheDocument();
  }, 40_000); // The fixture's renders are the cost, not the assertions (see TasksTab.renderBail.test.tsx).
});
