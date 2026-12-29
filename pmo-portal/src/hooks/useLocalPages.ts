import { useState } from 'react';

/** Rows on one page, and the length above which a loaded list gets a footer (and a search). */
export const LOCAL_PAGE_SIZE = 50;

/**
 * DataTable props that draw a long list, already loaded in full, one page at a time (#3851).
 * Each row is about 26 elements, so 2,400 rows drew 60,000 and slowed the page and every window over it.
 * A list of one page or less gets no footer. When `resetKey` changes (a new search text) the list returns to page 1.
 */
export function useLocalPages(total: number, resetKey = '') {
  const [state, setState] = useState({ page: 1, pageSize: LOCAL_PAGE_SIZE, key: resetKey });
  if (total <= LOCAL_PAGE_SIZE) return {};
  const { pageSize } = state;
  const page = state.key === resetKey ? state.page : 1;
  return {
    total,
    paginateRows: true,
    pagination: {
      page: Math.min(page, Math.ceil(total / pageSize)),
      pageSize,
      onPageChange: (next: number) => setState((current) => ({ ...current, page: next, key: resetKey })),
      onPageSizeChange: (size: number) => setState({ page: 1, pageSize: size, key: resetKey }),
    },
  };
}
