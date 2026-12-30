/** repositories/dsrLineColumns.ts (#3952): the seam over the organisation's extra site report line columns. */
import {
  listLineColumns, createLineColumn, updateLineColumn, setLineColumnArchived,
  type LineColumn, type LineColumnInput, type LineColumnKind,
} from '@/src/lib/db/dsrLineColumns';
import { wrap } from './repositoryErrors';

export type { LineColumn, LineColumnInput, LineColumnKind };
export { LINE_COLUMN_LIMIT, LINE_COLUMN_LABEL_MAX, parseChoices } from '@/src/lib/db/dsrLineColumns';

export const lineColumnRepository = {
  list: () => wrap(() => listLineColumns()),
  create: (input: LineColumnInput) => wrap(() => createLineColumn(input)),
  update: (id: string, patch: { label: string; options: string[] | null; sortOrder: number }) => wrap(() => updateLineColumn(id, patch)),
  setArchived: (id: string, archived: boolean) => wrap(() => setLineColumnArchived(id, archived)),
};
