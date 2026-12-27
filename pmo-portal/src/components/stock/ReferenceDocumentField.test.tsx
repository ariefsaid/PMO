import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * #3803: the picker lists the first 20 matches and has no next page. A full list says so in the helper line,
 * because the person must type more of the number or title to reach a document that is not in it.
 */
const h = vi.hoisted(() => ({ data: [] as Array<Record<string, unknown>> }));
vi.mock('@/src/hooks/useStockTransfers', () => ({
  useReferenceDocuments: () => ({ data: h.data, isError: false, isPending: false, refetch: vi.fn() }),
}));

import { ReferenceDocumentField } from './ReferenceDocumentField';
import { REFERENCE_LIMIT } from '@/src/lib/db/stockTransfers';

const docs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `d${i}`, label: `Letter ${i}`, project: 'P', category: '', date: null, status: 'Issued' }));

describe('the reference document picker', () => {
  it('tells the person to type more when the list is full', () => {
    h.data = docs(REFERENCE_LIMIT);
    render(<ReferenceDocumentField value={null} onChange={vi.fn()} />);
    expect(screen.getByText("transfers.reference.cut")).toBeInTheDocument();
  });

  it('keeps the usual help below the limit', () => {
    h.data = docs(REFERENCE_LIMIT - 1);
    render(<ReferenceDocumentField value={null} onChange={vi.fn()} />);
    expect(screen.queryByText('transfers.reference.cut')).toBeNull();
    expect(screen.getByText('transfers.reference.help')).toBeInTheDocument();
  });
});
