// Fixture: exact declarations in declared-meanings.json. A role-limited source and an invoice currency are declared.
import { SelectField, NumberField } from '@/src/components/blocks/fields';
import { useAssignableProfiles, useProfiles } from '@/src/hooks/useTasks';
export const Form = ({ setReceiverId, receiverId, setApproverId, approverId, project, invoice, amount, setAmount, total, setTotal }) => {
  const profiles = useAssignableProfiles();
  const everyone = useProfiles();
  return (
    <>
      <SelectField label="Receiver" value={receiverId} onChange={setReceiverId} options={(profiles.data ?? []).map((p) => ({ value: p.id, label: p.full_name }))} />
      <SelectField label="Approver" value={approverId} onChange={setApproverId} options={(everyone.data ?? []).map((p) => ({ value: p.id, label: p.full_name }))} />
      <NumberField label={`Amount (${project.currency})`} value={amount} onChange={setAmount} />
      <NumberField label={`Total (${invoice.currency})`} value={total} onChange={setTotal} />
    </>
  );
};
