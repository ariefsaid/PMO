import React from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/src/lib/ui/cn";
import { Icon } from "@/src/components/blocks/Icon";
import { FieldShell, formControlInvalid } from "@/src/components/blocks/form/FieldShell";
import { formControlShell } from "@/src/components/shadcn/input";
import { getDateLocale } from "@/src/lib/locale/activeLocale";
import { formatMonthYear } from "@/src/lib/format";

// ---- Shared input attributes (#2092) --------------------------------------
//
// WIG (Forms): "inputs need autocomplete and a meaningful name" · "disable spellcheck on emails,
// codes, usernames" · "autocomplete=off on non-auth fields to avoid password-manager triggers".
//
// Every field here is a record/form field, never a sign-in form, so the browser's saved-value
// prompts are noise: the one exception is `type="password"`, where the browser's own credential
// handling IS the point (nothing here is a login, but a pasted secret must not be fought).
// A `code` field is a code/reference: no spellcheck squiggle, and no iOS autocorrect or
// autocapitalisation rewriting `cpo-2026-0042`. An `email` field is somebody's address, never
// prose, so it drops spellcheck too.
//
// Call sites keep the escape hatch: an explicit `autoComplete`/`spellCheck`/`name` always wins.
const isAuthType = (type: string) => type === 'password';
const defaultAutoComplete = (type: string, explicit: string | undefined) =>
  explicit ?? (isAuthType(type) ? undefined : 'off');
const defaultSpellCheck = (
  { code, type, explicit }: { code?: boolean; type: string; explicit: boolean | 'true' | 'false' | undefined },
) => explicit ?? (code || type === 'email' ? false : undefined);

// ---- TextField ------------------------------------------------------------

export interface TextFieldProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  helper?: React.ReactNode;
  error?: React.ReactNode;
  fullWidth?: boolean;
  /** Optional class name applied to the outer FieldShell wrapper. */
  wrapperClassName?: string;
  /**
   * Visually hide the label (kept as the accessible name via `sr-only`) for an in-row / in-cell
   * control where a visible caption would be noise — the same escape hatch `SelectField` has always
   * had. ⚑ I-4: its absence on the number field is why the budget ETC editor was hand-rolled, and the
   * hand-rolled one shipped with no `aria-invalid`/`aria-describedby` at all.
   */
  hideLabel?: boolean;
  /** A code or reference: browser text help off (no spellcheck, autocorrect or autocapitalise). Sets no font. */
  code?: boolean;
  /**
   * The record's name in a form dialog: a large borderless field at the top, like a title (the reference's
   * "Create Project" sheet). The label stays as the accessible name and the placeholder is the visible prompt.
   */
  titleField?: boolean;
}

export const TextField: React.FC<TextFieldProps> = ({
  label,
  value,
  onChange,
  required,
  helper,
  error,
  fullWidth,
  hideLabel,
  code,
  titleField,
  wrapperClassName,
  className,
  type = 'text',
  ...rest
}) => {
  // Secret fields (`type="password"`) render masked with an eye toggle to reveal. Secrets are
  // write-only in this app (never rendered back from the server), so the toggle only ever reveals what
  // the user just typed/pasted — it lets them confirm a pasted API token without the value sitting
  // legible on screen by default (or in a screen recording / over a shoulder).
  const isSecret = type === 'password';
  const [revealed, setRevealed] = React.useState(false);
  const effectiveType = isSecret && revealed ? 'text' : type;
  // The browser refuses a wrong e-mail or web address before the form's own check runs. Say it at the field, not in the browser's bubble.
  const { t } = useTranslation();
  const [wrongFormat, setWrongFormat] = React.useState(false);
  const shownError = error || (wrongFormat && (type === 'email'
    ? t('admin.users.inviteForm.emailInvalid', 'Enter a valid email address.')
    : t('administration:urlInvalid', 'Enter a full web address, for example https://example.com.')));
  const monthParts = type === 'month' && /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  const monthDisplay = monthParts ? formatMonthYear(new Date(Number(monthParts[1]), Number(monthParts[2]) - 1, 1)) : null;

  return (
    <FieldShell
      id={rest.id}
      label={label}
      required={required}
      helper={helper}
      error={shownError}
      fullWidth={fullWidth}
      hideLabel={hideLabel || titleField}
      className={wrapperClassName}
    >
      {(ctl) => (
        <div className={cn('relative', fullWidth && 'w-full')}>
          <input
            {...rest}
            {...ctl}
            aria-invalid={ctl['aria-invalid'] ?? rest['aria-invalid']}
            name={rest.name ?? ctl.id}
            type={effectiveType}
            lang={rest.lang ?? (type === 'time' || type === 'month' || type === 'week' || type === 'datetime-local' || type === 'date' ? getDateLocale() : undefined)}
            autoComplete={defaultAutoComplete(type, rest.autoComplete)}
            spellCheck={defaultSpellCheck({ code, type, explicit: rest.spellCheck })}
            autoCorrect={rest.autoCorrect ?? (code ? 'off' : undefined)}
            autoCapitalize={rest.autoCapitalize ?? (code ? 'off' : undefined)}
            value={value}
            onChange={(e) => { setWrongFormat(false); onChange(e.target.value); }}
            onInvalid={(e) => {
              rest.onInvalid?.(e);
              const input = e.currentTarget;
              if (!input.validity.typeMismatch) return;
              e.preventDefault();
              setWrongFormat(true);
              const first = Array.from(input.form?.elements ?? []).find((el) => 'validity' in el && !(el as HTMLInputElement).validity.valid);
              if (first === input) input.focus();
            }}
            className={cn(
              formControlShell,
              shownError && formControlInvalid,
              isSecret && 'pr-8',
              titleField && 'h-auto border-transparent bg-transparent px-0 py-1 text-page font-semibold hover:enabled:border-transparent',
              monthDisplay && 'peer text-transparent [&::-webkit-datetime-edit]:text-transparent focus:text-foreground focus:[&::-webkit-datetime-edit]:text-foreground',
              className,
            )}
          />
          {monthDisplay && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 right-10 flex items-center truncate text-control text-foreground peer-focus:hidden">{monthDisplay}</span>}
          {isSecret && (
            <button
              type="button"
              onClick={() => setRevealed((r) => !r)}
              aria-label={revealed ? 'Hide value' : 'Show value'}
              aria-pressed={revealed}
              className="touch-target absolute inset-y-0 right-0 flex w-8 items-center justify-center text-muted-foreground hover:text-foreground"
            >
              <Icon name={revealed ? 'eye-off' : 'eye'} className="size-3.55" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </FieldShell>
  );
};

