/** Saved list views repository (#3280) — the API seam over the DAL (ADR-0017). */
import {
  createSavedListView,
  deleteSavedListView,
  listSavedListViews,
  updateSavedListView,
} from '@/src/lib/db/savedListViews';
import type { SavedListViewRepository } from './contracts/savedViews';
import { wrap } from './repositoryErrors';

export const savedListViewRepository: SavedListViewRepository = {
  list: (listKey) => wrap(() => listSavedListViews(listKey)),
  create: (input) => wrap(() => createSavedListView(input)),
  update: (id, patch) => wrap(() => updateSavedListView(id, patch)),
  delete: (id) => wrap(() => deleteSavedListView(id)),
};
