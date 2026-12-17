// Fixture: growing record lists reached indirectly: an alias, a wrapper, generated controls and a configured filter.
import { useMemo, useState } from 'react';
import { SelectField as Pick, Combobox } from '@/src/components/blocks/fields';
import { WorkItemSelect } from './WorkItemSelect';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useStockWarehouses } from '@/src/hooks/useStock';
import { toOptions } from '@/src/lib/options';
export const Form = ({ lines, setLine, options }) => {
  const { data: projects } = useProjectPickerOptions();
  const warehouses = useStockWarehouses();
  const [picked, setPicked] = useState('');
  const opts = useMemo(() => (projects ?? []).map((p) => ({ value: p.id, label: p.name })), [projects]);
  const [destination, setDestination] = useState('');
  return (
    <>
      <Pick label="Aliased" value={picked} onChange={setPicked} options={opts} />
      <WorkItemSelect projectId="p" label="Work item" value={lines[0].boqItemId} onChange={(v) => setLine(lines[0].key, { boqItemId: v })} />
      {lines.map((l) => (
        <Pick key={l.key} label="Generated" value={l.destination} onChange={(v) => setLine(l.key, { destination: v })} options={(warehouses.data ?? []).map((w) => ({ value: w.id, label: w.name }))} />
      ))}
      <Combobox label="Searchable" value={destination} onChange={setDestination} loadOptions={() => Promise.resolve((projects ?? []).map((p) => ({ value: p.id, label: p.name })))} />
      <Pick label="From the caller" value={picked} onChange={setPicked} options={options} />
      <Pick label="Built by a helper" value={destination} onChange={setDestination} options={toOptions(warehouses.data)} />
    </>
  );
};
export const useFilters = () => {
  const projects = useProjectPickerOptions();
  const filterProjects = (projects.data ?? []).map((p) => ({ value: p.id, label: p.name }));
  return [
    { key: 'project', label: 'Project', kind: 'select', options: filterProjects },
    { key: 'status', label: 'Status', kind: 'select', options: [{ value: 'open', label: 'Open' }] },
  ];
};
