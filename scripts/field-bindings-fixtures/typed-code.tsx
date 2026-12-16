// Fixture: a typed project code, a typed item id and a typed warehouse code are internal identities and must fail.
import { TextField } from '@/src/components/blocks/fields';
export const Form = ({ form, setForm }) => (
  <>
    <TextField label="Project code" value={form.projectCode} onChange={(v) => setForm({ ...form, projectCode: v })} />
    <TextField label="Item" value={form.itemId} onChange={(v) => setForm({ ...form, itemId: v })} />
    <input type="text" value={form.warehouseCode} onChange={(e) => setForm({ ...form, warehouseCode: e.target.value })} />
  </>
);
export const filters = [{ key: 'projectCode', label: 'Project code', kind: 'text' }];
