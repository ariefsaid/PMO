import React, { useMemo } from 'react';
import { Combobox, TextField, type ComboboxOption } from '@/src/components/blocks/fields';
import { WorkOrderListsContext, useWorkOrderListEntries, useWorkOrderTypeEntries, type WorkOrderLists } from '@/src/hooks/useWorkOrderLists';

const LoadedProvider: React.FC<{ children: React.ReactNode; enabled: boolean }> = ({ children, enabled }) => {
  const areaQuery = useWorkOrderListEntries('area', enabled);
  const groupQuery = useWorkOrderListEntries('group', enabled);
  const typeQuery = useWorkOrderTypeEntries(enabled);
  const value = useMemo<WorkOrderLists>(() => {
    const areas = areaQuery.data ?? [];
    const groups = groupQuery.data ?? [];
    const liveAreas = areas.filter((e) => !e.archived_at);
    const liveGroups = groups.filter((e) => !e.archived_at);
    const types = typeQuery.data ?? [];
    const liveTypes = types.filter((e) => !e.archived_at);
    return { areas, groups, liveAreas, liveGroups, hasLists: liveAreas.length > 0 || liveGroups.length > 0, types, liveTypes };
  }, [areaQuery.data, groupQuery.data, typeQuery.data]);
  return <WorkOrderListsContext.Provider value={value}>{children}</WorkOrderListsContext.Provider>;
};

/**
 * #2668: loads the organisation's lists for everything below it. While the read runs it provides the empty value, so a
 * screen renders exactly as it did before the lists existed.
 */
export const WorkOrderListsProvider: React.FC<{ children: React.ReactNode; enabled?: boolean }> = ({ children, enabled = true }) => (
  <LoadedProvider enabled={enabled}>{children}</LoadedProvider>
);

/** The longest short name the database accepts (3183). */
export const SHORT_NAME_MAX = 40;

interface FieldBinding {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: React.ReactNode;
}

interface WorkOrderNameTypeFieldsProps {
  /** Each screen gives its own words, so this part asks for no locale file of its own. */
  words: { shortName: string; helper: string; type: string; noType: string };
  shortName: FieldBinding;
  /** Left out while the organisation has no type to choose. */
  type?: FieldBinding & { options: ComboboxOption[]; selected: ComboboxOption | null; valueTag?: React.ReactNode; errorId?: string };
  disabled?: boolean;
}

/** The short name and the type of a work order: the draft form and the work order page's dialog show the same two fields (#3952).
 * It sits beside the lists it draws from because every screen with these fields has this file already. */
export const WorkOrderNameTypeFields: React.FC<WorkOrderNameTypeFieldsProps> = ({ words, shortName, type, disabled = false }) => (
  <>
    <TextField
      id={shortName.id}
      label={words.shortName}
      value={shortName.value}
      onChange={shortName.onChange}
      onBlur={shortName.onBlur}
      error={shortName.error}
      helper={words.helper}
      disabled={disabled}
    />
    {type && (
      <Combobox searchSurface="work-order-type-picker" module="workOrders"
        id={type.id}
        label={words.type}
        noun="type"
        value={type.value || null}
        selectedOption={type.selected}
        valueTag={type.valueTag}
        onChange={type.onChange}
        clearable={!disabled}
        onClear={() => type.onChange('')}
        placeholder={words.noType}
        loadOptions={() => Promise.resolve(type.options)}
        error={type.error}
        errorElsewhere={Boolean(type.errorId)}
        errorId={type.errorId}
        disabled={disabled}
      />
    )}
  </>
);
