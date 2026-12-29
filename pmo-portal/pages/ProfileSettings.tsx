import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { useSettingsSaveEntry, useSettingsSaveDirty } from '@/src/components/admin/settingsSaveContext';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { useTextSize, type TextSize } from '@/src/hooks/useTextSize';
import { useHomeLayout, type HomeLayout } from '@/src/hooks/useHomeLayout';
import { profilePreferencesRepository } from '@/src/lib/repositories/profilePreferences';
import { classifyMutationError, isGenericHeadline, joinSentences } from '@/src/lib/classifyMutationError';
import { useOrgLocaleDefaults, useResolvedLocale } from '@/src/hooks/useResolvedLocale';
import { resolveLocale } from '@/src/lib/locale/resolveLocale';
import { isValidTimeZone, listTimeZoneIds } from '@/src/lib/locale/timezones';
import { formatMoneyInputValue } from '@/src/lib/format';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { Combobox, SelectField, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { EmailOptOutSetting } from '@/src/components/emailNotifications/EmailOptOutSetting';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsPage } from '@/src/components/templates/SettingsPage';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';

type LocaleChoice = 'inherit' | 'id' | 'en';
type NumberLocaleChoice = 'inherit' | 'id-ID' | 'en-US';
type TimezoneChoice = 'inherit' | string;
/** `stale` = the write landed but the session refresh failed — saved, not errored. */
type SaveStatus = 'idle' | 'saving' | 'saved' | 'stale' | 'error';

function toLocaleChoice(locale: string | null | undefined): LocaleChoice {
  if (locale === 'id' || locale === 'en') return locale;
  return 'inherit';
}

function toNumberLocaleChoice(locale: string | null | undefined): NumberLocaleChoice {
  if (locale === 'id-ID' || locale === 'en-US') return locale;
  return 'inherit';
}

function toTimezoneChoice(timezone: string | null | undefined): TimezoneChoice {
  return timezone ?? 'inherit';
}

const NUMBER_EXAMPLE = 1234567.89;

/** Id of the muted note that explains a disabled Save; the button points at it. */
const SAVE_NO_CHANGES_ID = 'profile-save-no-changes';

/** The number convention shown as its own example (`1.234.567,89`), never as a bare tag like `id`. */
function numberExample(numberLocale: string): string {
  return formatMoneyInputValue(NUMBER_EXAMPLE, numberLocale);
}

/**
 * Self-service display preferences for the signed-in user. NULL choices inherit organization
 * defaults; explicit choices remain explicit even when they currently match those defaults. The
 * three stored values are written together, then the signed-in profile is refreshed before success
 * is announced so the same-session formatters and language provider see the saved values.
 */
const ProfileSettings: React.FC = () => {
  const { t } = useTranslation();
  const roleName = useBuiltInRoleName();
  const { textSize, setTextSize } = useTextSize();
  const { homeLayout, setHomeLayout } = useHomeLayout();
  const [textDraft, setTextDraft] = useState(textSize);
  const [homeDraft, setHomeDraft] = useState(homeLayout);
  const pageDirty = useSettingsSaveDirty();
  const { currentUser, refreshCurrentUser } = useAuth();
  const resolvedLocale = useResolvedLocale();
  const orgDefaults = useOrgLocaleDefaults();
  const [languageChoice, setLanguageChoice] = useState<LocaleChoice>(toLocaleChoice(currentUser?.locale));
  const [numberChoice, setNumberChoice] = useState<NumberLocaleChoice>(
    toNumberLocaleChoice(currentUser?.number_locale),
  );
  const [timezoneChoice, setTimezoneChoice] = useState<TimezoneChoice>(toTimezoneChoice(currentUser?.timezone));
  const [savedPreferences, setSavedPreferences] = useState(() => ({
    language: toLocaleChoice(currentUser?.locale),
    number: toNumberLocaleChoice(currentUser?.number_locale),
    timezone: toTimezoneChoice(currentUser?.timezone),
  }));
  const [pendingLeave, setPendingLeave] = useState<{ leave: () => void; stay: () => void } | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshBusy, setRefreshBusy] = useState(false);

  useEffect(() => {
    const next = {
      language: toLocaleChoice(currentUser?.locale),
      number: toNumberLocaleChoice(currentUser?.number_locale),
      timezone: toTimezoneChoice(currentUser?.timezone),
    };
    setLanguageChoice(next.language);
    setNumberChoice(next.number);
    setTimezoneChoice(next.timezone);
    setSavedPreferences(next);
  }, [currentUser?.locale, currentUser?.number_locale, currentUser?.timezone]);
  const dirty = languageChoice !== savedPreferences.language || numberChoice !== savedPreferences.number || timezoneChoice !== savedPreferences.timezone;
  const holdLeave = useCallback((leave: () => void, stay: () => void) => setPendingLeave({ leave, stay }), []);
  useUnsavedChangesGuard({ dirty: dirty || pageDirty, guardHistory: true, onBlocked: holdLeave });

  // What each "Organization default" would give this user: the SAME resolver with that preference
  // cleared — never `resolvedLocale`, which carries the user's own override when one is set. The
  // number default derives from the language when the org sets none, so it follows the pending
  // language choice (what saving now would actually produce).
  const inherited = resolveLocale({ locale: null, numberLocale: null, timezone: null }, orgDefaults);
  const inheritedTimezone = inherited.timezone;
  const inheritedNumberLocale = resolveLocale(
    { locale: languageChoice === 'inherit' ? null : languageChoice, numberLocale: null, timezone: null },
    orgDefaults,
  ).numberLocale;

  const timezoneOptions = useMemo<ComboboxOption[]>(() => {
    const inheritLabel = t('profileSettings.timezone.options.inherit', 'Organization default');
    return [
      {
        value: 'inherit',
        label: t('profileSettings.timezone.options.inheritWithEffective', {
          defaultValue: `${inheritLabel} — ${inheritedTimezone}`,
          timezone: inheritedTimezone,
        }),
      },
      ...listTimeZoneIds([inheritedTimezone, resolvedLocale.timezone, currentUser?.timezone ?? '']).map((timezone) => ({
        value: timezone,
        label: timezone,
      })),
    ];
  }, [currentUser?.timezone, inheritedTimezone, resolvedLocale.timezone, t]);
  const loadTimezoneOptions = useCallback(async () => timezoneOptions, [timezoneOptions]);
  const selectedTimezone = timezoneOptions.find((option) => option.value === timezoneChoice)
    ?? (timezoneChoice === 'inherit' ? null : { value: timezoneChoice, label: timezoneChoice });

  useSettingsSaveEntry(currentUser ? { dirty, busy: status === 'saving', invalid: timezoneChoice !== 'inherit' && !isValidTimeZone(timezoneChoice), save: () => handleSave(), reset: () => { setLanguageChoice(savedPreferences.language); setNumberChoice(savedPreferences.number); setTimezoneChoice(savedPreferences.timezone); setErrorMsg(null); setStatus('idle'); } } : null);
  useSettingsSaveEntry(currentUser ? { dirty: textDraft !== textSize || homeDraft !== homeLayout, reset: () => { setTextDraft(textSize); setHomeDraft(homeLayout); }, save: async () => { setTextSize(textDraft); setHomeLayout(homeDraft); } } : null);
  if (!currentUser) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <p className="text-control text-muted-foreground">
          {t('profileSettings.loading', 'Loading profile…')}
        </p>
      </div>
    );
  }

  const isSaving = status === 'saving';
  const languageName = (locale: string) => (locale === 'id'
    ? t('profileSettings.language.options.id', 'Bahasa Indonesia')
    : locale === 'en'
      ? t('profileSettings.language.options.en', 'English')
      : locale);
  const languageInheritLabel = t('profileSettings.language.options.inherit', 'Organization default');
  const inheritedLanguageName = languageName(inherited.locale);
  const numberInheritLabel = t('profileSettings.number.options.inherit', 'Organization default');
  const inheritedNumberFormat = numberExample(inheritedNumberLocale);
  const languageOptions = [
    {
      value: 'inherit',
      label: t('profileSettings.language.options.inheritWithEffective', {
        defaultValue: `${languageInheritLabel} — ${inheritedLanguageName}`,
        value: inheritedLanguageName,
      }),
    },
    { value: 'id', label: t('profileSettings.language.options.id', 'Bahasa Indonesia') },
    { value: 'en', label: t('profileSettings.language.options.en', 'English') },
  ];
  const numberOptions = [
    {
      value: 'inherit',
      label: t('profileSettings.number.options.inheritWithEffective', {
        defaultValue: `${numberInheritLabel} — ${inheritedNumberFormat}`,
        value: inheritedNumberFormat,
      }),
    },
    { value: 'id-ID', label: t('profileSettings.number.options.id', 'Indonesian (1.234.567,89)') },
    { value: 'en-US', label: t('profileSettings.number.options.en', 'English (1,234,567.89)') },
  ];
  // ux/1110 restore: the resolution lines — what the user's choices actually resolve to right
  // now (saved values through the resolver), regardless of what the selects show. #684's preview
  // answers "what would saving produce?"; these three lines answer "what is in effect?".
  const effectiveLanguage = languageName(resolvedLocale.locale);
  const effectiveNumberFormat = numberExample(resolvedLocale.numberLocale);
  // #684: the preview reflects what SAVING NOW would produce (the pending selection), never the
  // still-in-effect saved value — otherwise picking a new convention shows no visible feedback
  // until after Save + refresh.
  const previewNumberLocale = numberChoice === 'inherit' ? inheritedNumberLocale : numberChoice;
  const previewNumberFormat = numberExample(previewNumberLocale);

  const resetStatus = () => {
    setStatus('idle');
    setErrorMsg(null);
  };

  // Re-run only the session refresh after a successful write: the preferences are already
  // stored, so this retry never re-writes them.
  const retryProfileRefresh = async () => {
    if (refreshBusy) return;
    setRefreshBusy(true);
    const { error } = await refreshCurrentUser();
    setRefreshBusy(false);
    if (!error) setStatus('saved');
  };

  const handleSave = async () => {
    if (isSaving || !dirty) return;
    if (timezoneChoice !== 'inherit' && !isValidTimeZone(timezoneChoice)) {
      setErrorMsg(t('profileSettings.invalidTimezone', 'Choose a valid timezone before saving.'));
      setStatus('error');
      return;
    }

    setStatus('saving');
    setErrorMsg(null);
    const preferences = {
      locale: languageChoice === 'inherit' ? null : languageChoice,
      numberLocale: numberChoice === 'inherit' ? null : numberChoice,
      timezone: timezoneChoice === 'inherit' ? null : timezoneChoice,
    };
    const saved = { language: languageChoice, number: numberChoice, timezone: timezoneChoice };
    try {
      await profilePreferencesRepository.setLocalePreferences(currentUser.id, preferences);
    } catch (error) {
      const classified = classifyMutationError(error);
      let message = classified.headline;
      if (classified.classification === 'unclassified' && isGenericHeadline(message)) {
        message = t('profileSettings.error', 'Could not save your preferences. Please try again.');
      } else if (classified.classification !== 'unclassified' && classified.detail) {
        message = joinSentences(classified.headline, classified.detail);
      }
      setErrorMsg(message);
      setStatus('error');
      return;
    }
    setSavedPreferences(saved);
    // The write LANDED. Refreshing the signed-in profile is a separate step: when it fails the
    // preferences are still stored (they apply on the next session), so that outcome is reported
    // as saved-with-stale-session — never as a failed save — with a scoped refresh retry.
    const { error: refreshError } = await refreshCurrentUser();
    if (refreshError) {
      setStatus('stale');
      return;
    }
    setStatus('saved');
  };

  const pt = (key: string, fallback: string) => t(`profilePreferences:${key}`, fallback);
  return (
    <>
      <SettingsPage
        title={t('profileSettings.title', 'Profile & preferences')}
        navLabel={pt('navLabel', 'On this page')}
        back={<p className="mb-2 text-control text-muted-foreground">{currentUser.full_name} · {currentUser.email}{currentUser.built_in_role ? ` · ${roleName(currentUser.built_in_role)}` : ''}</p>}
        action={<SettingsSaveAction describedBy={SAVE_NO_CHANGES_ID} />}
      >
        <SettingsSection
          id="language"
          title={pt('sections.language', 'Language and format')}
          description={pt('sections.languageSub', 'How the app speaks to you and shows numbers and times.')}
          notice={<>
            <details className="text-control text-muted-foreground"><summary className="cursor-pointer font-medium">{t('profilePreferences:savedDetails', 'Saved preferences')}</summary>
              <p>{t('profileSettings.language.effective', { defaultValue: 'Effective language: {{value}}', value: effectiveLanguage })}</p>
              <p>{t('profileSettings.number.effective', { defaultValue: 'Effective number format: {{value}}', value: effectiveNumberFormat })}</p>
              <p>{t('profileSettings.timezone.effective', { defaultValue: 'Effective timezone: {{value}}', value: resolvedLocale.timezone })}</p>
            </details>
            {/* A disabled control says why: the reason sits beside Save and leaves with the first change. */}
            {!dirty && !pageDirty && (
              <p id={SAVE_NO_CHANGES_ID} className="text-control text-muted-foreground">
                {t('profilePreferences:noChanges', 'No changes to save')}
              </p>
            )}
            {status === 'saving' && (
              <p role="status" className="text-control text-muted-foreground">
                {t('profileSettings.saving', 'Saving your preference…')}
              </p>
            )}
            {status === 'saved' && (
              <p role="status" className="text-control font-medium text-foreground">
                {t('profileSettings.saved', 'Preferences saved')}
              </p>
            )}
            {status === 'stale' && (
              <div className="space-y-2">
                <p role="status" className="text-control font-medium text-foreground">
                  {t('profileSettings.saved', 'Preferences saved')}
                </p>
                <p role="alert" className="text-control leading-[1.5] text-muted-foreground">
                  {t(
                    'profileSettings.staleRefresh',
                    'Refreshing this session failed — your choices are stored and will apply on your next sign-in.',
                  )}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={refreshBusy}
                  onClick={() => void retryProfileRefresh()}
                >
                  {t('profileSettings.refreshRetry', 'Retry refresh')}
                </Button>
              </div>
            )}
            {((status === 'error' && errorMsg) || (dirty && timezoneChoice !== 'inherit' && !isValidTimeZone(timezoneChoice))) && (
              <p role="alert" className="text-control font-medium text-destructive-text">
                {errorMsg ?? t('profileSettings.invalidTimezone', 'Choose a valid timezone before saving.')}
              </p>
            )}
          </>}
        >
          <SettingRow label={t('profileSettings.language.label', 'Interface language')}>
            <SelectField
              label={t('profileSettings.language.label', 'Interface language')}
              hideLabel
              value={languageChoice}
              onChange={(value) => {
                setLanguageChoice(value as LocaleChoice);
                resetStatus();
              }}
              options={languageOptions}
              disabled={isSaving}
              fullWidth
            />
          </SettingRow>
          <SettingRow label={t('profileSettings.number.label', 'Number format')}>
            <SelectField
              label={t('profileSettings.number.label', 'Number format')}
              hideLabel
              value={numberChoice}
              onChange={(value) => {
                setNumberChoice(value as NumberLocaleChoice);
                resetStatus();
              }}
              options={numberOptions}
              helper={t('profileSettings.number.help', { defaultValue: 'Preview: {{value}}', value: previewNumberFormat })}
              disabled={isSaving}
              fullWidth
            />
          </SettingRow>
          <SettingRow label={t('profileSettings.timezone.label', 'Timezone')}>
            <Combobox searchSurface="timezone-picker" module="auth"
              label={t('profileSettings.timezone.label', 'Timezone')}
              hideLabel
              value={timezoneChoice}
              selectedOption={selectedTimezone}
              onChange={(value) => {
                setTimezoneChoice(value);
                resetStatus();
                if (value !== 'inherit' && !isValidTimeZone(value)) setErrorMsg(t('profileSettings.invalidTimezone', 'Choose a valid timezone before saving.'));
              }}
              loadOptions={loadTimezoneOptions}
              placeholder={t('profileSettings.timezone.placeholder', 'Select a timezone')}
              searchPlaceholder={t('profileSettings.timezone.search', 'Search timezones…')}
              noun={t('profileSettings.timezone.noun', 'timezone')}
              // The field truncates a long value; the full choice (with the organization-default wording) is read here without opening it.
              helper={selectedTimezone ? <span data-testid="timezone-full" className="break-words">{selectedTimezone.label}</span> : undefined}
              disabled={isSaving}
            />
          </SettingRow>
        </SettingsSection>
        <SettingsSection
          id="device"
          title={pt('sections.device', 'On this device')}
          description={pt('sections.deviceSub', 'These stay on this device.')}
        >
          <SettingRow label={t('profilePreferences:textSize.label', 'Text size')}>
            <SelectField label={t('profilePreferences:textSize.label', 'Text size')} hideLabel
              value={textDraft} onChange={(value) => setTextDraft(value as TextSize)}
              options={[
                { value: 'default', label: t('profilePreferences:textSize.default', 'Default') },
                { value: 'large', label: t('profilePreferences:textSize.large', 'Large') },
                { value: 'larger', label: t('profilePreferences:textSize.larger', 'Larger') },
              ]}
              helper={t('profilePreferences:deviceSave', 'Saved on this device when you select Save.')} fullWidth />
          </SettingRow>
          <SettingRow label={t('profilePreferences:homeLayout.label', 'Home layout')}>
            <SelectField label={t('profilePreferences:homeLayout.label', 'Home layout')} hideLabel
              value={homeDraft} onChange={(value) => setHomeDraft(value as HomeLayout)}
              options={[
                { value: 'overview', label: t('profilePreferences:homeLayout.overview', 'Overview') },
                { value: 'focused', label: t('profilePreferences:homeLayout.focused', 'Focused') },
              ]}
              fullWidth />
          </SettingRow>
        </SettingsSection>
        <EmailOptOutSetting />
      </SettingsPage>
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => { const pending = pendingLeave; setPendingLeave(null); pending?.leave(); }}
        onKeepEditing={() => { const pending = pendingLeave; setPendingLeave(null); pending?.stay(); }}
      />
    </>
  );
};

const ProfileSettingsPage: React.FC = () => <SettingsSaveProvider><ProfileSettings /></SettingsSaveProvider>;
export default ProfileSettingsPage;
