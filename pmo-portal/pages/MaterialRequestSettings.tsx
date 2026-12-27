import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Combobox, DateField, SelectField, TextField, personOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsPage } from '@/src/components/templates/SettingsPage';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { useAuth } from '@/src/auth/useAuth';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { useUsers } from '@/src/hooks/useUsers';
import { useApprovalChain, useDeliveryNoteSettings, useMaterialRequestCutoff, useMaterialRequestMinLead, useMaterialRequestMutations, useStandIns } from '@/src/hooks/useMaterialRequests';
import type { ChainStepInput } from '@/src/lib/repositories/materialRequests';
import type { Role } from '@/src/auth/AuthContext';
import { formatDay } from '@/src/lib/format';
import { baseLevelOf } from '@/src/auth/builtInRoles';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useJobRoleOptions } from '@/src/hooks/useJobRoleOptions';
import { useLabels, useRefusalText, useUserNames } from './materialRequests/useMaterialRequestText';
import { hasLeft } from '@/src/lib/assignablePeople';
import { UsageThresholdsEditor } from './materialRequests/UsageThresholdsEditor';
import { UsageInstalledSourceEditor } from './materialRequests/UsageInstalledSourceEditor';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { useOpenedIds, useStaleSaveLine } from '@/src/components/blocks/form/staleSave';

const ROLES: Role[] = ['Engineer', 'Project Manager', 'Finance', 'Executive', 'Admin'];
/** An approver is never a field (light) account, so the step picker offers managers and officers only. */
const APPROVER_TIERS = ['manager', 'officer'] as const;

const ChainEditor: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const { toast } = useToast();
  const refusal = useRefusalText();
  const chain = useApprovalChain();
  const labels = useLabels();
  const m = useMaterialRequestMutations();
  const canManage = usePermission()('manage', 'approvalChain');
  const [draft, setDraft] = useState<ChainStepInput[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // roles-that-decide FR-RTD-004/008: a step names a built-in role only while the organisation has built-in roles on.
  const builtInOn = useOrgSwitch('builtInRoles').data === true;
  const jobRoleOptions = useJobRoleOptions(t('settings.jobRoleNone', 'None: anyone with the access level'), APPROVER_TIERS);
  const savedSteps = (chain.data ?? []).map((s) => ({ role: s.role, jobRole: s.jobRole, label: s.label, onlyOverPlan: s.onlyOverPlan }));
  const steps: ChainStepInput[] = draft ?? savedSteps;
  // #3797: the chain as the person started to edit it; the database refuses the save when a colleague saved a chain since.
  const opened = useOpenedIds(chain.data?.map((s) => s.id));
  const staleLine = useStaleSaveLine();
  const change = (next: ChainStepInput[]) => { opened.begin(); setDraft(next); };
  const edit = (i: number, p: Partial<ChainStepInput>) => change(steps.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const move = (i: number, d: -1 | 1) => { const n = [...steps]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); change(n); };
  const save = async () => {
    setError(null);
    try { await m.setChain.mutateAsync({ steps, openedStepIds: opened.ids }); setDraft(null); opened.clear(); toast(t('settings.chainSaved', 'Approval chain saved'), t('settings.chainSavedSub', 'Requests already sent keep their steps.'), 'success'); }
    catch (err) { setError(staleLine(err, refusal(err))); throw err; }
  };
  const valid = steps.length > 0 && steps.every((s) => s.label.trim());
  const pageSave = useSettingsSaveEntry(canManage ? { dirty: draft !== null, invalid: !valid, busy: m.setChain.isPending, save, reset: () => { opened.clear(); setDraft(null); setError(null); } } : null);
  return (
    <SettingsSection id="approval-chain" title={t('settings.chain', 'Approval chain')} description={t('settings.chainSub', 'Steps are taken in this order. A change applies to new requests only.')}
      notice={<>
        {chain.isPending && <ListState variant="loading" rows={2} />}
        {chain.isError && <ListState variant="error" title={t('settings.chainError', 'The chain could not be loaded.')} onRetry={() => void chain.refetch()} />}
        {chain.data && error && <FormErrorStrip>{error}</FormErrorStrip>}
        {chain.data && steps.length === 0 && <p className="text-muted-foreground">{t('settings.noChain', 'No steps yet. Requests cannot be sent until a chain exists.')}</p>}
      </>}>
      {chain.data && <>
        {steps.map((s, i) => {
          const source = savedSteps[i];
          const added = pageSave && draft !== null && !source;
          const changed = (key: keyof ChainStepInput) => pageSave && draft !== null && !!source && source[key] !== s[key];
          return (
          <SettingRow key={i} label={t('settings.stepN', 'Step {{n}}', { n: i + 1 })}>
            <div className="grid w-full gap-3" data-testid="chain-step">
              {added && <SettingsChangedMark changed />}
              {(builtInOn || s.jobRole) && (
                <>
                  <SelectField label={t('settings.jobRole', 'Built-in role that decides')} value={s.jobRole ?? ''} fullWidth disabled={!canManage || !builtInOn}
                    onChange={(v) => { const base = baseLevelOf(v); edit(i, base ? { jobRole: v, role: base } : { jobRole: null }); }}
                    options={jobRoleOptions}
                    helper={!builtInOn
                      ? t('settings.jobRoleOff', 'Built-in roles are off, so this cannot change. Turn them on in Administration to pick another.')
                      : t('settings.jobRoleHelp', 'People without a built-in role count when their access level is the one this role is built on.')} />
                  <SettingsChangedMark changed={changed('jobRole')} />
                </>
              )}
              <SelectField label={t('settings.role', 'Role')} value={s.role} onChange={(v) => edit(i, { role: v as Role })} fullWidth disabled={!canManage || !!s.jobRole}
                options={ROLES.map((r) => ({ value: r, label: labels.role[r] ?? r }))}
                helper={s.jobRole ? t('settings.roleSetByJobRole', 'Set by the built-in role.') : undefined} />
              <SettingsChangedMark changed={changed('role')} />
              <TextField label={t('settings.purpose', 'What this step checks')} value={s.label} onChange={(v) => edit(i, { label: v })} disabled={!canManage} fullWidth />
              <SettingsChangedMark changed={changed('label')} />
              <Checkbox checked={s.onlyOverPlan} disabled={!canManage} onChange={(v) => edit(i, { onlyOverPlan: v })}
                label={t('settings.onlyOverPlan', 'Only when a line is over plan')}>{t('settings.onlyOverPlan', 'Only when a line is over plan')}</Checkbox>
              <SettingsChangedMark changed={changed('onlyOverPlan')} />
              {canManage && <span className="flex flex-wrap gap-2">
                <Button variant="ghost" size="sm" disabled={i === 0} onClick={() => move(i, -1)}>{t('settings.moveUp', 'Move up')}</Button>
                <Button variant="ghost" size="sm" disabled={i === steps.length - 1} onClick={() => move(i, 1)}>{t('settings.moveDown', 'Move down')}</Button>
                <Button variant="ghost" size="sm" onClick={() => change(steps.filter((_, j) => j !== i))}>{t('settings.removeStep', 'Remove step')}</Button>
              </span>}
            </div>
          </SettingRow>
          );
        })}
        <CanWrite entity="approvalChain" action="manage">
          <SettingRow label={t('settings.stepsLabel', 'Steps')}>
            <span className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => change([...steps, { role: 'Project Manager', jobRole: null, label: '', onlyOverPlan: false }])}>{t('settings.addStep', 'Add step')}</Button>
              {!pageSave && <Button variant="primary" disabled={!draft || !valid} loading={m.setChain.isPending} onClick={() => { void save().catch(() => undefined); }}>{t('settings.saveChain', 'Save chain')}</Button>}
            </span>
          </SettingRow>
        </CanWrite>
      </>}
    </SettingsSection>
  );
};

const CutoffEditor: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const { toast } = useToast();
  const refusal = useRefusalText();
  const cutoff = useMaterialRequestCutoff();
  const m = useMaterialRequestMutations();
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const baseline = cutoff.data ? cutoff.data.slice(0, 5) : '';
  const shown = value ?? baseline;
  const changed = value !== null && shown !== baseline;
  const save = async () => {
    setError(null);
    try { await m.setCutoff.mutateAsync(shown ? shown : null); setValue(null); toast(t('settings.cutoffSaved', 'Cut-off saved'), undefined, 'success'); }
    catch (err) { setError(refusal(err)); throw err; }
  };
  const pageSave = useSettingsSaveEntry({ dirty: changed, invalid: cutoff.isError, busy: m.setCutoff.isPending, save, reset: () => { setValue(null); setError(null); } });
  return (
    <SettingsSection id="cutoff" title={t('settings.cutoff', 'Daily cut-off')} description={t('settings.cutoffSub', 'A request needed tomorrow must be sent before this time. Leave empty for no cut-off.')}
      notice={<>
        {cutoff.isError && <ListState variant="error" title={t('settings.cutoffError', 'The cut-off could not be loaded.')} onRetry={() => void cutoff.refetch()} />}
        {error && <FormErrorStrip>{error}</FormErrorStrip>}
      </>}>
      {!cutoff.isError && <SettingRow label={t('settings.cutoffTime', 'Time')}>
        <TextField label={t('settings.cutoffTime', 'Time')} hideLabel type="time" value={shown} onChange={setValue} />
        <SettingsChangedMark changed={pageSave && changed} />
        {!pageSave && <Button variant="primary" disabled={value === null} loading={m.setCutoff.isPending} onClick={() => { void save().catch(() => undefined); }}>{t('settings.saveCutoff', 'Save cut-off')}</Button>}
      </SettingRow>}
    </SettingsSection>
  );
};

const MinLeadEditor: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const { toast } = useToast();
  const refusal = useRefusalText();
  const lead = useMaterialRequestMinLead();
  const m = useMaterialRequestMutations();
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const baseline = String(lead.data ?? 0);
  const shown = value ?? baseline;
  const changed = value !== null && shown !== baseline;
  const valid = /^\d+$/.test(shown) && Number(shown) <= 30;
  const save = async () => {
    setError(null);
    try { await m.setMinLead.mutateAsync(Number(shown)); setValue(null); toast(t('settings.minLeadSaved', 'Earliest day saved'), undefined, 'success'); }
    catch (err) { setError(refusal(err)); throw err; }
  };
  const pageSave = useSettingsSaveEntry({ dirty: changed, invalid: lead.isError || !valid, busy: m.setMinLead.isPending, save, reset: () => { setValue(null); setError(null); } });
  return (
    <SettingsSection id="earliest-day" title={t('settings.minLead', 'Earliest request day')} description={t('settings.minLeadSub', 'How many days ahead a request must be needed. 0 allows a request for today.')}
      notice={<>
        {lead.isError && <ListState variant="error" title={t('settings.minLeadError', 'The earliest day could not be loaded.')} onRetry={() => void lead.refetch()} />}
        {error && <FormErrorStrip>{error}</FormErrorStrip>}
      </>}>
      {!lead.isError && <SettingRow label={t('settings.minLeadDays', 'Days ahead')}>
        <TextField label={t('settings.minLeadDays', 'Days ahead')} hideLabel type="number" value={shown} onChange={setValue} />
        <SettingsChangedMark changed={pageSave && changed} />
        {!pageSave && <Button variant="primary" disabled={value === null || !valid} loading={m.setMinLead.isPending} onClick={() => { void save().catch(() => undefined); }}>{t('settings.saveMinLead', 'Save earliest day')}</Button>}
      </SettingRow>}
    </SettingsSection>
  );
};

const DeliveryNoteEditor: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const { toast } = useToast();
  const refusal = useRefusalText();
  const dnQuery = useDeliveryNoteSettings();
  const m = useMaterialRequestMutations();
  const [blocksDraft, setBlocksDraft] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const savedBlocks = dnQuery.data?.signatureBlocks?.length ? dnQuery.data.signatureBlocks : ['Dispatched by', 'Delivered by', 'Received by'];
  const blocks = blocksDraft ?? savedBlocks;

  const editBlock = (index: number, val: string) => {
    const next = [...blocks];
    next[index] = val;
    setBlocksDraft(next);
  };

  const removeBlock = (index: number) => {
    if (blocks.length <= 1) return;
    setBlocksDraft(blocks.filter((_, i) => i !== index));
  };

  const addBlock = () => {
    setBlocksDraft([...blocks, '']);
  };

  const dirty = blocksDraft !== null && (blocks.length !== savedBlocks.length || blocks.some((b, i) => b !== savedBlocks[i]));
  const valid = blocks.length > 0 && blocks.every((b) => b.trim().length > 0);

  const save = async () => {
    setError(null);
    try {
      await m.setDeliveryNoteSettings.mutateAsync({
        enabled: true,
        signatureBlocks: blocks.map((b) => b.trim()).filter(Boolean),
      });
      setBlocksDraft(null);
      toast(t('settings.deliveryNoteSaved', 'Delivery note settings saved'), undefined, 'success');
    } catch (err) {
      setError(refusal(err));
      throw err;
    }
  };

  const pageSave = useSettingsSaveEntry({ dirty, invalid: !valid, busy: m.setDeliveryNoteSettings.isPending, save, reset: () => { setBlocksDraft(null); setError(null); } });
  return (
    <SettingsSection
      id="delivery-note"
      title={t('settings.deliveryNote', 'Printable delivery note')}
      description={t('settings.deliveryNoteSub', 'Generate a printable delivery note with signature blocks for approved material requests.')}
      notice={<>
        {dnQuery.isPending && <ListState variant="loading" rows={2} />}
        {dnQuery.isError && (
          <ListState
            variant="error"
            title={t('settings.deliveryNoteError', 'Delivery note settings could not be loaded.')}
            onRetry={() => void dnQuery.refetch()}
          />
        )}
        {dnQuery.data && error && <FormErrorStrip>{error}</FormErrorStrip>}
      </>}
    >
      {dnQuery.data && (
        <SettingRow label={t('settings.signatureBlocks', 'Signature blocks')}>
          <div className="flex w-full flex-col gap-3" data-testid="delivery-note-settings-editor">
            {blocks.map((block, idx) => (
              <div key={idx} className="flex items-center gap-2" data-testid={`signature-block-input-${idx}`}>
                <TextField
                  label={`${t('settings.signatureBlock', 'Signature block')} ${idx + 1}`}
                  hideLabel
                  value={block}
                  onChange={(v) => editBlock(idx, v)}
                  placeholder={`Block ${idx + 1}`}
                  fullWidth
                />
                <SettingsChangedMark changed={pageSave && blocksDraft !== null && block !== savedBlocks[idx]} />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={blocks.length <= 1}
                  onClick={() => removeBlock(idx)}
                  aria-label={`${t('settings.removeSignatureBlock', 'Remove')} ${idx + 1}`}
                >
                  {t('settings.removeSignatureBlock', 'Remove')}
                </Button>
              </div>
            ))}
            <span className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={addBlock}>
                {t('settings.addSignatureBlock', 'Add signature block')}
              </Button>
              {!pageSave && <Button
                variant="primary"
                disabled={!dirty || !valid}
                loading={m.setDeliveryNoteSettings.isPending}
                onClick={() => { void save().catch(() => undefined); }}
                data-testid="save-delivery-note-settings-button"
              >
                {t('settings.saveDeliveryNote', 'Save delivery note settings')}
              </Button>}
            </span>
            <SettingsChangedMark changed={pageSave && blocksDraft !== null && blocks.length !== savedBlocks.length} />
          </div>
        </SettingRow>
      )}
    </SettingsSection>
  );
};

const StandInEditor: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const may = usePermission();
  const refusal = useRefusalText();
  const name = useUserNames();
  const { data: users } = useUsers();
  const standIns = useStandIns();
  const m = useMaterialRequestMutations();
  const isAdmin = currentUser?.role === 'Admin';
  const [delegator, setDelegator] = useState(currentUser?.id ?? '');
  const [standIn, setStandIn] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendingRevokes, setPendingRevokes] = useState<string[]>([]);
  const [savedRevokes, setSavedRevokes] = useState<string[]>([]);
  const people = (users ?? []).filter((u) => u.status === 'active')
    .map((u) => personOption({ id: u.id, name: u.full_name, email: u.email }, t('settings.unnamedPerson', 'Unnamed person')));
  // #3404: a stand-in or delegator whom HR marked as left keeps their row, their name marked inactive.
  const statusById = useMemo(() => new Map((users ?? []).map((u) => [u.id, u.status])), [users]);
  const displayName = (id: string) => {
    const shown = name(id);
    return hasLeft({ status: statusById.get(id) }) ? `${shown} · ${t('settings.inactive', 'Inactive')}` : shown;
  };
  const may_ = may('manage', 'standIn', { record: { delegator_id: delegator }, currentUserId: currentUser?.id });
  const add = async () => {
    setError(null);
    try { await m.setStandIn.mutateAsync({ delegatorId: delegator, standInId: standIn, startsOn: from, endsOn: to }); setStandIn(''); setFrom(''); setTo(''); toast(t('settings.standInSaved', 'Stand-in saved'), undefined, 'success'); }
    catch (err) { setError(refusal(err)); throw err; }
  };
  const adding = Boolean(standIn || from || to || delegator !== (currentUser?.id ?? ''));
  const addShared = useSettingsSaveEntry(adding ? { dirty: true, invalid: !may_ || !standIn || !from || !to, busy: m.setStandIn.isPending,
    save: add, reset: () => { setDelegator(currentUser?.id ?? ''); setStandIn(''); setFrom(''); setTo(''); setError(null); } } : null);
  const revokeShared = useSettingsSaveEntry(pendingRevokes.length ? { dirty: true, busy: m.revokeStandIn.isPending,
    save: async () => {
      setError(null);
      let failed = false;
      for (const id of pendingRevokes) {
        try {
          await m.revokeStandIn.mutateAsync(id);
          setPendingRevokes((current) => current.filter((item) => item !== id));
          setSavedRevokes((current) => [...current, id]);
        } catch (err) { setError(refusal(err)); failed = true; }
      }
      if (failed) throw new Error('Stand-in changes failed');
    },
    reset: () => { setPendingRevokes([]); setError(null); },
  } : null);
  const live = (standIns.data ?? []).filter((s) => !s.revokedAt && !savedRevokes.includes(s.id));
  return (
    <SettingsSection id="stand-ins" title={t('settings.standIn', 'Stand-ins')} description={t('settings.standInSub', 'Someone who can approve in your place for a date range. One hop only: a stand-in cannot hand it on.')}
      notice={standIns.isError && <ListState variant="error" title={t('settings.standInError', 'Stand-ins could not be loaded.')} onRetry={() => void standIns.refetch()} />}>
      <SettingRow label={t('settings.currentStandIns', 'Current stand-ins')}>
        {live.length === 0 && standIns.data && <p className="text-muted-foreground">{t('settings.noStandIns', 'No stand-ins set.')}</p>}
        <ul className="flex w-full flex-col gap-2">
          {live.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2" data-testid="stand-in-row">
              <span>{t('settings.standInRow', '{{standIn}} for {{delegator}}, {{from}} to {{to}}', { standIn: displayName(s.standInId), delegator: displayName(s.delegatorId), from: formatDay(s.startsOn), to: formatDay(s.endsOn) })}</span>
              {may('manage', 'standIn', { record: { delegator_id: s.delegatorId }, currentUserId: currentUser?.id }) &&
                <Button variant="ghost" size="sm" onClick={() => setPendingRevokes((ids) => ids.includes(s.id) ? ids.filter((id) => id !== s.id) : [...ids, s.id])}>{pendingRevokes.includes(s.id) ? t('settings.restoreStandIn', 'Undo end') : t('settings.revoke', 'End')}</Button>}
              <SettingsChangedMark changed={revokeShared && pendingRevokes.includes(s.id)} />
            </li>
          ))}
        </ul>
      </SettingRow>
      <SettingRow label={t('settings.addStandIn', 'Add stand-in')}>
        <div className="grid w-full gap-3">
          {error && <FormErrorStrip>{error}</FormErrorStrip>}
          {isAdmin && <><Combobox searchSurface="person-picker" module="material-requests" label={t('settings.delegator', 'Person who is away')} value={delegator || null} selectedOption={people.find((p) => p.value === delegator) ?? null}
            onChange={setDelegator} loadOptions={() => Promise.resolve(people)} noun="person" /><SettingsChangedMark changed={addShared && delegator !== (currentUser?.id ?? '')} /></>}
          <Combobox searchSurface="person-picker" module="material-requests" label={t('settings.standInPerson', 'Stand-in')} required value={standIn || null} selectedOption={people.find((p) => p.value === standIn) ?? null}
            onChange={setStandIn} loadOptions={() => Promise.resolve(people.filter((p) => p.value !== delegator))}
            placeholder={t('settings.chooseStandIn', 'Choose a colleague')} noun="person" />
          <SettingsChangedMark changed={addShared && standIn !== ''} />
          <DateField label={t('settings.from', 'From')} required value={from} onChange={setFrom} fullWidth />
          <SettingsChangedMark changed={addShared && from !== ''} />
          <DateField label={t('settings.to', 'To')} required value={to} min={from || undefined} onChange={setTo} fullWidth />
          <SettingsChangedMark changed={addShared && to !== ''} />
        </div>
      </SettingRow>
    </SettingsSection>
  );
};

export const MaterialRequestSettingsContent: React.FC<{ showReadOnlyNotice?: boolean }> = ({ showReadOnlyNotice = false }) => {
  const { t } = useTranslation('materialRequests');
  const canManage = usePermission()('manage', 'approvalChain');
  return <>
  {showReadOnlyNotice && !canManage && <SettingsReadOnlyNotice>{t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice>}
  <ChainEditor />
  <CanWrite entity="approvalChain" action="manage"><CutoffEditor /><MinLeadEditor /></CanWrite>
  <CanWrite entity="approvalChain" action="manage"><ModuleGate module="modulePurchasingExtras"><DeliveryNoteEditor /></ModuleGate></CanWrite>
  <CanWrite entity="approvalChain" action="manage"><UsageThresholdsEditor /><UsageInstalledSourceEditor /></CanWrite>
  <StandInEditor />
</>;
};

/** Approval settings for material requests: the org chain and cut-off (the cut-off is shown to Admins only) and stand-ins (own, or Admin's). */
const MaterialRequestSettingsPage: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const canManage = usePermission()('manage', 'approvalChain');
  return (
    <SettingsPage
      title={t('settings.title', 'Material request settings')}
      navLabel={t('settings.navLabel', 'On this page')}
      navigationPosition="top"
      readOnlyNotice={!canManage && t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.')}
      action={<SettingsSaveAction />}
    >
      <MaterialRequestSettingsContent />
    </SettingsPage>
  );
};
const MaterialRequestSettings: React.FC = () => <SettingsSaveProvider><MaterialRequestSettingsPage /></SettingsSaveProvider>;
export default MaterialRequestSettings;
