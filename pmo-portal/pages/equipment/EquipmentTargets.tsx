import React, { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '@/src/auth/AuthContext';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { EquipmentTargetsContext, useEquipmentTargets, useSetEquipmentTargets } from '@/src/hooks/useEquipmentTargets';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { DEFAULT_EQUIPMENT_TARGETS } from '@/src/lib/db/equipmentAvailability';

/** #2701: the availability target, the use target and the escalation limit are organisation settings. Both pieces here
 *  render nothing extra (defaults, no form) when signed out. */
const useHasProviders = (): boolean => Boolean(useContext(AuthContext));

const Loaded: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const q = useEquipmentTargets();
  return <EquipmentTargetsContext.Provider value={q.data ?? DEFAULT_EQUIPMENT_TARGETS}>{children}</EquipmentTargetsContext.Provider>;
};
export const EquipmentTargetsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  useHasProviders() ? <Loaded>{children}</Loaded> : <>{children}</>;

const Form: React.FC<{ onProblem: (headline: string) => void; deferred?: boolean; readOnly?: boolean }> = ({ onProblem, deferred = false, readOnly = false }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const data = useContext(EquipmentTargetsContext);
  const save = useSetEquipmentTargets();
  const [av, setAv] = useState<string | null>(null);
  const [ut, setUt] = useState<string | null>(null);
  const [lim, setLim] = useState<string | null>(null);
  const savedAvailability = data.availability_target_pct != null ? String(data.availability_target_pct) : '';
  const savedUtilisation = data.utilisation_target_pct != null ? String(data.utilisation_target_pct) : '';
  const savedLimit = String(data.escalation_down_days);
  const avValue = av ?? savedAvailability;
  const utValue = ut ?? savedUtilisation;
  const limValue = lim ?? savedLimit;
  const changed = (av !== null && avValue !== savedAvailability) || (ut !== null && utValue !== savedUtilisation) || (lim !== null && limValue !== savedLimit);
  const reset = () => { setAv(null); setUt(null); setLim(null); onProblem(''); };
  const submit = async () => {
    onProblem('');
    try { await save.mutateAsync({ availability: avValue.trim() || null, utilisation: utValue.trim() || null, escalationDays: limValue.trim() }); reset(); if (!deferred) toast(t('equipment:availability.targetsSaved', 'Targets saved'), undefined, 'success'); }
    catch (err) { onProblem(classifyMutationError(err).headline); if (deferred) throw err; }
  };
  const staged = useSettingsSaveEntry(deferred && !readOnly ? { dirty: changed, invalid: !limValue.trim(), busy: save.isPending, save: submit, reset } : null);
  return (
    <div className="mb-3 flex flex-wrap items-end gap-2">
      <div className="flex flex-col items-start gap-1"><TextField label={t('equipment:availability.availabilityTarget', 'Availability target (%)')} inputMode="decimal" disabled={readOnly} value={avValue} onChange={setAv} /><SettingsChangedMark changed={staged && av !== null && avValue !== savedAvailability} /></div>
      <div className="flex flex-col items-start gap-1"><TextField label={t('equipment:availability.utilisationTarget', 'Use target (%)')} inputMode="decimal" disabled={readOnly} value={utValue} onChange={setUt} /><SettingsChangedMark changed={staged && ut !== null && utValue !== savedUtilisation} /></div>
      <div className="flex flex-col items-start gap-1"><TextField label={t('equipment:availability.escalationLimit', 'Escalate after more than (days down)')} inputMode="numeric" disabled={readOnly} value={limValue} onChange={setLim} /><SettingsChangedMark changed={staged && lim !== null && limValue !== savedLimit} /></div>
      {!deferred && <Button variant="outline" disabled={save.isPending || !limValue} onClick={() => void submit()}>{t('equipment:availability.saveTargets', 'Save targets')}</Button>}
    </div>
  );
};
export const EquipmentTargetSettings: React.FC<{ onProblem: (headline: string) => void; deferred?: boolean; readOnly?: boolean }> = ({ onProblem, deferred, readOnly }) =>
  useHasProviders() ? <Form onProblem={onProblem} deferred={deferred} readOnly={readOnly} /> : null;
