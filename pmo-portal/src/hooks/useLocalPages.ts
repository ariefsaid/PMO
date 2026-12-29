import { useState } from 'react';

const LOCAL_PAGE_SIZE = 50;

/**
 * DataTable props that draw a long list, already loaded in full, one page at a time (#3851).
 * Each row is about 26 elements, so 2,400 rows drew 60,000 and slowed the page and every window over it.
 * A list of one page or less gets no footer.
 */
export function useLocalPages(total: number) {
  const [{ page, pageSize }, setState] = useState({ page: 1, pageSize: LOCAL_PAGE_SIZE });
  if (total <= LOCAL_PAGE_SIZE) return {};
  return {
    total,
    paginateRows: true,
    pagination: {
      page: Math.min(page, Math.ceil(total / pageSize)),
      pageSize,
      onPageChange: (next: number) => setState((current) => ({ ...current, page: next })),
      onPageSizeChange: (size: number) => setState({ page: 1, pageSize: size }),
    },
  };
}
