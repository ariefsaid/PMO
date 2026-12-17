// Fixture: a correct-looking picker whose options store the label. The variable names say nothing: from, to, picked.
import { useState } from 'react';
import { SelectField, Combobox } from '@/src/components/blocks/fields';
import { useStockWarehouses } from '@/src/hooks/useStock';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
export const Form = () => {
  const warehouses = useStockWarehouses();
  const projects = useProjectPickerOptions();
  const [to, setTo] = useState('');
  const [picked, setPicked] = useState('');
  return (
    <>
      <SelectField label="To" value={to} onChange={setTo} options={(warehouses.data ?? []).map((w) => ({ value: w.name, label: w.name }))} />
      <Combobox label="Where" value={picked} onChange={setPicked} loadOptions={() => Promise.resolve((projects.data ?? []).map((p) => ({ value: `${p.code} ${p.name}`, label: p.name })))} />
    </>
  );
};
