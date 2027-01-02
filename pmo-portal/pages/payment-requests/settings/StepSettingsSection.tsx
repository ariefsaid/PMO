import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isLightRoleKey } from '@/src/auth/lightAccount';
import { APPROVER_ROLES, type Role } from '@/src/auth/policy';
import { usePermission } from '@/src/auth/usePermission';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { Button } from '@/src/components/blocks/ActionButton';
import { Combobox } from '@/src/components/blocks/fields';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Switch } from '@/src/components/blocks/Switch';
import { cn } from '@/src/components/shadcn/cn';
import { usePaymentRequestMutations, usePaymentRequestSettings } from '@/src/hooks/useProcurementRecords';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { toAppError } from '@/src/lib/appError';
import { NAMED_STEPS, type PaymentRequestNamedStep, type PaymentRequestSettings, type PersonName } from '@/src/lib/paymentRequests/contract';
import { useRefusalLine } from '@/src/lib/refusals';

// This screen shares no module with the request page: a shared module becomes one more script file of the build.
const STEP_SETTINGS_ID = 'payment-request-steps'; // the anchor that `STEP_SETTINGS_PATH` links to
const Note: React.FC<{ tone?: 'plain' | 'warning' | 'error'; icon?: IconName; title: string; children?: React.ReactNode }> = ({ tone = 'plain', icon = 'alert', title, children }) => (
  <StatusNotice tone={tone} density="roomy" layout="row" foreground role={tone === 'error' ? 'alert' : 'status'}>
    <span className={cn('flex h-lh shrink-0 items-center [&_svg]:size-4', tone === 'error' ? 'text-destructive-text' : 'text-muted-foreground')}><Icon name={icon} aria-hidden /></span>
    <div className="min-w-0 flex-1 break-words"><p className="font-semibold">{title}</p>{children != null && <div>{children}</div>}</div>
  </StatusNotice>
);
type SwitchKey = 'documents_check_on' | 'tax_check_on' | 'skip_project_approval' | 'fast_track_enabled';
const INPUT_OF = { documents_check_on: 'documentsCheckOn', tax_check_on: 'taxCheckOn', skip_project_approval: 'skipProjectApproval', fast_track_enabled: 'fastTrackEnabled' } as const;
const idsOf = (people: readonly PersonName[]) => people.map((person) => person.id);
const sameIds = (a: readonly PersonName[], b: readonly PersonName[]) => a.length === b.length && a.every((person) => b.some((other) => other.id === person.id));

/** The people of each step and the fast track (`saveStepPeople`, `refreshHolders`). Host: `pages/admin/panels/AccountingLater.tsx`. */
export const StepSettingsSection: React.FC = () => {
  const { t } = useTranslation(['paymentRequestsSteps', 'administration']);
  const settings = usePaymentRequestSettings();
  const title = t('settings.title', 'Steps and people');
  // The names are shown to another role when the database gives them. It refuses the settings to everyone but an Admin.
  if (!settings.data && settings.isError && toAppError(settings.error).code === '42501') {
    return <SettingsSection title={title} id={STEP_SETTINGS_ID} headingId={STEP_SETTINGS_ID} notice={<SettingsReadOnlyNotice>{t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice>} />;
  }
  if (!settings.data) {
    return (
      <SettingsSection title={title} id={STEP_SETTINGS_ID} headingId={STEP_SETTINGS_ID}>
        {settings.isError ? <ListState variant="error" title={t('settings.loadError', 'The steps and their people could not be loaded.')} onRetry={() => void settings.refetch()} /> : <ListState variant="loading" rows={3} />}
      </SettingsSection>
    );
  }
  return <Loaded saved={settings.data} title={title} />;
};

const Loaded: React.FC<{ saved: PaymentRequestSettings; title: string }> = ({ saved, title }) => {
  const { t } = useTranslation(['paymentRequestsSteps', 'paymentRequests', 'administration']);
  const nameOf: Record<PaymentRequestNamedStep, string> = { documents: t('paymentRequests:step.documents', 'Document check'), tax: t('paymentRequests:step.tax', 'Tax check'), finance: t('paymentRequests:step.finance', 'Finance approval') };
  const line = useRefusalLine();
  const mayChange = usePermission()('manage', 'paymentRequest');
  const profiles = useAssignableProfiles({ enabled: mayChange });
  const { saveSettings, saveStepPeople, refreshHolders } = usePaymentRequestMutations();
  const [switches, setSwitches] = useState<Partial<Record<SwitchKey, boolean>>>({});
  const [people, setPeople] = useState<Partial<Record<PaymentRequestNamedStep, PersonName[]>>>({});
  const [done, setDone] = useState<{ stuck: number } | null>(null);
  const [failed, setFailed] = useState<{ step: PaymentRequestNamedStep | 'settings'; text: string } | null>(null);

  const isOn = (key: SwitchKey) => switches[key] ?? saved[key];
  const peopleOf = (step: PaymentRequestNamedStep) => people[step] ?? saved.step_people[step];
  const changedSwitches = (Object.keys(switches) as SwitchKey[]).filter((key) => switches[key] !== saved[key]);
  const changedPeople = NAMED_STEPS.filter((step) => people[step] && !sameIds(people[step], saved.step_people[step]));
  const profileOf = (id: string) => profiles.data?.find((profile) => profile.id === id);
  const inactive = (id: string) => { const profile = profileOf(id); return Boolean(profile && profile.status !== 'active'); };
  // The same people as payment_request_person_may_hold (3231): a light account or a Billing Officer holds no step.
  const mayHold = (profile: { role: Role; built_in_role: string | null }) => APPROVER_ROLES.includes(profile.role) && !isLightRoleKey(profile.built_in_role) && profile.built_in_role !== 'billing_officer';
  const wrongRole = (id: string) => { const profile = profileOf(id); return Boolean(profile && profile.status === 'active' && !mayHold(profile)); };
  const asked = (step: PaymentRequestNamedStep) => step === 'finance' || isOn(step === 'documents' ? 'documents_check_on' : 'tax_check_on');
  const skipRefused = isOn('skip_project_approval') && !isOn('documents_check_on') && !isOn('tax_check_on');
  const blockedPerson = NAMED_STEPS.some((step) => asked(step) && peopleOf(step).some((person) => wrongRole(person.id)));
  const change = () => { setDone(null); setFailed(null); };

  const save = async () => {
    change();
    let at: PaymentRequestNamedStep | 'settings' = 'settings';
    try {
      let stuck: string[] = [];
      if (changedSwitches.length) await saveSettings.mutateAsync(Object.fromEntries(changedSwitches.map((key) => [INPUT_OF[key], isOn(key)])));
      for (const step of changedPeople) {
        at = step;
        stuck = (await saveStepPeople.mutateAsync({ step, userIds: idsOf(peopleOf(step)), expectedUserIds: idsOf(saved.step_people[step]) })).stuck_request_ids;
      }
      at = 'settings';
      // A list of people computes the holders with its own save. A switch alone does not.
      if (changedPeople.length === 0 && saved.enabled) stuck = (await refreshHolders.mutateAsync()).stuck_request_ids;
      setSwitches({});
      setPeople({});
      setDone({ stuck: stuck.length });
    } catch (error) {
      setFailed({ step: at, text: line(error) });
      throw error;
    }
  };
  useSettingsSaveEntry(mayChange ? {
    dirty: changedSwitches.length + changedPeople.length > 0, count: changedSwitches.length + changedPeople.length, invalid: skipRefused || blockedPerson,
    reset: () => { change(); setSwitches({}); setPeople({}); }, save,
  } : null);

  const onOff = (key: SwitchKey, label: string, describedBy: string, disabled = false) => (
    <div className={cn('flex min-h-5 items-center gap-2.5 max-sm:min-h-11', disabled && 'text-muted-foreground')}>
      <Switch checked={isOn(key)} disabled={!mayChange || disabled} label={label} describedBy={describedBy} onChange={(value) => { change(); setSwitches((held) => ({ ...held, [key]: value })); }} />
      <span className="text-control">{isOn(key) ? t('administration:setupWorkflows.on', 'On') : t('administration:setupWorkflows.off', 'Off')}</span>
      <SettingsChangedMark changed={changedSwitches.includes(key)} />
    </div>
  );
  const helpOf: Record<PaymentRequestNamedStep, string> = {
    documents: t('settings.documentsHelp', 'Checks that the required documents are complete. When three-way match is on, also enters the invoice lines.'),
    tax: t('settings.taxHelp', 'Chooses the withheld tax and its amount.'),
    finance: t('settings.financeHelp', 'Approves and creates the invoice. The requester and the person who pays may not approve the same request.'),
  };
  const skip = t('settings.skip', 'Skip project approval');
  const fast = t('fast.label', 'Fast track');

  return (
    <SettingsSection title={title} id={STEP_SETTINGS_ID} headingId={STEP_SETTINGS_ID} description={t('settings.description', 'Who checks and approves. Only an Admin, Executive, Project Manager or Finance member can be chosen.')}
      notice={!mayChange ? <SettingsReadOnlyNotice>{t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice> : done && (
        <>
          <Note icon="check" title={t('settings.savedTitle', 'Saved')}>{t('settings.saved', 'The holders of waiting steps were computed again.')}</Note>
          {done.stuck > 0 && <Note tone="warning" title={t('settings.stuckTitle', { count: done.stuck, defaultValue_one: '{{count}} request waits without a holder', defaultValue_other: '{{count}} requests wait without a holder' })}>{t('settings.stuck', 'Add another person. These requests open again for the new person.')}</Note>}
          <p className="text-control text-muted-foreground">{t('settings.decisionsStay', 'Decisions already taken do not change.')}</p>
        </>)}>
      {NAMED_STEPS.map((step) => {
        const wrong = peopleOf(step).filter((person) => wrongRole(person.id));
        return (
          <div key={step} data-testid={`step-setting-${step}`}>
            <SettingRow label={nameOf[step]} help={<span id={`step-help-${step}`}>{helpOf[step]}</span>}>
              {step !== 'finance' && onOff(step === 'documents' ? 'documents_check_on' : 'tax_check_on', nameOf[step], `step-help-${step}`)}
              {asked(step) && (
                <>
                  <People step={nameOf[step]} id={`step-person-${step}`} people={peopleOf(step)} mayChange={mayChange} inactive={inactive} wrong={wrongRole} changed={changedPeople.includes(step)}
                    candidates={(profiles.data ?? []).filter((profile) => profile.status === 'active' && mayHold(profile) && !peopleOf(step).some((person) => person.id === profile.id))
                      .map((profile) => ({ id: profile.id, name: profile.full_name ?? '' })).sort((a, b) => a.name.localeCompare(b.name))}
                    status={profiles.isError ? 'error' : profiles.data ? undefined : 'loading'} onRetry={() => void profiles.refetch()}
                    onChange={(next) => { change(); setPeople((held) => ({ ...held, [step]: next })); }} />
                  <p className="text-control text-muted-foreground">{t('settings.nobody', 'With nobody chosen, every Finance user holds this step.')}</p>
                </>)}
              {asked(step) && wrong.map((person) => (
                <Note key={person.id} tone="error" title={t('settings.cannotHoldTitle', '{{name}} cannot hold this step', { name: person.name })}>
                  {t('settings.cannotHold', 'Their role is not Admin, Executive, Project Manager or Finance. Remove them from the list.')}
                </Note>))}
              {failed?.step === step && <Note tone="error" title={t('settings.notSaved', 'Not saved')}>{failed.text}</Note>}
            </SettingRow>
          </div>);
      })}
      <div data-testid="step-setting-skip">
        <SettingRow label={skip} help={<span id="step-help-skip">{t('settings.skipHelp', 'Skipped when the order is approved and the received value covers the amount of the request.')}</span>}>
          {onOff('skip_project_approval', skip, 'step-help-skip')}
          {skipRefused ? <Note tone="error" title={t('settings.skipRefusedTitle', 'Cannot be saved yet')}>{t('settings.skipRefused', 'Skipping the project approval needs one of the checks. Turn on the document check or the tax check first.')}</Note>
            : <p className="text-control text-muted-foreground">{t('settings.skipNote', 'Computed from recorded receipt lines. Without receipt lines, the project approval is not skipped.')}</p>}
        </SettingRow>
      </div>
      <div data-testid="step-setting-fast">
        <SettingRow label={fast} help={<span id="step-help-fast">{t('settings.fastHelp', 'One Executive or Finance approver checks, then Finance pays. The requester chooses it with a reason.')}</span>}>
          {onOff('fast_track_enabled', fast, 'step-help-fast', saved.erp_owned)}
          {saved.erp_owned && <Note icon="lock" title={t('settings.erpTitle', 'Not available for your ERP')}>{t('settings.erp', 'Payments from the ERP do not pass the limits of the fast track.')}</Note>}
          {failed?.step === 'settings' && <Note tone="error" title={t('settings.notSaved', 'Not saved')}>{failed.text}</Note>}
        </SettingRow>
      </div>
    </SettingsSection>
  );
};

/** The people of one step as removable names, and the field that adds one. */
const People: React.FC<{
  step: string; id: string; people: readonly PersonName[]; candidates: readonly PersonName[]; mayChange: boolean; inactive: (id: string) => boolean; wrong: (id: string) => boolean;
  changed: boolean; status: 'loading' | 'error' | undefined; onRetry: () => void; onChange: (next: PersonName[]) => void;
}> = ({ step, id, people, candidates, mayChange, inactive, wrong, changed, status, onRetry, onChange }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (adding) document.getElementById(id)?.focus(); }, [adding, id]);
  const add = t('settings.add', 'Add a person');
  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      {people.map((person) => {
        const off = inactive(person.id);
        return (
          <span key={person.id} className={cn('inline-flex min-h-[var(--control-height)] max-w-full items-center gap-2 rounded-md px-3 text-control font-medium max-sm:min-h-11', off || wrong(person.id) ? 'bg-status-danger-surface text-destructive-text' : 'bg-secondary text-foreground')}>
            <span className="min-w-0 break-words">{person.name}</span>
            {off && <span className="text-label">{t('settings.inactive', 'Inactive')}</span>}
            {mayChange && <button type="button" aria-label={t('settings.remove', 'Remove {{name}}, {{step}}', { name: person.name, step })} onClick={() => onChange(people.filter((other) => other.id !== person.id))}
              className="touch-target touch-target-overlay -mr-1 grid size-5 shrink-0 place-items-center rounded-sm text-muted-foreground hover:text-foreground"><Icon name="x" aria-hidden className="size-4" /></button>}
          </span>);
      })}
      {mayChange && (adding
        ? <div className="w-64 max-w-full"><Combobox id={id} label={add} hideLabel value={null} noun={t('settings.person', 'person')} nounPlural={t('settings.people', 'people')} statusOverride={status} onRetry={onRetry}
            loadOptions={async () => candidates.map((person) => ({ value: person.id, label: person.name }))}
            onChange={(value) => { const person = candidates.find((other) => other.id === value); setAdding(false); if (person) onChange([...people, person]); }} /></div>
        : <Button variant="outline" aria-label={`${add}, ${step}`} onClick={() => setAdding(true)}><Icon name="plus" aria-hidden />{add}</Button>)}
      <SettingsChangedMark changed={changed} />
    </div>
  );
};
