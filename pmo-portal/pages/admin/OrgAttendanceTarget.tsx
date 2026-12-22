import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOptionalOrgId } from '@/src/hooks/useOrgId';
import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useAttendanceTarget, useSetAttendanceTarget } from '@/src/hooks/useAttendanceRate';
import { attendanceTargetIssue } from '@/src/lib/db/attendanceRate';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { unitCostFieldText } from '@/src/lib/stockFormat';
import { normalizeTypedDecimal } from '@/src/lib/format';

/**
 * Administration › Projects › Attendance target (#2706, FR-ATR-001..003).
 *
 * One organisation percentage. Empty (off) is a real choice and the default: until an Admin sets it, the Crews page
 * offers no rate view, so an existing organisation sees no change. The database enforces who may write it
 * (organizations' Admin-only update policy plus 1436's column grant); this control mirrors that and is UX only.
 */
const OrgAttendanceTarget: React.FC = () => {
  const org = useOptionalOrgId();
  const may = usePermission();
  return may('manage', 'attendanceTarget') ? <AttendanceEditor key={org} /> : null;
};

function AttendanceEditor() {
  const { t } = useTranslation('administration');
  const busy = useSettingsSaveBusy();
  const { toast } = useToast();
  const query = useAttendanceTarget();
  const mutation = useSetAttendanceTarget();
  const saved = query.data ?? null;
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = draft ?? (saved === null ? '' : unitCostFieldText(String(saved)));

  const parse = (): number | null => {
    const trimmed = shown.trim();
    if (trimmed === '') return null;
    // Read in the viewer's number convention; text in the other one is refused, never guessed.
    const plain = normalizeTypedDecimal(trimmed, 6);
    return plain === null ? Number.NaN : Number(plain);
  };

  const value = parse();
  const issue = attendanceTargetIssue(value);
  const validation = issue === 'range'
    ? t('administration:admin.attendanceTarget.range', 'The target runs from 0 to 100.')
    : issue === 'precision' ? t('administration:admin.attendanceTarget.precision', 'Give the target at most two decimals.') : null;

  const run = async (next: number | null) => {
    setError(null);
    if (next !== null && validation) { setError(validation); return; }
    try {
      await mutation.mutateAsync(next);
      setDraft(null);
      if (!shared) toast(t('administration:admin.attendanceTarget.saved', 'Attendance target saved'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline);
      if (shared) throw err;
    }
  };

  const shared: boolean = useSettingsSaveEntry({
    dirty: draft !== null && (!query.isSuccess || value !== saved),
    invalid: !!issue || !query.isSuccess,
    busy: mutation.isPending,
    save: () => run(value),
    reset: () => { setDraft(null); setError(null); },
  });

  return (
    <section id="attendance-target" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="attendance-target-heading">
      <div>
      <h2 id="attendance-target-heading" className="text-group font-semibold tracking-[-0.01em]">
        {t('administration:admin.attendanceTarget.title', 'Attendance target')}
      </h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">
        {t('administration:admin.attendanceTarget.helper', 'The attendance rate each crew is measured against, as a percentage. Leave it empty to keep the attendance-rate view off.')}
      </p>
      </div><div className="min-w-0">
      {query.isError ? (
        <div className="mt-3">
          <ListState variant="error" title={t('administration:admin.attendanceTarget.loadError', 'The target could not be loaded.')} onRetry={() => void query.refetch()} />
        </div>
      ) : null}
      {(!query.isError || draft !== null) && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => { event.preventDefault(); if (!shared && query.isSuccess) void run(value); }}
        >
          <div className="flex flex-col items-start gap-1">
            <TextField
              label={t('administration:admin.attendanceTarget.label', 'Target rate (%)')}
              value={shown}
              error={(shared ? validation : null) || error || undefined}
              inputMode="decimal"
              onChange={(value) => { setDraft(value); setError(null); }}
              disabled={mutation.isPending || busy}
            />
            <SettingsChangedMark changed={shared && draft !== null && (!query.isSuccess || value !== saved)} />
          </div>
          {!shared && <Button type="submit" variant="primary" disabled={mutation.isPending || !query.isSuccess || value === saved}>
            {t('administration:admin.attendanceTarget.save', 'Save target')}
          </Button>}
          {saved !== null && (
            <Button type="button" variant="outline" disabled={mutation.isPending || busy} onClick={() => { setDraft(''); setError(null); if (!shared) void run(null); }}>
              {t('administration:admin.attendanceTarget.turnOff', 'Turn off')}
            </Button>
          )}
        </form>
      )}
      {query.isSuccess && <p className="mt-2 text-control text-muted-foreground" role="status">
        {saved === null
          ? t('administration:admin.attendanceTarget.off', 'Off: the attendance-rate view is not offered.')
          : t('administration:admin.attendanceTarget.on', 'Crews are measured against this target.')}
      </p>}</div>
    </section>
  );
}

export default OrgAttendanceTarget;
