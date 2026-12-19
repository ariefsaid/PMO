/**
 * QuestionChips — an ask-user form with radio rows, a free-text choice and explicit continue/skip
 * actions. It only returns an answer after the user commits the form.
 */
import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface QuestionChipsProps {
  prompt: string;
  options: { id: string; label: string }[];
  allowFreeText?: boolean;
  onAnswer: (a: { optionId?: string; freeText?: string }) => void;
  disabled?: boolean;
  selectedOptionId?: string;
  resolvedText?: string;
  stepNumber?: number;
  stepCount?: number;
}

type Choice = { optionId?: string; freeText?: string } | null;

export const QuestionChips: React.FC<QuestionChipsProps> = ({
  prompt,
  options,
  allowFreeText,
  onAnswer,
  disabled,
  selectedOptionId,
  resolvedText,
  stepNumber = 1,
  stepCount = 1,
}) => {
  const { t } = useTranslation('assistantPanel');
  const inputId = useId();
  const [freeText, setFreeText] = useState('');
  const [choice, setChoice] = useState<Choice>(null);

  const isResolved = selectedOptionId !== undefined || resolvedText !== undefined;
  const controlsDisabled = disabled || isResolved;
  const activeChoice = selectedOptionId !== undefined ? { optionId: selectedOptionId } : choice;
  const freeTextChosen = allowFreeText && activeChoice?.optionId === 'free-text' && freeText.trim().length > 0;
  const canContinue = !controlsDisabled && Boolean(activeChoice?.optionId || activeChoice?.freeText) && (activeChoice?.optionId !== 'free-text' || freeTextChosen);

  const submit = () => {
    if (!canContinue || !activeChoice) return;
    if (activeChoice.optionId === 'free-text') onAnswer({ freeText: freeText.trim() });
    else if (activeChoice.optionId) onAnswer({ optionId: activeChoice.optionId });
    else if (activeChoice.freeText) onAnswer({ freeText: activeChoice.freeText });
  };

  const freeTextId = `${inputId}-free-text`;
  const freeTextRadioId = `${inputId}-other`;

  return (
    <section
      aria-label={prompt}
      aria-live="polite"
      className="rounded-xl border border-border bg-card p-3 text-panel shadow-xs"
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <p className="font-medium text-foreground">{prompt}</p>
      </div>

      {isResolved && (
        <p className="mb-3 text-panel text-muted-foreground">
          {t('youAnswered', 'You answered: ')}<span className="font-medium text-foreground">{resolvedText ?? options.find((option) => option.id === selectedOptionId)?.label}</span>
        </p>
      )}

      {!isResolved && (
        <fieldset disabled={controlsDisabled} className="space-y-0.5">
          <legend className="sr-only">{prompt}</legend>
          {options.map((option) => {
            const id = `${inputId}-${option.id}`;
            return (
              <label
                key={option.id}
                htmlFor={id}
                className="flex min-h-8 cursor-pointer items-center gap-3 rounded-sm px-2 py-1.5 text-foreground hover:bg-muted focus-within:ring-2 focus-within:ring-ring max-sm:min-h-11"
              >
                <input
                  id={id}
                  type="radio"
                  name={inputId}
                  value={option.id}
                  checked={activeChoice?.optionId === option.id}
                  onChange={() => setChoice({ optionId: option.id })}
                  className="size-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <span>{option.label}</span>
              </label>
            );
          })}

          {allowFreeText && (
            <div className="rounded-sm px-2 py-1.5">
              <label htmlFor={freeTextRadioId} className="flex min-h-8 cursor-pointer items-center gap-3 rounded-sm py-1 text-foreground hover:bg-muted focus-within:ring-2 focus-within:ring-ring max-sm:min-h-11">
                <input
                  id={freeTextRadioId}
                  type="radio"
                  name={inputId}
                  value="free-text"
                  checked={activeChoice?.optionId === 'free-text'}
                  onChange={() => setChoice({ optionId: 'free-text' })}
                  className="size-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <span>{t('question.somethingElse', 'Something else…')}</span>
              </label>
              <label htmlFor={freeTextId} className="sr-only">{t('yourAnswer', 'Your answer')}</label>
              <input
                id={freeTextId}
                type="text"
                value={freeText}
                disabled={controlsDisabled}
                onChange={(event) => {
                  setFreeText(event.target.value);
                  setChoice({ optionId: 'free-text' });
                }}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); submit(); } }}
                className="mt-1 h-8 w-full rounded-sm border border-border bg-muted px-2.5 text-panel text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed max-sm:h-10 max-sm:text-base"
                placeholder={t('answerPlaceholder', 'Type an answer…')}
              />
            </div>
          )}
        </fieldset>
      )}

      <div className="mt-3 flex items-center justify-between gap-3">
        {stepCount > 1 ? (
          <span className="text-xs tabular-nums text-muted-foreground">
            {t('question.step', { current: stepNumber, total: stepCount, defaultValue: '{{current}}/{{total}}' })}
          </span>
        ) : <span />}
        {!isResolved && (
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              disabled={controlsDisabled}
              onClick={() => onAnswer({ freeText: t('question.skipAnswer', 'Skip') })}
              className="h-8 rounded-sm px-2.5 text-panel text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-sm:h-11"
            >
              {t('question.skip', 'Skip')}
            </button>
            <button
              type="button"
              disabled={!canContinue}
              onClick={submit}
              className="h-8 rounded-sm bg-primary px-3 text-panel font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-sm:h-11"
            >
              {t('question.continue', 'Continue')}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
