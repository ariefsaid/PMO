import { Button } from '@/src/components/blocks/ActionButton';
import { NextStepButton } from '@/src/components/blocks/ActionButton/NextStepButton';
import { ConfirmDialog } from '@/src/components/blocks/dialogs/ConfirmDialog';
import { FormDialog } from '@/src/components/blocks/dialogs/FormDialog';
import { ReasonDialog } from '@/src/components/blocks/dialogs/ReasonDialog';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs/UnsavedChangesDialog';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields/Combobox';
import { CurrencyAmountField } from '@/src/components/blocks/fields/CurrencyAmountField';
import { DateField } from '@/src/components/blocks/fields/DateField';
import { FieldRow, FieldRowActions } from '@/src/components/blocks/fields/FieldRow';
import { MonthField } from '@/src/components/blocks/fields/MonthField';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { SelectField } from '@/src/components/blocks/fields/SelectField';
import { TextArea } from '@/src/components/blocks/fields/TextArea';
import { TextField } from '@/src/components/blocks/fields/TextField';
import { TimeField } from '@/src/components/blocks/fields/TimeField';
import { ChartFigureLabel } from '@/src/components/blocks/figures/ChartFigureLabel';
import { ExactAmount } from '@/src/components/blocks/figures/ExactAmount';
import { ExactFigure } from '@/src/components/blocks/figures/ExactFigure';
import { Figure } from '@/src/components/blocks/figures/Figure';
import { FigureContent } from '@/src/components/blocks/figures/FigureContent';
import { FigureFrame } from '@/src/components/blocks/figures/FigureFrame';
import { FigureHelpList, FigureHiddenLine, FigureScope } from '@/src/components/blocks/figures/FigureScope';
import { KPIRow, KPITile, KPITileError } from '@/src/components/blocks/figures/KPITile';
import { ProgressBar } from '@/src/components/blocks/figures/ProgressBar';
import { StatTiles } from '@/src/components/blocks/figures/StatTiles';
import { TaxBasisLabel } from '@/src/components/blocks/figures/TaxBasisLabel';
import { WithheldPrice } from '@/src/components/blocks/figures/WithheldPrice';
import { DraftRestoredNotice } from '@/src/components/blocks/form/DraftRestoredNotice';
import { FieldShell } from '@/src/components/blocks/form/FieldShell';
import { FormActions } from '@/src/components/blocks/form/FormActions';
import { FormBar, FormCardTitle } from '@/src/components/blocks/form/FormBar';
import { FormFooter } from '@/src/components/blocks/form/FormFooter';
import { FieldError, FormErrorStrip, FormGrid, FormLine, FormPanel, FormReference, FormSection } from '@/src/components/blocks/form/Frame';
import { formatCompactCurrency } from '@/src/lib/format';
import type { GalleryPart, Sample } from '../galleryTypes';
import { Hold, Narrow, Opens, Row, Stack, Window } from '../helpers';

const comboOptions = (s: Sample): ComboboxOption[] => [{ value: 'a', label: s.w.itemA, sub: s.w.code }, { value: 'b', label: s.w.itemB, disabled: true }, { value: 'c', label: s.long, sub: s.money }];
const combo = (s: Sample, start: string | null, more: { disabled?: boolean; required?: boolean; error?: string; helper?: string; statusOverride?: 'loading' | 'error' } = {}) => (
  <Hold<string | null> start={start}>{(value, set) => <Combobox label={s.w.item} value={value} selectedOption={comboOptions(s).find((option) => option.value === value) ?? null} onChange={set} loadOptions={() => Promise.resolve(comboOptions(s))} onRetry={s.noop} clearable onClear={() => set(null)} {...more} />}</Hold>
);
const text = (s: Sample, start: string, more: { disabled?: boolean; readOnly?: boolean; required?: boolean; error?: string; helper?: string; code?: boolean; titleField?: boolean } = {}) => (
  <Hold<string> start={start}>{(value, set) => <TextField label={s.w.name} value={value} onChange={set} {...more} />}</Hold>
);
const number = (s: Sample, start: string, more: { disabled?: boolean; required?: boolean; error?: string; helper?: string; prefix?: string; suffix?: string; localeAware?: boolean } = {}) => (
  <Hold<string> start={start}>{(value, set) => <NumberField label={s.w.amount} value={value} onChange={set} {...more} />}</Hold>
);
const area = (s: Sample, start: string, more: { disabled?: boolean; required?: boolean; error?: string; helper?: string } = {}) => (
  <Hold<string> start={start}>{(value, set) => <TextArea label={s.w.note} value={value} onChange={set} {...more} />}</Hold>
);
const date = (s: Sample, start: string, more: { disabled?: boolean; required?: boolean; error?: string; helper?: string; max?: string } = {}) => (
  <Hold<string> start={start}>{(value, set) => <DateField label={s.w.date} value={value} onChange={set} {...more} />}</Hold>
);
const month = (s: Sample, start: string, more: { disabled?: boolean; required?: boolean; error?: string; helper?: string; max?: string } = {}) => (
  <Hold<string> start={start}>{(value, set) => <MonthField label={s.w.date} value={value} onChange={set} {...more} />}</Hold>
);
const time = (s: Sample, start: string, more: { disabled?: boolean; required?: boolean; error?: string; helper?: string } = {}) => (
  <Hold<string> start={start}>{(value, set) => <TimeField label={s.w.date} value={value} onChange={set} {...more} />}</Hold>
);
const pick = (s: Sample, start: string, more: { disabled?: boolean; required?: boolean; error?: string; helper?: string; compact?: boolean } = {}) => (
  <Hold<string> start={start}>{(value, set) => <SelectField label={s.w.item} value={value} onChange={set} placeholder={s.w.select} options={[{ value: 'a', label: s.w.itemA }, { value: 'b', label: s.w.itemB, disabled: true }, { value: 'c', label: s.long }]} {...more} />}</Hold>
);
const currencyText = (s: Sample) => ({ loading: s.w.loading, unavailable: s.w.errorTitle, retry: s.w.retry, other: s.w.otherCurrency, choose: s.w.select, back: s.w.back, otherLabel: s.w.otherCurrency });

export const controlParts: GalleryPart[] = [
  { id: 'blocks/ActionButton', states: [
    { state: 'variants', draw: (s) => <Row>{(['primary', 'outline', 'ghost', 'destructive', 'success'] as const).map((variant) => <Button key={variant} variant={variant}>{s.w.save}</Button>)}</Row> },
    { state: 'sizes', draw: (s) => <Row><Button size="sm">{s.w.save}</Button><Button size="default">{s.w.save}</Button><Button iconOnly variant="outline" aria-label={s.w.add}>+</Button></Row> },
    { state: 'loading', draw: (s) => <Button loading>{s.w.save}</Button> },
    { state: 'disabled', draw: (s) => <Button disabled>{s.w.save}</Button> },
    { state: 'long', draw: (s) => <Narrow><Button>{s.long}</Button></Narrow> },
  ] },
  { id: 'blocks/ActionButton/NextStepButton', states: [
    { state: 'variants', draw: (s) => <Row>{(['neutral', 'positive', 'warning', 'danger', 'info', 'accent'] as const).map((tone) => <NextStepButton key={tone} tone={tone}>{s.w.next}</NextStepButton>)}</Row> },
    { state: 'disabled', draw: (s) => <Row><NextStepButton disabled>{s.w.next}</NextStepButton><NextStepButton loading>{s.w.next}</NextStepButton></Row> },
    { state: 'long', draw: (s) => <Narrow><NextStepButton>{s.long}</NextStepButton></Narrow> },
  ] },
  { id: 'blocks/dialogs/ConfirmDialog', states: [
    { state: 'opens', draw: (s) => <Opens s={s}>{(open, close) => <ConfirmDialog open={open} title={s.w.approve} description={<>{s.long} {s.money}</>} confirmLabel={s.w.approve} onConfirm={close} onCancel={close} />}</Opens> },
    { state: 'danger', draw: (s) => <Opens s={s}>{(open, close) => <ConfirmDialog open={open} tone="destructive" title={s.w.remove} description={s.w.helpText} confirmLabel={s.w.remove} onConfirm={close} onCancel={close} />}</Opens> },
    { state: 'error', draw: (s) => <Opens s={s}>{(open, close) => <ConfirmDialog open={open} title={s.w.approve} description={s.w.helpText} error={s.w.errorText} confirmLabel={s.w.approve} confirmDisabled onConfirm={close} onCancel={close} />}</Opens> },
  ] },
  { id: 'blocks/dialogs/FormDialog', states: [
    { state: 'long', draw: (s) => <Opens s={s}>{(open, close) => open && <FormDialog frame="ruled" wide title={s.long} description={s.w.helpText} onClose={close} footer={<Button onClick={close}>{s.w.save}</Button>}>{area(s, s.long)}</FormDialog>}</Opens> },
    { state: 'opens', draw: (s) => <Opens s={s}>{(open, close) => open && <FormDialog title={s.w.add} onClose={close} footer={<Button onClick={close}>{s.w.save}</Button>}>{text(s, '')}</FormDialog>}</Opens> },
  ] },
  { id: 'blocks/dialogs/ReasonDialog', states: [
    { state: 'opens', draw: (s) => <Opens s={s}>{(open, close) => <ReasonDialog open={open} kind="return" subject={s.w.code} context={s.long} onConfirm={close} onCancel={close} />}</Opens> },
    { state: 'danger', draw: (s) => <Opens s={s}>{(open, close) => <ReasonDialog open={open} kind="reject" subject={s.w.code} error={s.w.errorText} onConfirm={close} onCancel={close} />}</Opens> },
  ] },
  { id: 'blocks/dialogs/UnsavedChangesDialog', states: [
    { state: 'long', draw: (s) => <Opens s={s}>{(open, close) => <UnsavedChangesDialog open={open} description={s.long} onDiscard={close} onKeepEditing={close} />}</Opens> },
    { state: 'opens', draw: (s) => <Opens s={s}>{(open, close) => <UnsavedChangesDialog open={open} onDiscard={close} onKeepEditing={close} />}</Opens> },
  ] },
  { id: 'blocks/fields/Combobox', states: [
    { state: 'empty', draw: (s) => combo(s, null) },
    { state: 'required', draw: (s) => combo(s, null, { required: true, helper: s.w.helpText }) },
    { state: 'error', draw: (s) => combo(s, null, { error: s.w.errorText }) },
    { state: 'disabled', draw: (s) => combo(s, 'a', { disabled: true }) },
    { state: 'loading', draw: (s) => combo(s, null, { statusOverride: 'loading' }) },
    { state: 'long', draw: (s) => <Narrow>{combo(s, 'c')}</Narrow> },
  ] },
  { id: 'blocks/fields/CurrencyAmountField', states: [
    { state: 'basic', draw: (s) => <Hold<string> start="">{(value, set) => <CurrencyAmountField label={s.w.amount} value={value} onChange={set} governing={{ status: 'ready', currency: 'IDR', source: 'org' }} text={currencyText(s)} required />}</Hold> },
    { state: 'loading', draw: (s) => <CurrencyAmountField label={s.w.amount} value="" onChange={s.noop} governing={{ status: 'loading' }} text={currencyText(s)} /> },
    { state: 'error', draw: (s) => <CurrencyAmountField label={s.w.amount} value="" onChange={s.noop} governing={{ status: 'error', retry: s.noop }} text={currencyText(s)} /> },
    { state: 'long', draw: (s) => <Hold<string | null> start={null}>{(chosen, choose) => <Hold<string> start={String(s.amount)}>{(value, set) => <CurrencyAmountField label={s.w.amount} value={value} onChange={set} chosen={chosen} onChoose={choose} governing={{ status: 'ready', currency: 'IDR', source: 'document' }} text={currencyText(s)} helper={s.money} />}</Hold>}</Hold> },
  ] },
  { id: 'blocks/fields/DateField', states: [
    { state: 'basic', draw: (s) => date(s, '2026-06-10') },
    { state: 'required', draw: (s) => date(s, '', { required: true, helper: s.w.helpText }) },
    { state: 'error', draw: (s) => date(s, '2026-06-20', { max: '2026-06-15', error: s.w.errorText }) },
    { state: 'disabled', draw: (s) => date(s, '2026-06-10', { disabled: true }) },
    { state: 'long', draw: (s) => <Narrow>{date(s, '2026-06-10', { helper: s.long })}</Narrow> },
  ] },
  { id: 'blocks/fields/FieldRow', states: [{ state: 'long', draw: (s) => <FieldRow>{text(s, s.long)}{number(s, '12')}<FieldRowActions><Button>{s.w.add}</Button></FieldRowActions></FieldRow> }] },
  { id: 'blocks/fields/MonthField', states: [
    { state: 'basic', draw: (s) => month(s, '2026-06') },
    { state: 'required', draw: (s) => month(s, '', { required: true, helper: s.w.helpText }) },
    { state: 'error', draw: (s) => month(s, '2026-07', { max: '2026-06', error: s.w.errorText }) },
    { state: 'disabled', draw: (s) => month(s, '2026-06', { disabled: true }) },
    { state: 'long', draw: (s) => <Narrow>{month(s, '2026-06', { helper: s.long })}</Narrow> },
  ] },
  { id: 'blocks/fields/NumberField', states: [
    { state: 'basic', draw: (s) => number(s, '12', { suffix: 'm' }) },
    { state: 'required', draw: (s) => number(s, '', { required: true, helper: s.w.helpText }) },
    { state: 'error', draw: (s) => number(s, '-1', { error: s.w.errorText }) },
    { state: 'disabled', draw: (s) => number(s, '12', { disabled: true }) },
    { state: 'long', draw: (s) => <Narrow>{number(s, String(s.amount), { prefix: 'IDR', localeAware: true, helper: s.money })}</Narrow> },
  ] },
  { id: 'blocks/fields/SelectField', states: [
    { state: 'empty', draw: (s) => pick(s, '') },
    { state: 'required', draw: (s) => pick(s, 'a', { required: true, helper: s.w.helpText }) },
    { state: 'error', draw: (s) => pick(s, '', { error: s.w.errorText }) },
    { state: 'disabled', draw: (s) => pick(s, 'a', { disabled: true }) },
    { state: 'compact', draw: (s) => pick(s, 'a', { compact: true }) },
    { state: 'long', draw: (s) => <Narrow>{pick(s, 'c')}</Narrow> },
  ] },
  { id: 'blocks/fields/TextArea', states: [
    { state: 'required', draw: (s) => area(s, '', { required: true, helper: s.w.helpText }) },
    { state: 'error', draw: (s) => area(s, '', { error: s.w.errorText }) },
    { state: 'disabled', draw: (s) => area(s, s.w.itemA, { disabled: true }) },
    { state: 'long', draw: (s) => area(s, s.long) },
  ] },
  { id: 'blocks/fields/TextField', states: [
    { state: 'basic', draw: (s) => text(s, s.w.itemA) },
    { state: 'required', draw: (s) => text(s, '', { required: true, helper: s.w.helpText }) },
    { state: 'error', draw: (s) => text(s, '', { error: s.w.errorText }) },
    { state: 'disabled', draw: (s) => text(s, s.w.itemA, { disabled: true }) },
    { state: 'readOnly', draw: (s) => text(s, s.w.itemA, { readOnly: true }) },
    { state: 'variants', draw: (s) => <Stack>{text(s, s.w.code, { code: true })}{text(s, s.w.itemA, { titleField: true })}</Stack> },
    { state: 'long', draw: (s) => text(s, s.long) },
  ] },
  { id: 'blocks/fields/TimeField', states: [
    { state: 'basic', draw: (s) => time(s, '07:00') },
    { state: 'required', draw: (s) => time(s, '', { required: true, helper: s.w.helpText }) },
    { state: 'error', draw: (s) => time(s, '07:00', { error: s.w.errorText }) },
    { state: 'disabled', draw: (s) => time(s, '07:00', { disabled: true }) },
    { state: 'long', draw: (s) => <Narrow>{time(s, '07:00', { helper: s.long })}</Narrow> },
  ] },
  { id: 'blocks/figures/ChartFigureLabel', states: [{ state: 'long', draw: (s) => <Stack><ChartFigureLabel>{s.money}</ChartFigureLabel><ChartFigureLabel>{s.long}</ChartFigureLabel></Stack> }] },
  { id: 'blocks/figures/ExactAmount', states: [{ state: 'long', draw: (s) => <Row><ExactAmount value={formatCompactCurrency(s.amount, 'IDR')} exact={s.money} /><ExactAmount value={formatCompactCurrency(s.amount, 'IDR')} exact={s.money} popover={s.money} /></Row> }] },
  { id: 'blocks/figures/ExactFigure', states: [{ state: 'opens', draw: (s) => <Row><ExactFigure value={formatCompactCurrency(s.amount, 'IDR')} exactValue={s.money} /><span>{s.money}</span></Row> }] },
  { id: 'blocks/figures/Figure', states: [{ state: 'sizes', draw: (s) => <Stack>{(['tile', 'header', 'table'] as const).map((tier) => <Figure key={tier} tier={tier}>{s.money}</Figure>)}</Stack> }] },
  { id: 'blocks/figures/FigureContent', states: [
    { state: 'long', draw: (s) => <Stack><FigureContent value={s.money} /><FigureContent value={formatCompactCurrency(s.amount, 'IDR')} exactValue={s.money} /></Stack> },
    { state: 'unknown', draw: (s) => <FigureContent value={null} unavailableReason={s.long} unavailableShort={s.w.none} /> },
  ] },
  { id: 'blocks/figures/FigureFrame', states: [{ state: 'long', draw: (s) => <FigureFrame surface><div><dt>{s.w.total}</dt><dd>{s.money}</dd></div></FigureFrame> }] },
  { id: 'blocks/figures/FigureScope', states: [{ state: 'unknown', draw: (s) => <FigureScope><StatTiles tiles={[{ label: s.w.total, value: s.money }, { label: s.w.actual, value: null, unavailableReason: s.long }]} /><FigureHiddenLine named /><FigureHelpList /></FigureScope> }] },
  { id: 'blocks/figures/KPITile', states: [
    { state: 'variants', draw: (s) => <KPIRow aria-label={s.w.total}>{(['blue', 'violet', 'amber', 'red', 'green'] as const).map((tone) => <KPITile key={tone} tone={tone} icon="chart-column" label={s.w.total} value="12" caption={s.w.waiting} />)}</KPIRow> },
    { state: 'withDetails', draw: (s) => <KPIRow><KPITile tone="green" label={s.w.actual} value="12" delta={{ dir: 'up', text: '+3' }} vs={s.w.plan} trend={[1, 4, 3, 8]} trendLabel={s.w.history} help={s.w.helpText} /><KPITile tone="blue" label={s.w.done} value="45%" progress={{ value: 45, caption: s.w.waiting }} to="/component-gallery" linkLabel={s.w.view} /></KPIRow> },
    { state: 'loading', draw: (s) => <KPIRow><KPITile tone="blue" label={s.w.total} value={null} loading /></KPIRow> },
    { state: 'error', draw: (s) => <KPIRow><KPITile tone="blue" label={s.w.total} value={null} error onRetry={s.noop} /><KPITileError label={s.w.total} cause="timeout" timeoutSeconds={20} onRetry={s.noop} /></KPIRow> },
    { state: 'unknown', draw: (s) => <KPIRow><KPITile tone="amber" label={s.w.total} value={null} unavailableReason={s.w.reason} /></KPIRow> },
    { state: 'long', draw: (s) => <KPIRow><KPITile tone="red" negative label={s.long} value={s.money} caption={s.long} captionWrap /></KPIRow> },
  ] },
  { id: 'blocks/figures/ProgressBar', textless: true, states: [
    { state: 'variants', draw: (s) => <Stack>{(['success', 'warning', 'destructive', 'primary', 'info', 'neutral'] as const).map((tone) => <ProgressBar key={tone} tone={tone} value={45} showValue aria-label={s.w.done} />)}</Stack> },
    { state: 'limits', draw: (s) => <Stack>{[0, 100, 140].map((value) => <ProgressBar key={value} value={value} showValue aria-label={s.w.done} />)}<ProgressBar value={45} compact aria-label={s.w.done} /></Stack> },
  ] },
  { id: 'blocks/figures/StatTiles', states: [
    { state: 'variants', draw: (s) => <StatTiles tiles={[{ label: s.w.total, value: '12', sub: s.w.waiting }, { label: s.w.actual, value: '+3', tone: 'pos' }, { label: s.w.difference, value: '-3', tone: 'neg' }, { label: s.w.done, value: '45%', bar: { share: 0.45 } }]} /> },
    { state: 'loading', draw: (s) => <StatTiles columns={2} tiles={[{ label: s.w.total, value: null, loading: true }, { label: s.w.actual, value: null, error: true, onRetry: s.noop }]} /> },
    { state: 'long', draw: (s) => <StatTiles columns={2} tiles={[{ label: s.long, value: s.money, sub: s.long }, { label: s.w.plan, value: s.money }]} /> },
  ] },
  { id: 'blocks/figures/TaxBasisLabel', textless: true, states: [
    { state: 'variants', draw: () => <Stack><TaxBasisLabel treatment="inclusive" taxRate={11} /><TaxBasisLabel treatment="exclusive" taxRate={12} taxBaseNumerator={11} taxBaseDenominator={12} detailsMode="disclosure" /></Stack> },
    { state: 'unknown', draw: () => <Stack><TaxBasisLabel treatment={null} /><TaxBasisLabel treatment="exclusive" taxBaseUnknown /></Stack> },
  ] },
  { id: 'blocks/figures/WithheldPrice', textless: true, states: [{ state: 'basic', draw: () => <WithheldPrice /> }] },
  { id: 'blocks/form/DraftRestoredNotice', states: [
    { state: 'basic', draw: (s) => <DraftRestoredNotice restoredAt={Date.UTC(2026, 0, 5, 9, 30)} text={(time) => `${s.w.helpText} ${time}`} startOverLabel={s.w.cancel} onStartOver={s.noop} /> },
    { state: 'long', draw: (s) => <DraftRestoredNotice restoredAt={Date.UTC(2026, 0, 5, 9, 30)} text={() => s.long} startOverLabel={s.w.cancel} onStartOver={s.noop} /> },
  ] },
  { id: 'blocks/form/FieldShell', states: [
    { state: 'required', draw: (s) => <FieldShell label={s.w.name} required helper={s.w.helpText}>{(control) => <input {...control} className="rounded-md border border-border p-2" />}</FieldShell> },
    { state: 'error', draw: (s) => <FieldShell label={s.w.name} error={s.w.errorText}>{(control) => <input {...control} className="rounded-md border border-border p-2" />}</FieldShell> },
    { state: 'long', draw: (s) => <Narrow><FieldShell label={s.long} helper={s.long}>{(control) => <input {...control} className="w-full rounded-md border border-border p-2" />}</FieldShell></Narrow> },
  ] },
  { id: 'blocks/form/FormActions', states: [
    { state: 'basic', draw: (s) => <FormActions submitLabel={s.w.save} onCancel={s.noop} onSubmit={s.noop} /> },
    { state: 'loading', draw: (s) => <FormActions submitLabel={s.w.save} onCancel={s.noop} loading /> },
    { state: 'disabled', draw: (s) => <FormActions submitLabel={s.w.save} onCancel={s.noop} disabled extraActions={<Button variant="outline">{s.w.draft}</Button>} /> },
    { state: 'long', draw: (s) => <FormActions submitLabel={s.long} onCancel={s.noop} onSubmit={s.noop} /> },
  ] },
  { id: 'blocks/form/FormBar', states: [
    { state: 'long', draw: (s) => <Window><FormCardTitle>{s.w.item}</FormCardTitle><FormBar submitLabel={s.w.save} onCancel={s.noop} onSubmit={s.noop} disabled reason={s.long} /></Window> },
    { state: 'inCard', draw: (s) => <FormBar placement="card" submitLabel={s.w.save} onCancel={s.noop} onSubmit={s.noop} /> },
  ] },
  { id: 'blocks/form/FormFooter', states: [
    { state: 'basic', draw: (s) => <FormFooter submitLabel={s.w.save} onCancel={s.noop} onSubmit={s.noop} /> },
    { state: 'long', draw: (s) => <FormFooter hint={s.long}><Button>{s.w.save}</Button></FormFooter> },
  ] },
  { id: 'blocks/form/Frame', states: [
    { state: 'basic', draw: (s) => <FormPanel surface><FormSection legend={s.w.item} framed><FormGrid>{text(s, s.w.itemA)}{number(s, '12')}</FormGrid><FormLine>{s.w.total}</FormLine><FormReference>{s.w.code}</FormReference></FormSection></FormPanel> },
    { state: 'error', draw: (s) => <Stack><FieldError>{s.w.errorText}</FieldError><FormErrorStrip action={<Button size="sm" variant="outline">{s.w.retry}</Button>}>{s.w.errorTitle}</FormErrorStrip></Stack> },
    { state: 'long', draw: (s) => <FormErrorStrip>{s.long}</FormErrorStrip> },
  ] },
];
