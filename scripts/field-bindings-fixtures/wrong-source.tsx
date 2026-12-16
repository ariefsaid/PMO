// Fixture: stored under a project key, but the options are warehouses.
import { SelectField } from '@/src/components/blocks/fields';
import { useStockWarehouses } from '@/src/hooks/useStock';
export const Form = ({ setProjectId, projectId }) => {
  const warehouses = useStockWarehouses();
  return <SelectField label="Project" value={projectId} onChange={setProjectId} options={(warehouses.data ?? []).map((w) => ({ value: w.id, label: w.name }))} />;
};
