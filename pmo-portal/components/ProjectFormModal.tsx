import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';
import { useProjectClassificationOptions } from '@/src/hooks/useProjectClassificationOptions';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { personLabel, personSearchTerms } from '@/src/lib/personLabel';
import { withDefaultProjectManager } from '@/src/lib/projectManagerDefault.mjs';
import type { ProjectClassification } from '@/src/lib/projectClassification';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { TaxRateFields } from '@/src/components/blocks/TaxRateFields';
import { useStandaloneTaxFields } from '@/src/hooks/useStandaloneTaxFields';
import { initials } from '@/src/lib/initials';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { AuthContext } from '@/src/auth/AuthContext';
import { projectStatusGroup } from '@/src/lib/db/projectTransitions';
import { can, projectPeopleRights } from '@/src/auth/policy';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useTranslation } from 'react-i18next';
import { useProjectStatusLabel } from '@/src/hooks/useProjectStatusLabel';
import type { TFunction } from 'i18next';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { NumberField } from '@/src/components/ui';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { CreateShell } from '@/src/components/templates/CreateShell';
import { Card, CardPad } from '@/src/components/blocks/Card';
import { FormSection, FormGrid, FormBar, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { useStaleSaveError } from '@/src/components/blocks/form/staleSave';
import { isStaleRefusal } from '@/src/lib/staleRefusal';
import { TextArea, TextField, SelectField, Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { CurrencyAmountField } from '@/src/components/blocks/fields/CurrencyAmountField';
import { useClientCompanies, useProjectManagers } from '@/src/hooks/useProjects';
import { hasLeft, offerablePeople } from '@/src/lib/assignablePeople';
import { useProjectNumberProposal } from '@/src/hooks/useProjectNumberProposal';
import { useCompanyOptions } from '@/src/hooks/useCompanies';
import {
  currencySymbol,
  formatMoneyInputValue,
  moneyInputErrorKind,
  numberSymbols,
  parseMoneyInput,
  parseMoneyInputAtScale,
  formatIsoDay,
} from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { CONTRACT_TAX_REQUIRED_HINT } from '@/src/lib/taxTreatment';
import { useOrgTaxDefault, useTaxTreatmentPreselect } from '@/src/hooks/useOrgTaxDefault';
import { useTaxTreatmentOptions } from '@/src/hooks/useTaxTreatmentOptions';
import { effectiveCurrency, useGoverningCurrency } from '@/src/hooks/useGoverningCurrency';
import { AWARD_TYPES, BIDDING_ENTITIES, CLASSIFICATION_MAX_LENGTH, classificationValueOptions } from '@/src/lib/projectClassification';
import {
  PROJECT_ORIGINATION_STATUSES,
  RECORDED_WON_STATUSES,
  type CreateProjectInput,
  type ProjectHeaderInput,
  type ProjectStatus,
} from '@/src/lib/db/projects';
import { DateField } from '@/src/components/blocks/fields';

// ---------------------------------------------------------------------------
// ProjectFormModal — the New-deal create form AND the edit-header form
// (crud-components §9.1, §3; mockup crud-project-form.html §A). One reusable
// EntityFormModal:
//   • mode="create"      → name + client (Combobox FK) + PM (Combobox FK) +
//                          origination stage (Leads / Internal Project ONLY —
//                          on-hand is reached only via the win-transition) +
//                          estimated contract value + customer code + dates.
//   • mode="editHeader"  → name + code + client + PM + dates. NO contract_value
//                          (SoD-gated → the InlineEditField on the detail header),
//                          NO status (the lifecycle control / win-transition owns it).
// Strictly DESIGN.md-tokened (it composes the shipped form primitives only).
// ---------------------------------------------------------------------------

const NewClientCompany = lazyWithPreload(() => import('./NewClientCompany'));

/** A two-letter avatar for a combobox option (client / PM chips). */
const initialsOf = (name: string): string => initials(name, { style: 'tile' });

/** Pre-filled values when editing an existing project header. */
export interface ProjectFormInitial extends ProjectClassification {
  id: string;
  name: string;
  short_name?: string | null;
  code: string | null;
  client_id: string | null;
  project_manager_id: string | null;
  /** DD-R1125-15: the deputy reads this project's money as its manager does. */
  deputy_manager_id?: string | null;
  clientName?: string | null;
  /** The end customer (#758) — nullable like the client; `endClientName` seeds the chip label. */
  end_client_id?: string | null;
  endClientName?: string | null;
  pmName?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  /** The stage, when the host knows it: a delivery project's form says where its value and quantities are changed. */
  status?: ProjectStatus;
  /** #1275: when the host supplies it (even null) the header form shows and writes the default receipt article. */
  receipt_withholding_article?: 'pph23' | 'pph4_2' | null;
}

/** The third starting point. Not a project status: the saved status is `firstStatus`. */
const WON = 'won';
/** The database's refusals of the contract facts (3047), and the field each one names. */
const WON_REFUSALS: Record<string, 'contractRef' | 'contractDate'> = { PW001: 'contractRef', PW002: 'contractDate', PW003: 'contractDate' };

interface FormValues {
  receiptWithholdingArticle: string;
  serviceLine: string;
  sector: string;
  location: string;
  awardType: string;
  biddingEntity: string;
  name: string;
  shortName: string;
  code: string;
  pmoProjectNumber: string;
  clientId: string | null;
  endClientId: string | null;
  pmId: string | null;
  deputyId: string | null;
  /** An origination stage, or `won`: a contract signed before the organisation used PMO (#3708). */
  status: ProjectStatus | typeof WON;
  firstStatus: ProjectStatus;
  contractRef: string;
  contractDate: string;
  value: string;
  /** #1794: null keeps the organisation currency; '' means another one is being chosen. */
  currency: string | null;
  /**
   * #513: the basis the estimated value is stated on. ⛔ Starts EMPTY and gets no default — a
   * defaulted marker is a WRONG value indistinguishable from a deliberate one, which is the defect
   * migration 0197 exists to remove. Required only when the value is non-zero (see
   * `needsTaxBasis`): a project originated at 0 states nothing and is asked nothing, exactly as the
   * DB CHECK is written.
   */
  taxTreatment: string;
  taxAmount: string;
  startDate: string;
  endDate: string;
}

/**
 * Does an entered estimated value oblige the user to state its tax basis? Mirrors 0197's
 * `check (contract_value = 0 or (tax_treatment is not null and tax_amount is not null))` — blank
 * and 0 are exempt, everything else is not. Unparseable input is NOT treated as needing a basis:
 * `moneyError` already blocks the submit with a format error, and demanding a tax treatment on top
 * of "that isn't a number" is noise.
 */
function needsTaxBasis(valueRaw: string): boolean {
  const n = parseMoneyInput(valueRaw);
  return n !== null && n > 0;
}

/**
 * "Estimated value" is OPTIONAL (a pre-win estimate may be unset). Blank → valid (unset).
 * Non-blank must parse (via the same locale-aware scale-2 parser used to persist — Wave 3 input
 * integrity) to a finite, non-negative number; otherwise an inline error blocks the submit.
 *
 * #684 AC-PLC-010/FR-PLC-010: a value that fails to parse AT ALL (wrong separators for the
 * viewer's convention — `1,234.56` under `id-ID`, or a pasted `1234567.89` whose grouping matches
 * neither convention) is a FORMAT mistake, not a precision one — it is told apart from a value
 * that parses correctly but carries more fractional digits than the target column can store, and
 * each gets its own message naming what actually went wrong.
 */
function moneyError(raw: string, t: TFunction, locale = getNumberLocale()): string | undefined {
  if (!raw.trim()) return undefined; // optional — blank is fine
  const n = parseMoneyInputAtScale(raw, 2, locale);
  if (n !== null && n >= 0) return undefined;
  if (moneyInputErrorKind(raw, 2, locale) === 'format') {
    const { decimal, group } = numberSymbols(locale);
    return t('projectForm.value.formatError', {
      defaultValue: 'Use "{{group}}" to group thousands and "{{decimal}}" for decimals (for example {{example}}).',
      group,
      decimal,
      example: formatMoneyInputValue(1234.56, locale),
    });
  }
  return t('projectDetail.header.invalidContractValue', 'Enter a valid non-negative amount with no more than 2 decimal places.');
}

const futureDateError = (t: TFunction, today: string) => t('dateField.afterMax', { defaultValue: 'Choose a date on or before {{date}}', date: formatIsoDay(today) });

const makeValidate =
  (t: TFunction, today: string) =>
  (v: FormValues): Partial<Record<keyof FormValues, string>> => {
    const errors: Partial<Record<keyof FormValues, string>> = {};
    if (!v.name.trim()) errors.name = t('projectForm.name.required', 'Project name is required.');
    if (!v.clientId) errors.clientId = t('projectForm.client.required', 'Select a client company.');
    if (v.startDate && v.endDate && v.endDate < v.startDate) {
      errors.endDate = t('projects:projectForm.endDateBeforeStart', 'Expected end date must be on or after the start date.');
    }
    if (v.status === WON) {
      if (!v.contractRef.trim()) errors.contractRef = t('projectDetail.pipeline.refRequired', 'Customer contract reference is required');
      if (!v.contractDate) errors.contractDate = t('projectDetail.pipeline.dateRequired', 'Contract date is required');
      else if (v.contractDate > today) errors.contractDate = futureDateError(t, today);
    }
    const valueErr = moneyError(v.value, t);
    if (valueErr) errors.value = valueErr;
    if (v.location.trim().length > CLASSIFICATION_MAX_LENGTH) {
      errors.location = t('projectClassification.tooLong', 'Use {{max}} characters or fewer.', { max: CLASSIFICATION_MAX_LENGTH });
    }
    return errors;
  };

export interface ProjectFormModalProps {
  /** Omit (or 'create') for a new project; 'editHeader' to edit an existing project. */
  mode?: 'create' | 'editHeader';
  /** The project being edited (required for mode="editHeader"). */
  initial?: ProjectFormInitial;
  onClose: () => void;
  /** Create handler — receives the full CreateProjectInput (mode="create"). */
  onSubmit?: (input: CreateProjectInput) => Promise<void>;
  /** Edit-header handler — receives id + ProjectHeaderInput (mode="editHeader"). */
  /** `opened` is the project as the form opened it: only changed fields are written, and an older copy is refused (#3797). */
  onSave?: (id: string, input: ProjectHeaderInput, opened?: ProjectFormInitial) => Promise<void>;
  /** Return the reason to keep it on the form, beside the entries it is about; return nothing when the host shows it. */
  onError: (err: unknown) => string | void;
  /**
   * `page` renders the same form inline as a full page (the one-step create at `/projects/new`)
   * instead of a dialog; `onClose` is then the Cancel action and the host owns the unsaved guard.
   */
  variant?: 'modal' | 'page';
  /** The parent the page's back link names (`page` only); the link leaves through `onClose`. */
  backLabel?: string;
  /** The viewer's organisation lists leads in Sales Pipeline, so the stage field says where each kind of project appears. */
  leadsInPipeline?: boolean;
  /** Reports whether the form holds unsaved entries (host guards leaving). */
  onDirtyChange?: (dirty: boolean) => void;
}

const ProjectFormModal: React.FC<ProjectFormModalProps> = ({
  mode = 'create',
  initial,
  onClose,
  onSubmit,
  onSave,
  onError,
  variant = 'modal',
  backLabel,
  leadsInPipeline = false,
  onDirtyChange,
}) => {
  const classificationOptions = useProjectClassificationOptions();
  const isEdit = mode === 'editHeader';
  // The project as the form opened it, and the in-form notice for a refused older copy (#3797).
  const [opened] = useState(() => initial);
  const staleSaveError = useStaleSaveError(onClose);
  const [staleError, setStaleError] = useState<SubmitError | null>(null);
  const { t } = useTranslation(['common', 'projects', 'boardDrag']);
  const classificationRead = useHeldFailure(classificationOptions.isError, classificationOptions.isPending, { fetching: classificationOptions.isFetching });
  const classificationHelper = classificationRead.failed
    ? <span>{t('projectClassification.unavailable', 'Options could not be loaded.')}{' '}
      <Button type="button" size="sm" variant="ghost" aria-disabled={classificationRead.retrying || undefined}
        onClick={() => { if (!classificationRead.retrying) void classificationOptions.refetch(); }}>{t('ui.listState.retry', 'Retry')}</Button></span>
    : classificationRead.pending ? t('ui.listState.loading', 'Loading…') : undefined;
  const today = useOrgToday();
  const statusLabel = useProjectStatusLabel();
  const originationOptions = [
    ...PROJECT_ORIGINATION_STATUSES.map((s) => ({ value: s as string, label: statusLabel(s) })),
    { value: WON as string, label: t('projects:projectForm.stage.won', 'Already won') },
  ];
  const validate = useMemo(() => makeValidate(t, today), [t, today]);
  const taxOptions = useTaxTreatmentOptions();
  const { data: clients = [], isError: clientsError } = useClientCompanies();
  const { data: managers = [], isError: pmError } = useProjectManagers();
  // #758: the end customer can be ANY of the org's companies (not just Client-type), so it uses
  // the shared company-options cache, including every company type.
  const { data: allCompanies = [], isError: endCustomersError } = useCompanyOptions();

  useEffect(() => { if (!isEdit) safeTrack(() => trackJobStarted('ADM-3')); }, [isEdit]);
  const form = useEntityForm<FormValues>({
    initialValues: {
      receiptWithholdingArticle: initial?.receipt_withholding_article ?? '',
      serviceLine: initial?.service_line ?? '',
      sector: initial?.sector ?? '',
      location: initial?.location ?? '',
      awardType: initial?.award_type ?? '',
      biddingEntity: initial?.bidding_entity ?? '',
      name: initial?.name ?? '',
      shortName: initial?.short_name ?? '',
      code: initial?.code ?? '',
      pmoProjectNumber: '',
      clientId: initial?.client_id ?? null,
      endClientId: initial?.end_client_id ?? null,
      pmId: initial?.project_manager_id ?? null,
      deputyId: initial?.deputy_manager_id ?? null,
      status: 'Leads',
      firstStatus: 'Won, Pending KoM',
      contractRef: '',
      contractDate: '',
      value: '',
      currency: null,
      taxTreatment: '',
      taxAmount: '',
      startDate: initial?.start_date ?? '',
      endDate: initial?.end_date ?? '',
    },
    validate,
    idPrefix: 'project-form',
    // F8 (AC-IXD-FORM-F8): submit stays disabled until the required name + client
    // are present. The optional estimated value is NOT required — a bad value is a
    // format error caught on submit (focus moves to it), not a completeness gate.
    requiredFields: isEdit ? ['name', 'clientId'] : ['name', 'clientId', 'pmoProjectNumber'],
  });

  // The combobox tracks its own selected-label so the chip renders without a
  // separate fetch (seeded from initial for edit, then updated on selection).
  const [clientLabel, setClientLabel] = useState<string | null>(initial?.clientName ?? null);
  const numberProposal = useProjectNumberProposal(form.values.clientId, !isEdit);
  const appliedProposal = useRef<string | null>(null);
  const [numberConflict, setNumberConflict] = useState(false);
  const [shortNameConflict, setShortNameConflict] = useState(false);
  const [codeConflict, setCodeConflict] = useState<string | null>(null);
  /** The reason a create was refused; it stays until the next press. */
  const [refusal, setRefusal] = useState<string | null>(null);
  // Create is pressed from the bar at the foot of a long form, so the reason at the top is brought to the person.
  const refusalRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (refusal) refusalRef.current?.focus(); }, [refusal]);
  /** The contract fact the database refused, until that field changes. */
  const [refusedFact, setRefusedFact] = useState<{ field: 'contractRef' | 'contractDate'; value: string; message: string } | null>(null);
  useEffect(() => {
    if (!isEdit && numberProposal.status === 'success' && numberProposal.number !== appliedProposal.current) {
      form.setValue('pmoProjectNumber', numberProposal.number);
      appliedProposal.current = numberProposal.number;
    }
  }, [form, isEdit, numberProposal]);
  const [pmLabel, setPmLabel] = useState<string | null>(initial?.pmName ?? null);
  const auth = useContext(AuthContext);
  // Who may set the manager and the deputy here: the database decides (guard_project_people_fields); the form follows it.
  const people = projectPeopleRights(auth?.role ?? null, auth?.currentUser?.built_in_role, auth?.currentUser?.id,
    { existing: isEdit, managerId: isEdit ? initial?.project_manager_id : form.values.pmId });
  const [newCompanyField, setNewCompanyField] = useState<'client' | 'endCustomer' | null>(null);
  const canCreateCompany = !isEdit && can('create', 'company', { realRole: auth?.role ?? null });
  const [deputyLabel, setDeputyLabel] = useState<string | null>(null);
  // The deputy's name comes from the managers list until one is picked here.
  const deputyName = deputyLabel ?? managers.find((m) => m.id === form.values.deputyId)?.full_name ?? null;
  const [endClientLabel, setEndClientLabel] = useState<string | null>(initial?.endClientName ?? null);

  const nameField = form.fieldProps('name');
  const shortNameField = form.fieldProps('shortName');
  const codeField = form.fieldProps('code');
  const pmoNumberField = form.fieldProps('pmoProjectNumber');
  const statusField = form.fieldProps('status');
  const contractRefField = form.fieldProps('contractRef');
  const contractDateField = form.fieldProps('contractDate');
  const factError = (field: 'contractRef' | 'contractDate') =>
    form.errors[field] ?? (refusedFact?.field === field && refusedFact.value === form.values[field] ? refusedFact.message : undefined);
  const won = !isEdit && form.values.status === WON;
  // The database decides who states a won value alone (holds_won_value_authority); the policy mirrors it.
  const valueStandsAlone = can('editContractValue', 'project', { realRole: auth?.role ?? null, record: { status: 'Ongoing Project' } });
  const valueField = form.fieldProps('value');
  const taxTreatmentField = form.fieldProps('taxTreatment');
  const taxAmountField = form.fieldProps('taxAmount');

  // #513: the ONE predicate — Create stays disabled AND `handleSubmit` refuses while a non-zero
  // value has no stated basis, so the button state and the guard can never disagree. Never applies
  // in editHeader mode: that form does not write `contract_value` at all (SoD → the detail-header
  // RPC), so it has no basis to state.
  const taxRequired = !isEdit && needsTaxBasis(form.values.value);

  // OD-TAX-1 (#548): the org's `default_tax_treatment` PRE-SELECTS this control on a NEW project, so
  // an org that quotes exclusive every day is not re-asked the same question daily and the uncommon
  // basis stays a visible choice rather than a silent one. It seeds an EMPTY control once and never
  // overwrites an answer (`useTaxTreatmentPreselect`), and it seeds nothing at all when the org row
  // cannot be read — so the #513 submit guard below still blocks rather than passing a marker
  // nobody chose. ⛔ Never in `editHeader` mode: that form writes no `contract_value`, so there is
  // no new figure for a default to describe, and pre-selecting there would put the CURRENT org
  // setting on an OLD row's basis — the read-time inference OD-TAX-1 forbids outright.
  const orgTaxDefault = useOrgTaxDefault();
  // #694, #1794: a new project takes the org's currency (migration 0187) unless another is chosen; the adornment follows it.
  const governing = useGoverningCurrency({ enabled: !isEdit });
  const currency = effectiveCurrency(governing, form.values.currency);
  const moneyPrefix = currency ? currencySymbol(currency) : undefined;
  // An open choice, or a value whose currency is not known, cannot be saved.
  const currencyMissing = !isEdit && currency === null && (form.values.currency !== null || taxRequired);
  const currencyText = {
    loading: t('projects:projectForm.currency.loading', 'Loading the currency. You can enter the value; saving waits.'),
    unavailable: t('projects:projectForm.currency.unavailable', 'The currency could not be loaded. Your value is kept.'),
    retry: t('projects:projectForm.currency.retry', 'Try again'),
    other: t('projects:projectForm.currency.other', 'Use another currency'),
    choose: t('projects:projectForm.currency.choose', 'Choose a currency…'),
    back: t('projects:projectForm.currency.back', 'Use the organisation currency'),
    otherLabel: t('projects:projectForm.currency.label', 'Currency'),
  };
  useTaxTreatmentPreselect(
    orgTaxDefault,
    form.values.taxTreatment,
    (v) => form.setValue('taxTreatment', v),
    !isEdit,
  );
  const taxFields = useStandaloneTaxFields(form.values.value, form.values.taxTreatment, form.values.taxAmount, (v) => form.setValue('taxAmount', v));
  const parsedTax = taxFields.facts;
  const taxIncomplete = taxRequired && parsedTax === null;
  const startField = form.fieldProps('startDate');
  const endField = form.fieldProps('endDate');

  const chooseClient = (id: string, label: string) => {
    if (form.values.clientId !== id) {
      form.setValue('pmoProjectNumber', '');
      appliedProposal.current = null;
      setNumberConflict(false);
    }
    form.setValue('clientId', id);
    setClientLabel(label);
  };

  const loadClients = async (): Promise<ComboboxOption[]> => {
    if (clientsError) throw new Error('client load failed');
    return clients.map((c) => ({
      value: c.id,
      label: companyDisplayName(c),
      sub: c.short_name ? c.name : t('companies.type.client', 'Client'),
      initials: initialsOf(companyDisplayName(c)),
    }));
  };

  // #3404: the PM and deputy pickers never offer a person who has left; one already named on the
  // project stays in their list (and on the chip) marked Inactive, so the assignment never disappears.
  const inactiveLabel = t('projects:projectForm.inactive', 'Inactive');
  const managerOption = (m: (typeof managers)[number]): ComboboxOption => ({
    value: m.id,
    label: personLabel(m),
    searchTerms: personSearchTerms(m),
    initials: initialsOf(personLabel(m)),
    ...(hasLeft(m) ? { sub: inactiveLabel } : {}),
  });
  const currentManagerId = form.values.pmId;
  const currentManager = managers.find((m) => m.id === currentManagerId) ?? null;
  const currentManagerLabel = pmLabel?.trim() || (currentManager && personLabel(currentManager));
  const currentDeputy = managers.find((m) => m.id === form.values.deputyId) ?? null;

  const loadManagers = async (): Promise<ComboboxOption[]> => {
    if (pmError) throw new Error('pm load failed');
    // #3404: a person who has left is never offered, but one already named on this project stays visible, marked inactive.
    return offerablePeople(managers, currentManagerId).map((m) => managerOption(m));
  };

  const loadDeputies = async (): Promise<ComboboxOption[]> => {
    if (pmError) throw new Error('pm load failed');
    return offerablePeople(managers, form.values.deputyId).map((m) => managerOption(m));
  };

  const loadEndCustomers = async (): Promise<ComboboxOption[]> => {
    if (endCustomersError) throw new Error('end customer load failed');
    return allCompanies.map((c) => ({
      value: c.id,
      label: companyDisplayName(c),
      sub: c.short_name ? c.name : t(`companies.type.${c.type.toLowerCase()}`, c.type),
      initials: initialsOf(companyDisplayName(c)),
    }));
  };

  // The error summary anchors the name field (a stable id); the client error renders
  // inline on the Combobox (its trigger id is component-generated). Both fields still
  // show their own inline role="alert" message — the summary is the focus-management
  // affordance for the first focusable field with a known id.
  // F8 (AC-IXD-FORM-F8): the value (estimated contract) field can carry a FORMAT
  // error (non-blank but unparseable) — it is anchored here so a still-invalid
  // submit moves focus to it (the completeness gate cannot block a non-blank field).
  const shortNameDuplicate = t('projects:shortName.duplicate', 'Another project already uses this short name');
  const codeDuplicate = codeConflict
    ? t('projects:projectForm.clientCode.duplicate', 'Another project already uses the Client Project Code {{code}}. Enter a different code.', { code: codeConflict })
    : undefined;
  const onCodeChange = (value: string) => {
    codeField.onChange(value);
    setCodeConflict(null);
  };
  const errorSummary = [
    form.errors.name ? { fieldId: nameField.id, message: form.errors.name } : null,
    form.errors.clientId ? { fieldId: nameField.id, message: form.errors.clientId } : null,
    form.errors.endDate ? { fieldId: endField.id, message: form.errors.endDate } : null,
    factError('contractRef') ? { fieldId: contractRefField.id, message: factError('contractRef') as string } : null,
    factError('contractDate') ? { fieldId: contractDateField.id, message: factError('contractDate') as string } : null,
    form.errors.value ? { fieldId: valueField.id, message: form.errors.value } : null,
    shortNameConflict ? { fieldId: shortNameField.id, message: shortNameDuplicate } : null,
    codeDuplicate ? { fieldId: codeField.id, message: codeDuplicate } : null,
    numberConflict ? { fieldId: pmoNumberField.id, message: t('projectForm.projectNumber.duplicate', 'That PMO Project Number is already in use. Choose another number.') } : null,
  ].filter((x): x is { fieldId: string; message: string } => x != null);

  // Typed entries only: the org tax default and the proposed project number are seeded, not entered,
  // so a pristine page must not count as dirty (it would ask before leaving an empty form).
  const v = form.values;
  const hasEntries = v.status !== 'Leads' || v.currency !== null || [
    v.name, v.shortName, v.code, v.clientId, v.endClientId, v.pmId, v.value, v.startDate, v.endDate,
    v.serviceLine, v.sector, v.location, v.awardType, v.biddingEntity,
  ].some(Boolean);
  useEffect(() => {
    onDirtyChange?.(hasEntries);
  }, [hasEntries, onDirtyChange]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRefusal(null);
    setStaleError(null);
    void form.handleSubmit(async (values) => {
      try {
        const classification = {
          service_line: values.serviceLine.trim() || null,
          sector: values.sector.trim() || null,
          location: values.location.trim() || null,
          award_type: values.awardType || null,
          bidding_entity: values.biddingEntity || null,
        };
        if (isEdit && initial && onSave) {
          const input: ProjectHeaderInput = {
            ...classification,
            name: values.name.trim(),
            short_name: values.shortName.trim() || null,
            code: values.code.trim() || null,
            client_id: values.clientId,
            end_client_id: values.endClientId,
            project_manager_id: values.pmId,
            ...(values.deputyId !== (initial.deputy_manager_id ?? null) ? { deputy_manager_id: values.deputyId } : {}),
            start_date: values.startDate || null,
            end_date: values.endDate || null,
            ...(initial.receipt_withholding_article !== undefined
              ? { receipt_withholding_article: values.receiptWithholdingArticle === 'pph23' || values.receiptWithholdingArticle === 'pph4_2' ? values.receiptWithholdingArticle : null }
              : {}),
          };
          await onSave(initial.id, input, opened);
        } else if (onSubmit) {
          if (numberProposal.status !== 'success' || !values.pmoProjectNumber.trim()) return;
          const base = withDefaultProjectManager({
            ...classification,
            name: values.name.trim(),
            short_name: values.shortName.trim() || null,
            code: values.code.trim() || null,
            pmo_project_number: values.pmoProjectNumber.trim(),
            ...(values.status === WON
              ? { status: values.firstStatus, won: { customer_contract_ref: values.contractRef.trim(), contract_date: values.contractDate } }
              : { status: values.status }),
            client_id: values.clientId,
            end_client_id: values.endClientId,
            project_manager_id: values.pmId,
            ...(values.deputyId && people.deputy ? { deputy_manager_id: values.deputyId } : {}),
            start_date: values.startDate || null,
            end_date: values.endDate || null,
            ...(values.currency ? { currency: values.currency } : {}),
          }, auth?.currentUser);
          const contractValue = parseMoneyInputAtScale(values.value, 2) ?? 0;
          // #513: the basis travels WITH the value or the value is 0. `CreateProjectInput` is a
          // union on exactly this rule, so the branch below is not defensive style — it is the only
          // shape that compiles, and a non-zero value with no basis cannot be built here.
          let input: CreateProjectInput;
          if (contractValue > 0) {
            const tax = taxFields.facts;
            // Unreachable through the UI (Create is disabled, and this shares `parseTaxFacts` with
            // the predicate that disables it) — but a bare `return` would make a future regression a
            // DEAD BUTTON with no message. Unreachable code that fails loudly costs nothing.
            if (!tax) {
              throw new Error(
                'a contract value cannot be created without its tax treatment — the submit guard and '
                + 'this check share one predicate, so reaching here means they have diverged',
              );
            }
            input = {
              ...base,
              contract_value: contractValue,
              tax_treatment: tax.taxTreatment,
              tax_amount: tax.taxAmount,
              tax_rate: tax.taxRate, tax_base_numerator: tax.taxBaseNumerator, tax_base_denominator: tax.taxBaseDenominator,
            };
          } else {
            input = { ...base, contract_value: 0 };
          }
          await onSubmit(input);
          safeTrack(() => trackJobDone('ADM-3'));
        }
      } catch (err) {
        const failure = err as { code?: string; message?: string };
        if (failure.code === '23505' && failure.message?.includes('projects_org_short_name_uidx')) {
          setShortNameConflict(true);
        } else if (failure.code === '23505' && failure.message?.includes('projects_org_id_code_key')) {
          setCodeConflict(values.code.trim());
        } else if (failure.code === '23505' && (!failure.message || failure.message.includes('pmo_project_number'))) {
          setNumberConflict(true);
        }
        const reason = onError(err);
        setRefusal(reason ?? null);
        if (isStaleRefusal(err)) setStaleError(staleSaveError(err, { headline: '' }));
        const fact = failure.code ? WON_REFUSALS[failure.code] : undefined;
        if (fact && reason) setRefusedFact({ field: fact, value: values[fact], message: reason });
      }
    });
  };

  /* #513: asked ONLY once a non-zero value is entered — a project originated at 0
     states nothing and is asked nothing (migration 0197's conditional CHECK). No
     pre-selected treatment: the select starts empty and Create stays disabled, with
     the hint below saying why. Options/placeholder/parse are single-sourced in
     src/lib/taxTreatment.ts, shared with the vendor-invoice forms. */
  const taxBasis = taxRequired && (
    <>
      <div className="col-span-full"><TaxRateFields fields={taxFields} /></div>
      <SelectField
        id={taxTreatmentField.id}
        label={t('projectDetail.header.taxTreatment', 'Tax treatment')}
        required
        value={taxTreatmentField.value}
        onChange={taxTreatmentField.onChange}
        placeholder={taxOptions.placeholder}
        options={taxOptions.options}
        data-testid="project-tax-treatment"
      />
      <NumberField
        id={taxAmountField.id}
        label={t('projectDetail.header.taxAmount', 'Tax amount')}
        required
        prefix={moneyPrefix}
        value={taxAmountField.value}
        readOnly={taxFields.hasRate}
        onChange={taxAmountField.onChange}
        onBlur={taxAmountField.onBlur}
        localeAware
        placeholder="0"
        data-testid="project-tax-amount"
      />
      {parsedTax?.taxRate === null && (
        <p role="status" className="col-span-full text-sm text-muted-foreground">
          {t('projects:workOrderRateHint', 'Work orders need a nominal tax rate. Enter 0 for a zero rate. If you leave the rate blank, you must set it on the project before creating a work order.')}
        </p>
      )}
      {taxIncomplete && (
        <p
          data-testid="project-tax-required-hint"
          className="col-span-full text-sm text-muted-foreground"
        >
          {t('projectForm.taxRequiredHint', CONTRACT_TAX_REQUIRED_HINT)}
        </p>
      )}
    </>
  );

  const amountField = (label: string, helper?: string) => (
    <div className="min-w-0 space-y-2">
      <CurrencyAmountField
        id={valueField.id}
        label={label}
        governing={governing}
        chosen={form.values.currency}
        onChoose={(code) => form.setValue('currency', code)}
        text={currencyText}
        formatUnit={currencySymbol}
        value={valueField.value}
        onChange={valueField.onChange}
        onBlur={valueField.onBlur}
        error={valueField.error}
        helper={helper}
        placeholder="0"
      />
    </div>
  );

  const fields = (
    <>
      <FormSection legend={t('projectForm.section.project', 'Project')}>
        <FormGrid>
          <TextArea
            id={nameField.id}
            label={t('projectForm.name.label', 'Project name')}
            required
            rows={2}
            value={nameField.value}
            // #1339: the contractual name is long, so the field wraps instead of hiding its head
            // behind a single-line scroll. A newline is a line break in the FIELD, never in the
            // stored name — pasted multi-line text is flattened back to one line here.
            onChange={(value) => nameField.onChange(value.replace(/\s*[\r\n]+\s*/g, ' '))}
            onBlur={nameField.onBlur}
            error={nameField.error}
            placeholder={t('projectForm.name.placeholder', 'e.g. Harborside Terminal: Civil Works')}
            fullWidth
          />

          <TextField
            id={shortNameField.id}
            label={t('projects:shortName.label', 'Short name')}
            value={shortNameField.value}
            onChange={(value) => {
              shortNameField.onChange(value);
              setShortNameConflict(false);
            }}
            onBlur={shortNameField.onBlur}
            error={shortNameConflict ? shortNameDuplicate : undefined}
          />

          <div className="min-w-0">
          <Combobox searchSurface="company-picker" module="projects"
            label={t('projectForm.client.label', 'Client company')}
            required
            value={form.values.clientId}
            selectedOption={
              form.values.clientId && clientLabel
                ? { value: form.values.clientId, label: clientLabel, initials: initialsOf(clientLabel) }
                : null
            }
            onChange={(v, opt) => chooseClient(v, opt.label)}
            loadOptions={loadClients}
            placeholder={t('projectForm.client.placeholder', 'Select a company…')}
            searchPlaceholder={t('projectForm.client.search', 'Search companies…')}
            noun={t('projectForm.client.noun', 'company')}
            nounPlural={t('projects:projectForm.client.nounPlural', 'companies')}
            error={form.errors.clientId}
          />
          {canCreateCompany && (
            <Button type="button" variant="ghost" size="sm" className="touch-target mt-1" onClick={() => setNewCompanyField('client')}>
              <Icon name="plus" />{t('projects:projectForm.client.new', 'New company')}
            </Button>
          )}
          </div>

          {/* #758: optional end customer (the company the work is ultimately for). NOT required;
              lists the org's companies; clearable back to null. Sits directly after Client. */}
          <div className="min-w-0">
          <Combobox searchSurface="company-picker" module="projects"
            label={t('projectForm.endCustomer.label', 'End customer')}
            helper={t('projects:projectForm.endCustomer.helper', 'Optional. The company the work is finally for; leave empty when it is the client.')}
            value={form.values.endClientId}
            selectedOption={
              form.values.endClientId && endClientLabel
                ? { value: form.values.endClientId, label: endClientLabel, initials: initialsOf(endClientLabel) }
                : null
            }
            onChange={(v, opt) => {
              form.setValue('endClientId', v);
              setEndClientLabel(opt.label);
            }}
            onClear={() => {
              form.setValue('endClientId', null);
              setEndClientLabel(null);
            }}
            clearable
            loadOptions={loadEndCustomers}
            placeholder={t('projectForm.endCustomer.placeholder', 'Select a company…')}
            searchPlaceholder={t('projectForm.endCustomer.search', 'Search companies…')}
            noun={t('projectForm.endCustomer.noun', 'company')}
            nounPlural={t('projects:projectForm.endCustomer.nounPlural', 'companies')}
          />
          {/* #3709: the same New company affordance the client field has, filling THIS field. The
              dialog knows which field opened it, so a company created here becomes the end
              customer and the client stays as it was. The aria-label keeps the two same-labelled
              buttons distinguishable (the visible label names the action, the label names the field). */}
          {canCreateCompany && (
            <Button type="button" variant="ghost" size="sm" className="touch-target mt-1" onClick={() => setNewCompanyField('endCustomer')}
              aria-label={t('projects:projectForm.endCustomer.newAria', 'New company for the end customer')}>
              <Icon name="plus" />{t('projects:projectForm.endCustomer.new', 'New company')}
            </Button>
          )}
          </div>

          {people.manager && <Combobox searchSurface="person-picker" module="projects"
            label={t('projectForm.pm.label', 'Project manager')}
            value={form.values.pmId}
            selectedOption={
              form.values.pmId && currentManagerLabel
                ? { value: form.values.pmId, label: currentManagerLabel, initials: initialsOf(currentManagerLabel), ...(currentManager && hasLeft(currentManager) ? { sub: inactiveLabel } : {}) }
                : null
            }
            onChange={(v, opt) => {
              form.setValue('pmId', v);
              setPmLabel(opt.label);
            }}
            loadOptions={loadManagers}
            placeholder={t('projectForm.pm.placeholder', 'Assign a PM…')}
            noun={t('projectForm.pm.noun', 'manager')}
          />}

          {people.deputy && <Combobox searchSurface="person-picker" module="projects"
            label={t('projects:projectForm.deputy.label', 'Deputy manager')}
            value={form.values.deputyId}
            selectedOption={
              form.values.deputyId && deputyName
                ? { value: form.values.deputyId, label: deputyName, initials: initialsOf(deputyName), ...(currentDeputy && hasLeft(currentDeputy) ? { sub: inactiveLabel } : {}) }
                : null
            }
            onChange={(v, opt) => {
              form.setValue('deputyId', v);
              setDeputyLabel(opt.label);
            }}
            loadOptions={loadDeputies}
            placeholder={t('projects:projectForm.deputy.placeholder', 'Assign a deputy…')}
            noun={t('projects:projectForm.deputy.noun', 'deputy')}
          />}

          {isEdit ? (
            <TextField
              id={codeField.id}
              label={t('projectForm.clientCode.label', 'Client Project Code')}
              value={codeField.value}
              onChange={onCodeChange}
              onBlur={codeField.onBlur}
              error={codeDuplicate}
              helper={t('projects:projectForm.clientCode.helper', 'Optional code your organization uses for this client project.')}
              code
            />
          ) : (
            <>
              <TextField
                id={pmoNumberField.id}
                label={t('projectForm.projectNumber.label', 'PMO Project Number')}
                required
                value={pmoNumberField.value}
                onChange={(value) => {
                  pmoNumberField.onChange(value);
                  setNumberConflict(false);
                }}
                onBlur={pmoNumberField.onBlur}
                error={numberConflict
                  ? t('projectForm.projectNumber.duplicate', 'That PMO Project Number is already in use. Choose another number.')
                  : numberProposal.status === 'error'
                    ? numberProposal.error.includes('client_segment_required')
                      ? t('projectForm.projectNumber.segmentRequired', 'The selected company needs a Client number segment before a PMO Project Number can be proposed.')
                      : t('projectForm.projectNumber.proposalError', 'A PMO Project Number could not be proposed. Select the client again to retry.')
                    : undefined}
                disabled={numberProposal.status !== 'success'}
                helper={numberProposal.status === 'error'
                  ? undefined
                  : numberProposal.status === 'success'
                    ? t('projects:projectForm.projectNumber.assignedAndEditable', 'Assigned once you choose a client. You can change it before creating.')
                    : t('projects:projectForm.projectNumber.assignedOnChooseClient', 'Assigned automatically once you choose a client.')}
                code
              />
              {numberProposal.status === 'loading' && (
                <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
                  {t('projectForm.projectNumber.loading', 'Proposing a PMO Project Number…')}
                </p>
              )}
              <TextField
                id={codeField.id}
                label={t('projectForm.clientCode.label', 'Client Project Code')}
                value={codeField.value}
                onChange={onCodeChange}
                onBlur={codeField.onBlur}
                error={codeDuplicate}
                helper={t('projects:projectForm.clientCode.helper', 'Optional code your organization uses for this client project.')}
                code
              />
              <SelectField
                id={statusField.id}
                label={t('projectForm.stage.label', 'Origination stage')}
                value={statusField.value}
                onChange={(v) => statusField.onChange(v as FormValues['status'])}
                options={originationOptions}
                helper={won
                  ? leadsInPipeline
                    ? t('projects:projectForm.stage.wonHelper', 'For a contract already running. It appears in Projects, not in Sales Pipeline, and stays out of the win rate.')
                    : t('projects:projectForm.stage.wonHelperNoPipeline', 'For a contract already running. It appears in Projects.')
                  : leadsInPipeline
                  ? t('projects:projectForm.stage.helper', 'A lead is listed in Sales Pipeline until it is won. An internal project is listed in Projects.')
                  : undefined}
              />
              {!won && amountField(t('projectForm.estimatedValue', 'Estimated value'))}
              {!won && taxBasis}
            </>
          )}
        </FormGrid>
      </FormSection>

      {won && (
        <FormSection legend={t('projects:projectForm.section.contract', 'Contract')}>
          <FormGrid>
            <TextField
              id={contractRefField.id}
              label={t('boardDrag:win.contractRef', 'Customer contract ref')}
              required
              value={contractRefField.value}
              onChange={contractRefField.onChange}
              onBlur={contractRefField.onBlur}
              error={factError('contractRef')}
              placeholder={t('boardDrag:win.contractRefPlaceholder', 'e.g. CPO-2026-001')}
            />
            <DateField
              id={contractDateField.id}
              label={t('boardDrag:win.contractDate', 'Contract date')}
              required
              max={today}
              value={contractDateField.value}
              onChange={contractDateField.onChange}
              onBlur={contractDateField.onBlur}
              error={factError('contractDate')}
            />
            <SelectField
              id="project-form-first-status"
              label={t('projects:projectForm.firstStatus', 'First status')}
              value={form.values.firstStatus}
              onChange={(value) => form.setValue('firstStatus', value as ProjectStatus)}
              options={RECORDED_WON_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))}
            />
            {amountField(t('projectDetail.header.contractValue', 'Contract value'), taxRequired ? undefined : valueStandsAlone
              ? t('projects:projectForm.contractValueOptional', 'You may leave this empty.')
              : t('projects:projectForm.contractValueBlank', 'You may leave this empty. An Admin, Executive or Finance can enter it later.'))}
            {taxBasis}
            {taxRequired && (valueStandsAlone ? (
              <p className="col-span-full flex items-start gap-2 text-control text-muted-foreground">
                <Icon name="check" className="mt-0.5 size-4 shrink-0" />
                {t('projects:projectForm.valueStandsAlone', 'This value takes effect at once. You do not need a second person.')}
              </p>
            ) : (
              <GateNotice variant="blocked" className="col-span-full" data-testid="project-value-needs-second">
                <b className="font-medium">{t('projects:projectForm.valueNeedsSecondTitle', 'This value needs a second person.')}</b>{' '}
                {t('projects:projectForm.valueNeedsSecond', 'The project is created now. The contract value is marked "Awaiting confirmation" until an Admin, Executive or Finance confirms it.')}
              </GateNotice>
            ))}
          </FormGrid>
        </FormSection>
      )}

      <FormSection legend={t('projectClassification.title', 'Classification')}>
        <FormGrid>
          {(['serviceLine', 'sector'] as const).map((key) => {
            const configured = key === 'serviceLine' ? classificationOptions.data?.serviceLines : classificationOptions.data?.sectors;
            const current = form.values[key];
            const options = [...new Set([...(configured ?? []), ...(current ? [current] : [])])];
            return <SelectField key={key} id={`project-classification-${key}`}
              label={key === 'serviceLine' ? t('projectClassification.serviceLine', 'Service line') : t('projectClassification.sector', 'Sector')}
              value={current} onChange={(value) => form.setValue(key, value)}
              disabled={!classificationOptions.data}
              options={[{ value: '', label: t('projectClassification.notSet', 'Not set') }, ...options.map((value) => ({ value, label: value }))]}
              helper={classificationHelper} />;
          })}
          <SelectField id="project-classification-award" label={t('projectClassification.awardType', 'Award type')}
            value={form.values.awardType} onChange={(value) => form.setValue('awardType', value)}
            options={[{ value: '', label: t('projectClassification.notSet', 'Not set') }, ...classificationValueOptions(t, AWARD_TYPES)]} />
          <SelectField id="project-classification-bidding" label={t('projectClassification.biddingEntity', 'Bidding entity')}
            value={form.values.biddingEntity} onChange={(value) => form.setValue('biddingEntity', value)}
            options={[{ value: '', label: t('projectClassification.notSet', 'Not set') }, ...classificationValueOptions(t, BIDDING_ENTITIES)]} />
          <TextField {...form.fieldProps('location')} id="project-classification-location" label={t('projectClassification.location', 'Location')} fullWidth />
          {isEdit && initial?.receipt_withholding_article !== undefined && (
            <SelectField id="project-receipt-withholding-article" label={t('projects:receiptWithholding.article', 'Client withholding article')}
              value={form.values.receiptWithholdingArticle} onChange={(value) => form.setValue('receiptWithholdingArticle', value)}
              helper={t('projects:receiptWithholding.articleHelper', 'Pre-fills new receipts. Each receipt can change it.')}
              options={[
                { value: '', label: t('projectClassification.notSet', 'Not set') },
                { value: 'pph23', label: t('finance:financeCopy.withholdingArticlePph23', 'PPh 23') },
                { value: 'pph4_2', label: t('finance:financeCopy.withholdingArticlePph42', 'PPh 4(2)') },
              ]} />
          )}
        </FormGrid>
      </FormSection>

      <FormSection legend={t('projectForm.section.schedule', 'Schedule')}>
        <FormGrid>
          <DateField
            id={startField.id}
            label={t('projectForm.expectedStart', 'Expected start')}
            value={startField.value}
            onChange={startField.onChange}
          />
          <DateField
            id={endField.id}
            label={t('projectForm.expectedEnd', 'Expected end')}
            value={endField.value}
            onChange={endField.onChange}
            error={endField.error}
          />
        </FormGrid>
      </FormSection>
    </>
  );

  const statusGroup = initial?.status ? projectStatusGroup(initial.status) : null;
  const valueNote = isEdit && (statusGroup === 'onHand' || statusGroup === 'internal') ? (
    <p className="text-sm text-muted-foreground">
      {t('projects:projectForm.valueNote', 'The contract value is changed from Project actions, Change contract value. Quantities and unit rates are changed on the Contract tab, Edit lines.')}
    </p>
  ) : null;

  const submitDisabled = !form.isComplete || taxIncomplete || currencyMissing || (!isEdit && numberProposal.status !== 'success');
  const submitLabel = isEdit ? t('projectForm.submit.edit', 'Save project') : t('projectForm.submit.create', 'Create project');
  const barReason = !form.values.name.trim()
    ? t('projects:projectForm.bar.enterName', 'Enter a project name first')
    : !form.values.clientId
      ? t('projects:projectForm.bar.pickClient', 'Choose a client company first')
      : !isEdit && numberProposal.status === 'loading'
        ? t('projects:projectForm.bar.proposingNumber', 'Wait for the project number')
        : !isEdit && numberProposal.status === 'error'
          ? t('projects:projectForm.bar.retryNumber', 'Select the client again to get a project number')
          : !isEdit && (!form.values.pmoProjectNumber.trim() || numberProposal.status !== 'success')
            ? t('projects:projectForm.bar.enterNumber', 'Enter a PMO Project Number first')
            : currencyMissing
              ? form.values.currency !== null
                ? t('projects:projectForm.bar.chooseCurrency', 'Choose a currency first')
                : t('projects:projectForm.bar.currencyNotLoaded', 'The currency is not loaded yet')
            : taxIncomplete
              ? t('projects:projectForm.bar.enterTax', 'Choose tax treatment and amount first')
              : undefined;

  // Beside the project form, never inside it: a submit in a nested form also reaches the outer form's handler.
  // #3709: the dialog knows which field opened it — the created company lands in THAT picker and
  // the other one keeps its value.
  const newCompany = newCompanyField ? (
    <React.Suspense fallback={null}>
      <NewClientCompany
        field={newCompanyField}
        onClose={() => setNewCompanyField(null)}
        onCreated={(c) => {
          if (newCompanyField === 'client') chooseClient(c.id, companyDisplayName(c));
          else {
            form.setValue('endClientId', c.id);
            setEndClientLabel(companyDisplayName(c));
          }
        }}
      />
    </React.Suspense>
  ) : null;

  if (variant === 'page') {
    return (
      <CreateShell
        backLabel={backLabel ?? t('projectDetail.backToProjects', 'Projects')}
        onBack={onClose}
        title={isEdit ? t('projectForm.title.edit', 'Edit project') : t('projectForm.title.create', 'New project')}
      >
      {/* The form checks its own values in the person's language; the browser's own check would stop the press first. */}
      <form onSubmit={handleSubmit} noValidate>
        {refusal && (
          <StatusNotice ref={refusalRef} tabIndex={-1} tone="error" density="roomy" layout="row" role="alert" className="mb-4 scroll-mt-20" data-testid="project-create-refused">
            <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
            <p className="min-w-0 text-control">
              <b className="font-medium">{t('projects:projectForm.refusedTitle', 'The project was not created.')}</b>{' '}
              {t('projects:projectForm.refusedKept', 'Your entries are still here.')} {refusal}
            </p>
          </StatusNotice>
        )}
        <Card>
          <CardPad>
          {errorSummary.length > 0 && form.hasAttemptedSubmit && (
            <div role="alert" className="mb-4 text-sm text-destructive-text">
              {errorSummary.map((item) => (
                <a key={item.message} href={`#${item.fieldId}`} className="block py-1 hover:underline">{item.message}</a>
              ))}
            </div>
          )}
          {fields}
          </CardPad>
        </Card>
        <FormBar
          submitLabel={submitLabel}
          cancelLabel={t('entityForm.cancel', 'Cancel')}
          onCancel={onClose}
          disabled={submitDisabled}
          loading={form.isSubmitting}
          reason={form.isSubmitting ? undefined : barReason}
        />
      </form>
      {newCompany}
      </CreateShell>
    );
  }

  return (<>
    <EntityFormModal
      open
      title={isEdit ? t('projectForm.title.edit', 'Edit project') : t('projectForm.title.create', 'New project')}
      submitLabel={submitLabel}
      onSubmit={handleSubmit}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitError={staleError}
      submitDisabled={submitDisabled}
      errorSummary={errorSummary.length ? errorSummary : undefined}
    >
      {fields}
      {valueNote}
    </EntityFormModal>
    {newCompany}
  </>);
};

export default ProjectFormModal;
