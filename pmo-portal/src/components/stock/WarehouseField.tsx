import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption, type ComboboxProps } from '@/src/components/blocks/fields';
import { useProjectIdentitiesByIds, useProjectIdentityById } from '@/src/hooks/useProjectIdentities';

export interface WarehouseChoice { id: string; code: string; name: string; project_id?: string | null }

export interface WarehouseFieldProps {
  label: React.ReactNode;
  id?: string;
  value: string;
  /** The locations this field may offer (already filtered by role, kind and archive state). */
  warehouses: readonly WarehouseChoice[];
  onChange: (warehouseId: string) => void;
  /** The other end of a transfer: never offered, so a location cannot be sent to itself. */
  excludeId?: string;
  required?: boolean;
  /** Optional unset choice: shows a clear button and reports ''. */
  clearable?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  error?: React.ReactNode;
  helper?: React.ReactNode;
  disabled?: boolean;
  /** What an empty result says for the typed text; undefined keeps the standard copy. */
  emptyMessage?: ComboboxProps['emptyMessage'];
}

/**
 * Location picker (#3559): finds a warehouse by name, code or site, and shows the code and the site beside the name so
 * two locations with the same name read apart, closed as well as open. Site names are read only for the projects the
 * shown locations point at, in one bounded read: the chosen location's site when closed, the listed locations' sites
 * once the menu is opened. A site that is loading, unreadable or failed says so; it is never silently left out.
 * Stores only the chosen warehouse id.
 */
export const WarehouseField: React.FC<WarehouseFieldProps> = ({ label, id, value, warehouses, onChange, excludeId, required, clearable, placeholder, searchPlaceholder, error, helper, disabled, emptyMessage }) => {
  const { t } = useTranslation('stock');
  const [menuSeen, setMenuSeen] = useState(false);
  const [query, setQuery] = useState('');
  const picked = warehouses.find((w) => w.id === value);
  const offered = useMemo(() => warehouses.filter((w) => w.id !== excludeId), [warehouses, excludeId]);
  const siteIds = useMemo(() => offered.map((w) => w.project_id).filter((p): p is string => Boolean(p)), [offered]);
  const closedSite = useProjectIdentityById(picked?.project_id ?? undefined, !menuSeen);
  const menuSites = useProjectIdentitiesByIds(siteIds, menuSeen);

  type SiteState = { kind: 'none' } | { kind: 'name'; name: string } | { kind: 'loading' | 'missing' | 'error' };
  const siteOf = useCallback((w: WarehouseChoice): SiteState => {
    if (!w.project_id) return { kind: 'none' };
    const fromMenu = menuSites.data?.[w.project_id];
    if (fromMenu) return { kind: 'name', name: fromMenu.short_name?.trim() || fromMenu.name };
    const one = w.id === picked?.id ? closedSite : null;
    if (one?.data) return { kind: 'name', name: one.data.short_name?.trim() || one.data.name };
    if (menuSites.data && w.project_id in menuSites.data) return { kind: 'missing' };
    if (one?.data === null) return { kind: 'missing' };
    if (menuSeen ? menuSites.isError : one?.isError) return { kind: 'error' };
    return { kind: 'loading' };
  }, [menuSites.data, menuSites.isError, closedSite, picked?.id, menuSeen]);

  const siteText = (s: SiteState): string | undefined => s.kind === 'name' ? s.name : s.kind === 'loading' ? t('warehouseField.siteLoading', 'loading site')
    : s.kind === 'missing' ? t('warehouseField.siteMissing', 'site not available') : s.kind === 'error' ? t('warehouseField.siteUnknown', 'site not loaded') : undefined;
  const toOption = (w: WarehouseChoice): ComboboxOption => ({ value: w.id, label: w.name, sub: [w.code, siteText(siteOf(w))].filter(Boolean).join(' · '), wrapLabel: true });
  // The list is small and already in hand, so it is filtered here (name, code and site) and handed over as ready rows:
  // site names arriving after the menu opens update the rows in place instead of reloading the menu.
  const options = useMemo(() => {
    const norm = (x: string) => x.toLowerCase().replace(/_/g, ' ');
    const q = norm(query.trim());
    return offered.map(toOption).filter((o) => !q || norm(`${o.label} ${o.sub ?? ''}`).includes(q));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toOption reads siteOf and t, both listed
  }, [offered, siteOf, query, t]);
  const closedLabel = picked
    ? { value: picked.id, label: [picked.name, picked.code, (() => { const s = siteOf(picked); return s.kind === 'name' ? s.name : undefined; })()].filter(Boolean).join(' · ') }
    : value ? { value, label: t('warehouseField.unlisted', 'Location not in this list') } : null;
  const failed = picked?.project_id && (menuSeen ? menuSites.isError : closedSite.isError);
  const retryRead = () => { if (menuSeen) { if (!menuSites.isFetching) void menuSites.refetch(); } else if (!closedSite.isFetching) void closedSite.refetch(); };
  const retry = failed
    ? <span role="status">{t('warehouseField.siteErrorHelp', 'The site names could not be loaded.')}{' '}
        <button type="button" onClick={retryRead} className="font-semibold text-primary-text">{t('warehouseField.retry', 'Retry')}</button></span>
    : undefined;

  return (
    <Combobox searchSurface="warehouse-picker" module="stock"
      id={id}
      label={label}
      value={value || null}
      selectedOption={closedLabel}
      onChange={(v) => onChange(v)}
      // Opening the menu is what asks for the listed locations' sites; a closed empty field reads nothing.
      serverSearch={{ options, status: 'ready', onQueryChange: setQuery, onOpenChange: (open) => { if (open) setMenuSeen(true); }, onRetry: retryRead }}
      clearable={clearable}
      onClear={() => onChange('')}
      required={required}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      noun={t('warehouseField.noun', 'location')}
      emptyMessage={emptyMessage}
      error={error}
      helper={retry ?? helper}
      disabled={disabled}
    />
  );
};
