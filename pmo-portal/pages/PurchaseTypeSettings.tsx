import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/src/components/blocks/Switch';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ReadState } from '@/src/components/blocks/ReadState';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingsPage } from '@/src/components/templates/SettingsPage';
import { Icon } from '@/src/components/blocks/Icon';
import { useRefusalLine } from '@/src/lib/refusals';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { usePermission } from '@/src/auth/usePermission';
import { usePurchaseTypeMutations, usePurchaseTypes, usePurchaseTypesEnabled } from '@/src/hooks/usePurchaseTypes';
import { type PurchaseType } from '@/src/lib/repositories/purchaseTypes';

const TypeRow: React.FC<{ type: PurchaseType | null; canManage: boolean; nextPosition: number; onDone?: () => void }> = ({ type, canManage, nextPosition, onDone }) => {
  const { t } = useTranslation('purchaseTypes');
  const { toast } = useToast();
  const refusal = useRefusalLine();
  const m = usePurchaseTypeMutations();
  const [name, setName] = useState(type?.name ?? '');
  const [nameId, setNameId] = useState(type?.nameId ?? '');
  const [isRental, setIsRental] = useState(type?.isRental ?? false);
  const [error, setError] = useState<string | null>(null);
  const [baseline, setBaseline] = useState({ name: type?.name ?? '', nameId: type?.nameId ?? '', isRental: type?.isRental ?? false });
  const [active, setActive] = useState(type?.active ?? true);
  const [savedActive, setSavedActive] = useState(type?.active ?? true);
  const dirty = name !== baseline.name || nameId !== baseline.nameId || isRental !== baseline.isRental;
  const save = async () => {
    setError(null);
    try {
      await m.upsert.mutateAsync({ id: type?.id ?? null, name: name.trim(), nameId: nameId.trim() || null, isRental, position: type?.position ?? nextPosition });
      toast(t('settings.saved', 'Purchase types updated'), undefined, 'success');
      if (!type) { setName(''); setNameId(''); setIsRental(false); setBaseline({ name: '', nameId: '', isRental: false }); onDone?.(); }
      else setBaseline({ name, nameId, isRental });
    } catch (err) { setError(refusal(err)); throw err; }
  };
  const pageSave = useSettingsSaveEntry(canManage ? { dirty, invalid: !name.trim(), busy: m.upsert.isPending, save, reset: () => { setName(baseline.name); setNameId(baseline.nameId); setIsRental(baseline.isRental); setError(null); } } : null);
  const activeShared = useSettingsSaveEntry(type && canManage ? {
    dirty: active !== savedActive, busy: m.setActive.isPending,
    save: async () => {
      setError(null);
      try { await m.setActive.mutateAsync({ id: type.id, active }); setSavedActive(active); }
      catch (err) { setError(refusal(err)); throw err; }
    },
    reset: () => { setActive(savedActive); setError(null); },
  } : null);
  return (
    <TypeRowFrame type={type} label={type ? type.name : t('settings.add', 'Add type')}>
      {error && <FormErrorStrip>{error}</FormErrorStrip>}
      {type && !active && <p className="text-sm text-muted-foreground">{t('settings.retired', 'Retired')}</p>}
      <div className="flex w-full flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-48">
          <TextField label={t('settings.name', 'Name (English)')} value={name} onChange={setName} disabled={!canManage} wrapperClassName="min-w-0" fullWidth />
          <SettingsChangedMark changed={pageSave && name !== baseline.name} />
        </div>
        <div className="min-w-0 flex-1 basis-48">
          <TextField label={t('settings.nameId', 'Name in Bahasa Indonesia')} value={nameId} onChange={setNameId} disabled={!canManage} wrapperClassName="min-w-0" fullWidth />
          <SettingsChangedMark changed={pageSave && nameId !== baseline.nameId} />
        </div>
        <div className="flex min-h-11 flex-col justify-center md:mt-6">
          <label className="flex items-center gap-2 text-control"><Switch checked={isRental} onChange={setIsRental} disabled={!canManage} label={t('settings.isRental', 'This type has a rental period')} /><span>{t('settings.isRental', 'This type has a rental period')}</span></label>
          <SettingsChangedMark changed={pageSave && isRental !== baseline.isRental} />
        </div>
      {canManage && (
        <>
          <span className="flex min-h-10 flex-wrap items-center gap-2 md:mt-6">
            {(!pageSave || !type) && <Button variant={type ? 'outline' : 'outline'} size="sm" disabled={!dirty || !name.trim()} loading={m.upsert.isPending} onClick={() => { void save().catch(() => undefined); }}>
              {type ? t('settings.save', 'Save') : t('settings.add', 'Add type')}
            </Button>}
            {type && <Button variant="outline" size="sm" onClick={() => setActive(!active)}>{active ? t('settings.retire', 'Retire') : t('settings.restore', 'Restore')}</Button>}
          </span>
          <SettingsChangedMark changed={activeShared && active !== savedActive} />
        </>
      )}
      </div>
    </TypeRowFrame>
  );
};

/** One type is one setting row. An existing type is a list item; the new one stands apart under the list. */
const TypeRowFrame: React.FC<{ type: PurchaseType | null; label: string; children: React.ReactNode }> = ({ type, label, children }) => {
  const row = <div role="group" aria-label={label} data-slot="setting-row" className="flex flex-col gap-2 px-4 py-3">{children}</div>;
  return type
    ? <li data-testid="purchase-type-row">{row}</li>
    : <div data-testid="purchase-type-new">{row}</div>;
};

const TypeList: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const { t } = useTranslation('purchaseTypes');
  const enabled = usePurchaseTypesEnabled();
  const types = usePurchaseTypes();
  // An empty list shows one add button. The form opens only when it is chosen.
  const [adding, setAdding] = useState(false);
  if (enabled.data === undefined) return (
    <SettingsSection
      id="types"
      title={t('settings.listTitle', 'Types')}
      notice={<ReadState query={enabled} errorTitle={t('settings.loadError', 'Purchase types could not be loaded.')} loading={{ rows: 3 }}>{() => null}</ReadState>}
    >
      {null}
    </SettingsSection>
  );
  if (!enabled.data) return null;
  const list = types.data ?? [];
  const showForm = canManage && (list.length > 0 || adding);
  return (
    <SettingsSection
      id="types"
      title={t('settings.listTitle', 'Types')}
      notice={<>
        {types.isPending && <ListState variant="loading" rows={3} />}
        {types.isError && <ListState variant="error" title={t('settings.loadError', 'Purchase types could not be loaded.')} onRetry={() => void types.refetch()} />}
        {types.data && list.length === 0 && <p className="text-muted-foreground">{t('settings.empty', 'No purchase types yet.')}</p>}
      </>}
    >
      {types.data && (
        <>
          <ul className="divide-y divide-border">
            {list.map((x) => <TypeRow key={x.id} type={x} canManage={canManage} nextPosition={0} />)}
          </ul>
          {showForm && <TypeRow key={`new-${list.length}`} type={null} canManage nextPosition={list.length + 1} />}
          {canManage && !showForm && (
            <div className="px-4 py-4">
              <Button variant="outline" size="sm" className="max-sm:min-h-11" onClick={() => setAdding(true)}><Icon name="plus" className="size-4" />{t('settings.addType', 'Add purchase type')}</Button>
            </div>
          )}
        </>
      )}
    </SettingsSection>
  );
};

export const PurchaseTypeSettingsContent: React.FC = () => {
  const { t } = useTranslation('purchaseTypes');
  const canManage = usePermission()('manage', 'purchaseType');
  return <>{!canManage && <SettingsReadOnlyNotice>{t('settings.adminOnly', 'Only an Admin can change purchase types.')}</SettingsReadOnlyNotice>}<TypeList canManage={canManage} /></>;
};

/** Admin screen for the organisation's purchase types (#2697): the list. Purchase types are on for everyone (#2746) and hidden with the Purchasing extras module. Other roles see it read-only. */
const PurchaseTypeSettingsPage: React.FC = () => {
  const { t } = useTranslation('purchaseTypes');
  const canManage = usePermission()('manage', 'purchaseType');
  return (
    <SettingsPage
      title={t('settings.title', 'Purchase types')}
      navLabel={t('settings.navLabel', 'On this page')}
      readOnlyNotice={!canManage && t('settings.adminOnly', 'Only an Admin can change purchase types.')}
      action={<SettingsSaveAction />}
    >
      <TypeList canManage={canManage} />
    </SettingsPage>
  );
};
const PurchaseTypeSettings: React.FC = () => <SettingsSaveProvider><PurchaseTypeSettingsPage /></SettingsSaveProvider>;
export default PurchaseTypeSettings;
