// Fixture: narrative, an external reference, a fixed status, an amount with a currency label and a read-only currency are all legitimate.
import { useState } from 'react';
import { TextField, TextArea, SelectField, NumberField } from '@/src/components/blocks/fields';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useLiveSections } from '@/src/hooks/useWorkOrderSectionMaterials';
const STATUSES = [{ value: '', label: 'Any' }, { value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }];
export const Form = ({ form, setForm, setNote, note, status, setStatus, amount, setAmount, project, workOrderId }) => {
  const sections = useLiveSections(workOrderId);
  const [sectionId, setSectionId] = useState('');
  return (
    <>
      <TextArea label="Note" value={note} onChange={setNote} />
      <TextField label="Client reference" value={form.clientReference} onChange={(v) => setForm({ ...form, clientReference: v })} />
      <SelectField label="Status" value={status} onChange={setStatus} options={STATUSES} />
      <SelectField label="Status inline" value={form.status} onChange={(v) => setForm({ ...form, status: v })} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />
      <NumberField label={`Amount (${project.currency})`} value={amount} onChange={setAmount} />
      <TextField label="Currency" disabled value={project.currency} onChange={() => {}} />
      <SelectField label="Section" value={sectionId} onChange={setSectionId} options={[{ value: '', label: 'No section' }, ...(sections.data ?? []).map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))]} />
    </>
  );
};
