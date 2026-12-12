import type { DocumentRegisterPageOptions, ProjectDocumentRow } from '@/src/lib/db/documents';

type State = { data?: unknown[]; isPending?: boolean; isError?: boolean; refetch?: () => unknown };

/** In-memory register server for component fixtures. */
export function mockDocumentRegisterPage(state: State, options: DocumentRegisterPageOptions) {
  if (!state.data) return { ...state, data: undefined };
  const all = state.data as ProjectDocumentRow[];
  const isFolder = (d: ProjectDocumentRow) => d.source === 'onedrive' && d.ms_item_kind === 'folder';
  const category = (d: ProjectDocumentRow) => options.categoryLabels?.[d.category] ?? d.category;
  const search = options.search.trim().toLowerCase();
  const rows = all.filter((d) => {
    const terms = [d.title, d.code, category(d), isFolder(d) ? '' : d.status,
      isFolder(d) ? '' : options.statusLabels?.[d.status], d.revision ? `${options.revisionLabel} ${d.revision}` : ''];
    return (!search || terms.some((term) => term?.toLowerCase().includes(search)))
      && (!options.category || d.category === options.category)
      && (!options.status || (!isFolder(d) && d.status === options.status))
      && (!options.source || (options.source === 'onedrive' ? d.source === 'onedrive' : d.source !== 'onedrive'));
  });
  rows.sort((a, b) => {
    const group = options.grouped ? category(a).localeCompare(category(b)) : 0;
    const value = (d: ProjectDocumentRow) => options.sortKey === 'category' ? category(d) : options.sortKey === 'status' ? d.status : d.title;
    const sorted = value(a).localeCompare(value(b), undefined, { numeric: true, sensitivity: 'base' });
    return group || (options.sortDirection === 'asc' ? sorted : -sorted)
      || Number(all.some((d) => d.parent_document_id === a.id)) - Number(all.some((d) => d.parent_document_id === b.id));
  });
  return { ...state, data: {
    rows: rows.slice((options.page - 1) * options.pageSize, options.page * options.pageSize),
    total: rows.length, registerTotal: all.length,
    categories: Array.from(new Set(all.map((d) => d.category))),
    folders: all.filter((d) => !d.work_order_id && isFolder(d)),
    lineage: all, drawer: all.find((d) => d.id === options.drawerId) ?? null,
    missing: all.filter((d) => String(d.status) === 'Missing').length,
    expired: all.filter((d) => String(d.status) === 'Expired').length,
  } };
}
