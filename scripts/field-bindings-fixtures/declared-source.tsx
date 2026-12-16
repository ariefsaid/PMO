// Fixture: options passed in by the caller cannot be traced; a binding that names the source and a reason makes the use ok, and a wrong key entity still fails.
import { Combobox } from '@/src/components/blocks/fields';
export const Form = ({ workOrderId, setWorkOrderId, options, projectId, setProjectId, projectOptions }) => (
  <>
    <Combobox label="Work order" value={workOrderId} onChange={setWorkOrderId} loadOptions={() => Promise.resolve(options)} />
    <Combobox label="Where" value={projectId} onChange={setProjectId} loadOptions={() => Promise.resolve(projectOptions)} />
  </>
);
