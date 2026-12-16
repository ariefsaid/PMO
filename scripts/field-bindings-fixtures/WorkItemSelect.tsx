// Fixture wrapper: a shared work item picker. Its meaning is fixed inside: work item ids from the issuable list.
import { SelectField } from '@/src/components/blocks/fields';
import { useIssuableWorkItems } from '@/src/hooks/useStock';
export const WorkItemSelect = ({ projectId, value, onChange, label }) => {
  const q = useIssuableWorkItems(projectId);
  return <SelectField label={label} value={value} onChange={onChange} options={(q.data ?? []).map((w) => ({ value: w.id, label: w.code }))} />;
};
