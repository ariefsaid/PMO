import type { ListPreimage, ListPatch } from '@/src/lib/db/conditionalListWrite';
import type { IncidentTypeOption } from '@/src/lib/db/incidentTypes';

export interface IncidentTypeRepository {
  conditionalUpdate(expected: ListPreimage, patch: ListPatch): Promise<ListPreimage>;
  list(): Promise<IncidentTypeOption[]>;
  add(label: string): Promise<void>;
  rename(id: string, label: string): Promise<void>;
  setArchived(id: string, archived: boolean): Promise<void>;
}
