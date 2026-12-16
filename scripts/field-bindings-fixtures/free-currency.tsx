// Fixture: a governed currency typed as free text must fail; the same currency shown read-only is legitimate.
import { TextField } from '@/src/components/blocks/fields';
export const Form = ({ form, setForm, project }) => (
  <>
    <TextField label="Currency" value={form.currency} onChange={(v) => setForm({ ...form, currency: v })} />
    <TextField label="Currency" readOnly value={project.currency} onChange={() => {}} />
  </>
);
