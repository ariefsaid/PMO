import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { Column } from '@/src/components/templates/table';
import type { ExpiringDocumentRow } from '@/src/lib/db/documentExpiry';

const h = vi.hoisted(() => ({ columns: [] as unknown[] }));
vi.mock('@/src/hooks/useDocumentExpiry', () => ({
  useExpiringDocuments: () => ({ data: [{ id: 'd1', subject_kind: 'equipment', subject_id: 'a1', subject_name: 'Crane One', type_name: 'Permit', is_medical: false, number: 'P-1', expires_on: '2026-12-20', days_left: 3, medical_status: null, location_note: 'Site office' }], isPending: false, isError: false, refetch: vi.fn() }),
  useSubjectDocuments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useRecordRenewal: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDocumentTypes: () => ({ data: [] }),
  useExpiryDocumentMutations: () => ({ create: { mutateAsync: vi.fn() }, update: { mutateAsync: vi.fn() }, archive: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/components/templates/table/AutoPagedDataTable', () => ({ AutoPagedDataTable: (p: { columns: unknown[] }) => { h.columns = p.columns; return null; } }));

import ExpiringDocumentsPage from './ExpiringDocuments';

describe('expiring documents export (#3850)', () => {
  it('keeps the location in the column list for export, without drawing a column', () => {
    render(<MemoryRouter><ExpiringDocumentsPage /></MemoryRouter>);
    const cols = h.columns as Column<ExpiringDocumentRow>[];
    const where = cols.find((c) => c.key === 'where');
    expect(where?.exportOnly).toBe(true);
    expect(where?.exportValue?.({ location_note: 'Site office' } as ExpiringDocumentRow)).toBe('Site office');
    expect(where?.exportValue?.({ location_note: null } as ExpiringDocumentRow)).toBe('');
  });
});
