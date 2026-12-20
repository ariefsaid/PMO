import { wrap } from './repositoryErrors';
import { listIncidentTypes, addIncidentType, renameIncidentType, setIncidentTypeArchived, conditionalUpdateIncidentType } from '@/src/lib/db/incidentTypes';
import type { IncidentTypeRepository } from './contracts/incidentTypes';

export const incidentTypeRepository: IncidentTypeRepository = {
  conditionalUpdate: (expected, patch) => wrap(() => conditionalUpdateIncidentType(expected, patch)),
  list: () => wrap(() => listIncidentTypes()),
  add: (label) => wrap(() => addIncidentType(label)),
  rename: (id, label) => wrap(() => renameIncidentType(id, label)),
  setArchived: (id, archived) => wrap(() => setIncidentTypeArchived(id, archived)),
};
