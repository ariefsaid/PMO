import { useMemo } from 'react';
import { useProjectPickerOptions } from './useProjects';
import { projectDisplayName, projectOptionSub } from '@/src/lib/projectDisplayName';
import type { ComboboxOption } from '@/src/components/blocks/fields';

/** A project a work order can be created on; `currency` sets the money prefix once it is chosen. */
export interface WorkOrderProjectChoice extends ComboboxOption {
  currency: string;
  /** The project's own tax basis (#3175): a new work order takes its rate and base, and starts on its treatment. */
  tax?: { treatment: string | null; rate: number | null; numerator: number; denominator: number };
}

/**
 * The projects a work order can be created on: the delivery projects (on hand and internal, never a pipeline deal), as
 * the project's own Work orders tab is offered for exactly these. Row access is the same RLS the create runs under.
 * #3350: the shared narrow picker read (no joins), so the New SPK dialog does not wait for the full project list and
 * opens at once when any project picker already loaded it.
 */
export function useWorkOrderProjectChoices(enabled: boolean) {
  const query = useProjectPickerOptions(enabled);
  const data = useMemo<WorkOrderProjectChoice[] | undefined>(() => query.data?.map((p) => ({
    value: p.id, label: projectDisplayName(p), sub: projectOptionSub(p), currency: p.currency,
    tax: { treatment: p.tax_treatment ?? null, rate: p.tax_rate ?? null, numerator: p.tax_base_numerator ?? 1, denominator: p.tax_base_denominator ?? 1 },
  })), [query.data]);
  return { ...query, data };
}
