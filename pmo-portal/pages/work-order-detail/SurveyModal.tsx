import React, { useEffect, useMemo, useState } from 'react';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, FormSection, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, NumberField, TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { DateField } from '@/src/components/blocks/fields';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { PaginationFooter, SearchMini } from '@/src/components/templates/table';
import { useLocalSearch, type HighlightPart } from '@/src/hooks/useLocalSearch';
import { useRefusalText } from '@/src/lib/refusals';
import { formatIsoDay, formatNumberExact, formatNumberWhole, parseMoneyInputAtScale } from '@/src/lib/format';
import { milli } from '@/src/lib/progressBilling';
import type { RecordedSurvey, RecordSurveyInput, SurveyAttachmentFailure } from '@/src/lib/db/surveyRecords';

/**
 * Record a survey (or a correction of a confirmed one) on one work-order line. Who took part is typed data: a name, an optional
 * company and role; nothing here knows what kind of survey it is. Quality documents come from the project register. The database
 * re-checks everything (quality-ready within surveyed, who may record, the work order issued).
 */
export interface SurveyLineOption { id: string; label: string; unit: string }
export interface SurveyDocumentOption {
  id: string; title: string;
  code?: string | null; revision?: string | null; category?: string | null; docDate?: string | null;
  /** The work order the document is filed on, when it is one: its documents come first. */
  workOrderId?: string | null;
}

/** Documents drawn per page; the search and the chosen-sheet chips show only above this many. */
const DOCUMENTS_PER_PAGE = 8;
const DOCUMENT_FIELDS = { code: (d: SurveyDocumentOption) => d.code ?? '', text: (d: SurveyDocumentOption) => `${d.title} ${d.category ?? ''}` };

const Marked: React.FC<{ parts: HighlightPart[] }> = ({ parts }) => (
  <>{parts.map((part, index) => (part.hit
    ? <mark key={index} className="rounded-sm bg-warning/15 text-inherit">{part.text}</mark>
    : <React.Fragment key={index}>{part.text}</React.Fragment>))}</>
);

export interface SurveyModalProps {
  workOrderId: string;
  lines: SurveyLineOption[];
  documents: SurveyDocumentOption[];
  /** The register read: while it loads or fails, the form says so and never claims there are no documents. */
  documentsState?: 'ready' | 'loading' | 'error';
  onRetryDocuments?: () => void;
  /** Sheets already chosen when the form opens (a saved draft), shown even when one is no longer in `documents`. */
  initialDocumentIds?: string[];
  /** A correction: the confirmed survey it supersedes (its line is fixed). */
  correcting?: { id: string; boqItemId: string } | null;
  today: string;
  onClose: () => void;
  onSave: (input: RecordSurveyInput) => Promise<RecordedSurvey>;
  onRetryAttachments: (id: string, documentIds: string[]) => Promise<SurveyAttachmentFailure[]>;
}

const lineOption = (l?: SurveyLineOption) => (l ? { value: l.id, label: l.label, sub: l.unit || undefined, wrapLabel: true } : null);

interface Person { name: string; company: string; role: string }
const BLANK: Person = { name: '', company: '', role: '' };

const SurveyModal: React.FC<SurveyModalProps> = ({ workOrderId, lines, documents, documentsState = 'ready', onRetryDocuments, initialDocumentIds = [], correcting = null, today, onClose, onSave, onRetryAttachments }) => {
  const { t } = useTranslation('survey');
  const refusal = useRefusalText();
  const [boqItemId, setBoqItemId] = useState(correcting?.boqItemId ?? '');
  const [date, setDate] = useState(today);
  const [surveyed, setSurveyed] = useState('');
  const [quality, setQuality] = useState('');
  const [note, setNote] = useState('');
  const [people, setPeople] = useState<Person[]>([{ ...BLANK }]);
  const [docIds, setDocIds] = useState<string[]>(initialDocumentIds);
  const [docPage, setDocPage] = useState(1);
  const docSearch = useLocalSearch(documents, DOCUMENT_FIELDS);
  useEffect(() => { setDocPage(1); }, [docSearch.applied]);
  const docView = useMemo(() => {
    // This work order's documents first, then the rest; each group keeps the match order (code matches first).
    const own = docSearch.matches.filter((d) => d.workOrderId === workOrderId);
    const other = docSearch.matches.filter((d) => d.workOrderId !== workOrderId);
    return { own, other, ordered: [...own, ...other] };
  }, [docSearch.matches, workOrderId]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const [saved, setSaved] = useState<RecordedSurvey | null>(null);
  const unit = lines.find((l) => l.id === boqItemId)?.unit ?? '';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (saved) {
      setSaving(true);
      setSaveError(null);
      void onRetryAttachments(saved.id, saved.failures.map(({ documentId }) => documentId))
        .then((failures) => showResult({ id: saved.id, failures }))
        .catch(showError)
        .finally(() => setSaving(false));
      return;
    }
    const errs: Record<string, string> = {};
    if (!boqItemId) errs.line = t('form.errors.line', 'Choose a contract line');
    if (!date) errs.date = t('form.errors.date', 'Enter the survey date');
    else if (date > today) errs.date = t('form.dateFuture', 'The survey date cannot be after today.');
    const s = parseMoneyInputAtScale(surveyed.trim(), 3);
    const q = quality.trim() === '' ? 0 : parseMoneyInputAtScale(quality.trim(), 3);
    if (s === null || s < 0) errs.surveyed = t('form.errors.surveyed', 'Enter a quantity of 0 or more with at most 3 decimal places');
    if (q === null || q < 0) errs.quality = t('form.errors.quality', 'Enter a quantity of 0 or more with at most 3 decimal places');
    else if (s !== null && milli(q) > milli(s)) errs.quality = t('form.errors.qualityOver', 'The quality-ready quantity cannot be more than the surveyed quantity');
    const named = people.filter((p) => p.name.trim() !== '');
    if (named.length === 0 || named.length !== people.filter((p) => p.name.trim() !== '' || p.company.trim() !== '' || p.role.trim() !== '').length) {
      errs.people = t('form.errors.person', 'Add at least one person, each with a name');
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0 || s === null || q === null) { focusFirstInvalid(); return; } // the message is at the field; nothing is sent
    setSaving(true);
    setSaveError(null);
    void onSave({
      workOrderId, boqItemId, surveyDate: date, surveyedQuantity: s, qualityReadyQuantity: q,
      participants: named.map((p) => ({ name: p.name.trim(), company: p.company.trim() || undefined, role: p.role.trim() || undefined })),
      ...(correcting ? { supersedesId: correcting.id } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      documentIds: docIds,
    }).then(showResult).catch(showError).finally(() => setSaving(false));
  };
  const showResult = (result: RecordedSurvey) => {
    if (result.failures.length === 0) onClose();
    else setSaved(result);
  };
  const showError = (err: unknown) => {
    const r = refusal(err);
    setSaveError({ headline: r.headline, detail: r.detail || undefined });
  };
  const setPerson = (i: number, patch: Partial<Person>) => setPeople((cur) => cur.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const title = correcting ? t('form.titleCorrect', 'Correct a survey') : t('form.titleNew', 'Record a survey');
  if (saved) {
    return (
      <EntityFormModal open width="lg" title={title}
        submitLabel={t('form.retryAttachments', 'Retry attachments')} cancelLabel={t('form.closeSaved', 'Close')}
        onSubmit={submit} submitError={saveError} onClose={onClose} loading={saving}>
        <div role="alert" className="space-y-2">
          <p>{t('form.attachmentsFailed', 'Survey saved, but some documents could not be attached.')}</p>
          <ul className="list-disc pl-5 [overflow-wrap:anywhere]">
            {saved.failures.map(({ documentId, error }) => (
              <li key={documentId}>{documents.find((d) => d.id === documentId)?.title ?? documentId} · {refusal(error).headline}</li>
            ))}
          </ul>
        </div>
      </EntityFormModal>
    );
  }

  const toggleDoc = (id: string, next: boolean) => setDocIds((cur) => (next ? [...cur, id] : cur.filter((x) => x !== id)));
  const renderPicker = () => {
    const matched = new Set(docView.ordered.map((d) => d.id));
    const known = new Map(documents.map((d) => [d.id, d]));
    const hidden = docIds.filter((id) => !matched.has(id));
    const total = docView.ordered.length;
    const lastPage = Math.max(1, Math.ceil(total / DOCUMENTS_PER_PAGE));
    const shownPage = Math.min(docPage, lastPage);
    const first = (shownPage - 1) * DOCUMENTS_PER_PAGE;
    const pageDocs = docView.ordered.slice(first, first + DOCUMENTS_PER_PAGE);
    const heads = docView.own.length > 0 && docView.other.length > 0;
    const row = (d: SurveyDocumentOption) => {
      // Code, revision, category and date tell two documents with one title apart.
      const facts: React.ReactNode[] = [d.code ? <Marked parts={docSearch.highlightCode(d.code)} /> : null, d.revision, d.category, d.docDate ? formatIsoDay(d.docDate) : null].filter((x): x is React.ReactNode => Boolean(x));
      return (
      <li key={d.id}>
        <Checkbox label={d.title} checked={docIds.includes(d.id)} onChange={(next) => toggleDoc(d.id, next)}>
          <span className="flex min-w-0 flex-col text-left">
            <span className="break-words"><Marked parts={docSearch.highlightText(d.title)} /></span>
            {facts.length > 0 && (
              <span className="break-words text-sm text-muted-foreground">
                {facts.map((fact, i) => <React.Fragment key={i}>{i > 0 ? ' · ' : ''}{fact}</React.Fragment>)}
              </span>
            )}
          </span>
        </Checkbox>
      </li>
      );
    };
    const list = (heading: string | null, rows: SurveyDocumentOption[]) => rows.length === 0 ? null : (
      <React.Fragment>
        {heading && <h4 className="mt-3 text-sm font-medium">{heading}</h4>}
        <ul className="mt-1 space-y-1">{rows.map(row)}</ul>
      </React.Fragment>
    );
    return (
      <div className="mt-2">
        <SearchMini value={docSearch.query} onChange={(e) => docSearch.setQuery(e.target.value)}
          aria-label={t('form.documentSearch', 'Search by code, title or category')} placeholder={t('form.documentSearch', 'Search by code, title or category')}
          containerClassName="w-full"
          // Enter in the search field never saves the survey.
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
        {docIds.length > 0 && (
          <div className="mt-2 space-y-1">
            <p role="status" className="text-sm text-muted-foreground">
              {hidden.length > 0
                ? t('form.chosenHidden', 'Chosen {{n}} · {{m}} not matching the search', { n: formatNumberWhole(docIds.length), m: formatNumberWhole(hidden.length) })
                : t('form.chosen', 'Chosen {{n}}', { n: formatNumberWhole(docIds.length) })}
            </p>
            {hidden.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {hidden.map((id) => {
                  const d = known.get(id);
                  const name = d?.title ?? t('form.unlisted', 'Document no longer in the list');
                  return (
                    <li key={id} data-testid={`chosen-chip-${id}`} className="flex max-w-full items-center gap-1 rounded-md bg-muted py-1 pl-2 pr-1 text-sm">
                      <span className="min-w-0 break-words"><span>{name}</span>{d?.code && <span className="ml-1 text-muted-foreground">{d.code}</span>}</span>
                      <Button variant="ghost" size="sm" className="min-h-8 min-w-8 px-1" aria-label={t('form.removeChosen', 'Remove {{title}}', { title: name })} onClick={() => toggleDoc(id, false)}>✕</Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        {total === 0 ? (
          <div role="status" className="flex flex-col items-start gap-1 py-3 text-sm">
            <p className="font-medium">{t('form.documentNoMatch', 'No document for “{{q}}”', { q: docSearch.applied })}</p>
            <p className="text-muted-foreground">{t('form.documentNoMatchHint', 'Check the spelling, or search by part of the code, for example “SS-12”.')}</p>
            <Button type="button" variant="outline" size="sm" onClick={docSearch.clear}>{t('form.documentClear', 'Clear search')}</Button>
          </div>
        ) : heads ? (
          <>
            {list(t('form.groupOwn', 'Documents of this work order · {{n}}', { n: formatNumberWhole(docView.own.length) }), pageDocs.filter((d) => d.workOrderId === workOrderId))}
            {list(t('form.groupOther', 'Other project documents · {{n}}', { n: formatNumberWhole(docView.other.length) }), pageDocs.filter((d) => d.workOrderId !== workOrderId))}
          </>
        ) : list(null, pageDocs)}
        <div className="[&>div]:px-0">
          <PaginationFooter total={total} shown={pageDocs.length}
            pagination={{ page: shownPage, pageSize: DOCUMENTS_PER_PAGE, fixedSize: true, onPageChange: setDocPage,
              rangeLabel: ({ from, to }) => (docSearch.searching
                ? t('form.matchOf', { defaultValue_one: '{{n}} document matches of {{total}} · showing {{from}}–{{to}}', defaultValue_other: '{{n}} documents match of {{total}} · showing {{from}}–{{to}}', count: total, n: formatNumberWhole(total), total: formatNumberWhole(documents.length), from, to })
                : t('form.countAll', { defaultValue_one: '{{n}} document · showing {{from}}–{{to}}', defaultValue_other: '{{n}} documents · showing {{from}}–{{to}}', count: total, n: formatNumberWhole(total), from, to })) }} />
        </div>
      </div>
    );
  };

  return (
    <EntityFormModal open width="lg" title={title}
      submitLabel={t('form.submit', 'Save draft')} onSubmit={submit} submitError={saveError} onClose={onClose} loading={saving} appValidates
      dirty={surveyed !== '' || quality !== '' || note !== '' || docIds.length > 0 || people.some((p) => p.name !== '')}>
      <FormSection legend={t('title', 'Surveys')}>
        <FormGrid>
          <Combobox searchSurface="contract-line-picker" module="workOrders" id="survey-line" label={t('form.line', 'Contract line')} required value={boqItemId || null}
            selectedOption={lineOption(lines.find((l) => l.id === boqItemId))}
            onChange={setBoqItemId} loadOptions={() => Promise.resolve(lines.map((l) => lineOption(l)!))}
            placeholder={t('form.linePlaceholder', 'Choose a line')} noun="line" disabled={correcting !== null} error={errors.line} />
          <DateField id="survey-date" label={t('form.date', 'Survey date')} required value={date} max={today} onChange={setDate} error={errors.date} />
          <NumberField id="survey-surveyed" required localeAware error={errors.surveyed} value={surveyed} onChange={setSurveyed}
            label={unit ? t('form.surveyed', 'Surveyed quantity ({{unit}})', { unit }) : t('form.surveyedNoUnit', 'Surveyed quantity')}
            helper={t('form.surveyedHelp', 'Only what this survey measured. Each confirmed survey adds to the certified quantity; a mistaken one is changed with Correct.')} />
          <NumberField id="survey-quality" localeAware error={errors.quality} value={quality} onChange={setQuality}
            label={t('form.quality', 'Quality-ready quantity')} helper={t('form.qualityHelp', 'The part of the surveyed quantity that has quality documents. Attach them below.')} />
        </FormGrid>
      </FormSection>
      <FormSection legend={t('form.people', 'Who took part')}>
        <p className="text-sm text-muted-foreground">{t('form.peopleHelp', 'Anyone who took part, with or without an account: a customer representative, a supervisor, a surveyor.')}</p>
        {people.map((p, i) => (
          <div key={i} className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end">
            <TextField label={t('form.name', 'Name')} value={p.name} onChange={(v) => setPerson(i, { name: v })} maxLength={120} />
            <TextField label={t('form.company', 'Company (optional)')} value={p.company} onChange={(v) => setPerson(i, { company: v })} maxLength={120} />
            <TextField label={t('form.role', 'Role (optional)')} value={p.role} onChange={(v) => setPerson(i, { role: v })} maxLength={120} />
            {people.length > 1 && <Button variant="outline" size="sm" aria-label={t('form.removePerson', 'Remove person {{n}}', { n: formatNumberExact(i + 1) })}
              onClick={() => setPeople((cur) => cur.filter((_, j) => j !== i))}>×</Button>}
          </div>
        ))}
        {errors.people && <p role="alert" className="mt-1 text-sm text-destructive-text">{errors.people}</p>}
        {people.length < 30 && <div className="mt-3"><Button variant="outline" size="sm" onClick={() => setPeople((cur) => [...cur, { ...BLANK }])}>{t('form.addPerson', 'Add a person')}</Button></div>}
      </FormSection>
      <FormSection legend={t('form.documents', 'Survey sheet and quality documents')}>
        {documentsState === 'loading'
          ? <p role="status" className="text-sm text-muted-foreground">{t('form.documentsLoading', 'Loading documents…')}</p>
          : documentsState === 'error'
            ? <div role="alert" className="space-y-2 text-sm"><p>{t('form.documentsLoadError', 'The documents could not be loaded.')}</p>
                <Button variant="outline" size="sm" onClick={() => onRetryDocuments?.()}>{t('form.documentsRetry', 'Retry')}</Button></div>
            : documents.length === 0 && docIds.length === 0
          ? <p className="text-sm text-muted-foreground">{t('form.noDocuments', 'No issued document with a file in the project register yet. Upload and issue the survey sheet there first; a survey cannot be confirmed without one.')}</p>
          : <>
              <p className="text-sm text-muted-foreground">{t('form.documentsHelp', "Attach at least the survey sheet to confirm; add the quality documents for the quality-ready quantity. From this project's register: issued or approved, with a file.")}</p>
              {documents.length > DOCUMENTS_PER_PAGE ? renderPicker() : (
                <ul className="mt-2 space-y-1">
                  {documents.map((d) => (
                    <li key={d.id}>
                      <Checkbox label={d.title} checked={docIds.includes(d.id)}
                        onChange={(next) => setDocIds((cur) => (next ? [...cur, d.id] : cur.filter((x) => x !== d.id)))}>{d.title}</Checkbox>
                    </li>
                  ))}
                </ul>
              )}
            </>}
      </FormSection>
      <TextArea id="survey-note" label={t('form.note', 'Note (optional)')} value={note} onChange={setNote} maxLength={500} rows={2} fullWidth />
    </EntityFormModal>
  );
};

export default SurveyModal;
