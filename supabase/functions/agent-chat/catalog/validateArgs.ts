import type { ActionArg } from './types.ts';

type Validation = { ok: true; value: Record<string, unknown> } | { ok: false; problems: string[] };

export function validateArgs(schema: ActionArg[], input: unknown): Validation {
  const problems: string[] = [];
  function object(fields: ActionArg[], value: unknown, prefix = ''): void {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      problems.push(`${prefix || 'args'} must be an object`);
      return;
    }
    const values = value as Record<string, unknown>;
    for (const key of Object.keys(values)) if (!fields.some((field) => field.name === key)) problems.push(`${prefix}${key} is unknown`);
    for (const field of fields) {
      const name = `${prefix}${field.name}`;
      const v = values[field.name];
      if (v === undefined) { if (field.required) problems.push(`${name} is required`); continue; }
      let valid = true;
      switch (field.type) {
        case 'string': valid = typeof v === 'string' && (field.maxLength === undefined || v.length <= field.maxLength); break;
        case 'uuid': valid = typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v); break;
        case 'date': {
          valid = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
          break;
        }
        case 'number': case 'integer': valid = typeof v === 'number' && Number.isFinite(v) && (field.type !== 'integer' || Number.isInteger(v)) && (field.minimum === undefined || v >= field.minimum) && (field.maximum === undefined || v <= field.maximum); break;
        case 'boolean': valid = typeof v === 'boolean'; break;
        case 'array': valid = Array.isArray(v) && v.length <= 200; if (valid && field.items) (v as unknown[]).forEach((item, i) => object(field.items!, item, `${name}[${i}].`)); break;
        case 'object': valid = v !== null && typeof v === 'object' && !Array.isArray(v); if (valid && field.items) object(field.items, v, `${name}.`); break;
      }
      if (field.enum && (typeof v !== 'string' || !field.enum.includes(v))) valid = false;
      if (!valid) problems.push(`${name} is invalid`);
    }
  }
  object(schema, input);
  return problems.length ? { ok: false, problems } : { ok: true, value: input as Record<string, unknown> };
}
