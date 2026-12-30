import React, { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TimesheetGridRow } from '@/src/components/blocks/TimesheetGrid';
import { useToast } from '@/src/components/blocks/Toast';
import type { TimesheetWithEntries, TimesheetEntryWithProject } from '@/src/lib/db/timesheets';
import type { ProjectPickerOption } from '@/src/lib/db/projects';
import type { useTimesheetEntryMutations } from '@/src/hooks/useTimesheetEntries';
import type { useTimesheetMutations } from '@/src/hooks/useTimesheetApproval';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { type EditRow, computeTotals, diffEntries, editRowId, hasDuplicateRowKeys, timesheetRowKey, rebaseSavedRows, gridIsValid, parseHourCell, saveToastForChangeCount } from '@/src/lib/timesheet-edit';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatDayRange, formatDayYear, formatNumberExact, formatNumberMax2 } from '@/src/lib/format';
import { timesheetActions } from '@/src/lib/db/timesheetTransition';
import { dayKey, planCopyLastWeekRows, weekSaveState } from './timesheetWeekModel';
import { TimesheetStatus } from '../../types';

type Props = {
  currentTimesheet: TimesheetWithEntries | null;
  currentWeekEntries: TimesheetEntryWithProject[];
  gridRows: TimesheetGridRow[];
  weekDates: Date[];
  weekStartDate: Date;
  weekStartString: string;
  allProjects: ProjectPickerOption[] | undefined;
  signedInUserId: string | undefined;
  currentDate: Date;
  setCurrentDate: (date: Date) => void;
  /** LAST week's entries (already resolved by the page from the same repository list) — the copy source. */
  lastWeekEntries: TimesheetEntryWithProject[];
  entryMutations: ReturnType<typeof useTimesheetEntryMutations>;
  submit: ReturnType<typeof useTimesheetMutations>['submit'];
  /** Who the week goes to (the person's line manager), when known: the confirmation says it. */
  approverName?: string | null;
};

export function useTimesheetWeekEditor({ currentTimesheet, currentWeekEntries, gridRows, weekDates, weekStartDate, weekStartString, allProjects, signedInUserId, currentDate, setCurrentDate, lastWeekEntries, entryMutations, submit, approverName }: Props) {
  const { t } = useTranslation(['common', 'timesheets']);
  const { toast } = useToast();
  const { saveWeek, deleteRow, isReconciling, reconciledDelete } = entryMutations;
  const submittingRef = useRef(false);
  // A save resolves with its sheet id before the invalidated week query is guaranteed to refetch.
  // Retain ids by week so another Save or Submit during that gap updates the created Draft.
  const savedSheetIds = useRef(new Map<string, string>());
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const weekDateStrings = useMemo(() => weekDates.map((date) => dayKey(date)), [weekDates]);
  // AC-IFW-TASKS-02: consume ?project=<id> from the URL (set by MyTasks "Log time" link).
  // Declared before the seedRows/seedKey block so the reseed can re-include the prefilled
  // project when the seedKey transitions (e.g. sheets resolves AFTER projects — the common case
  // for an active engineer with a saved draft). `prefillApplied` tracks the last applied id
  // so we do not re-add the project on subsequent non-seedKey-changing renders.
  const [searchParams] = useSearchParams();
  const prefillProjectId = searchParams.get('project');
  const prefillApplied = React.useRef<string | null>(null);
  // Only a newly prefilled row may receive this one-shot default. Any edit or deletion cancels it.
  const prefillDefault = useRef<{ rowId: string; projectId: string; week: string } | null>(null);
  if (prefillDefault.current && prefillDefault.current.week !== weekStartString) prefillDefault.current = null;

  // Seed the in-memory edit state from the last-fetched server grid. Re-seed ONLY when the
  // week, sheet identity, or sheet editability changes — NOT when entry content changes.
  // Keying on entry content would let every post-mutation invalidation refetch (the async
  // onSuccess after Save/Delete) re-seed and clobber unsaved local edits (e.g. delete a row,
  // re-add a project + type hours, then have the delete's refetch wipe the re-added row).
  // Week navigation, the none→real draft-id transition on first Save, and Draft→Submitted all
  // change this key and still correctly re-seed; a same-week post-mutation refetch does not.
  const seedRows = useMemo<EditRow[]>(
    () =>
      gridRows.map((r) => {
        const rowEntries = currentWeekEntries.filter((e) => timesheetRowKey(e.project_id, e.work_order_id, e.discipline_id) === r.id);
        const attribution = { workOrderId: r.workOrderId ?? null, disciplineId: r.disciplineId ?? null };
        return {
          id: r.id,
          project_id: r.projectId ?? r.id,
          project: r.project,
          code: r.code,
          hours: r.hours.map((h) => (h === 0 ? '' : formatNumberExact(h))),
          note: rowEntries.find((e) => (e.notes ?? '') !== '')?.notes ?? '',
          attribution,
          originalAttribution: attribution,
          originalEntries: rowEntries.map((e) => ({ id: e.id, entry_date: e.entry_date, hours: e.hours, notes: e.notes ?? null,
            work_order_id: e.work_order_id ?? null, discipline_id: e.discipline_id ?? null })),
        };
      }),
    [gridRows, currentWeekEntries]
  );
  const seedKey = useMemo(
    () =>
      `${currentTimesheet?.id ?? 'none'}|${currentTimesheet?.status ?? 'none'}|${weekStartString}`,
    [currentTimesheet?.id, currentTimesheet?.status, weekStartString]
  );
  const [editRows, setEditRows] = useState<EditRow[]>(seedRows);
  // #2559: the edit buffer (by identity) that last saved / failed. Any later edit or reseed (a week
  // change) yields a new buffer, so these states are per-week and end at the next edit.
  const [savedRows, setSavedRows] = useState<EditRow[] | null>(null);
  const [failedRows, setFailedRows] = useState<EditRow[] | null>(null);
  const [staleSeedKey, setStaleSeedKey] = useState<string | null>(null);
  const staleWeek = staleSeedKey === seedKey;
  const lastSeedKey = useRef<string | null>(null);
  if (lastSeedKey.current !== seedKey) {
    lastSeedKey.current = seedKey;
    if (staleSeedKey !== null) setStaleSeedKey(null);
    // AC-IFW-TASKS-02 reseed-survival: when the seedKey transitions (e.g. the saved draft
    // arrives from the server after the prefill effect already ran), the prefilled project
    // would be dropped from editRows because seedRows only reflects the server state.
    // Re-include the prefilled project in the reseed target if:
    //   (a) a prefill was already applied (prefillApplied.current === prefillProjectId),
    //   (b) the project is a valid Ongoing Project in allProjects, AND
    //   (c) the project is not already present in seedRows (not yet saved to the server).
    let nextRows = seedRows;
    if (
      prefillProjectId &&
      prefillApplied.current === prefillProjectId &&
      allProjects &&
      !seedRows.some((r) => r.project_id === prefillProjectId)
    ) {
      const proj = allProjects.find(
        (p) => p.id === prefillProjectId && p.status === 'Ongoing Project',
      );
      if (proj) {
        nextRows = [
          ...seedRows,
          editRows.find((row) => editRowId(row) === proj.id && row.project_id === proj.id) ?? {
            id: proj.id,
            project_id: proj.id,
            originalEntries: [],
            project: projectDisplayName(proj),
            code: proj.code,
            hours: ['', '', '', '', '', '', ''],
            note: '',
          },
        ];
      }
    }
    if (editRows !== nextRows) setEditRows(nextRows);
  }

  // Once a successful save has appeared in the server read, rebase the saved rows without
  // replacing edits typed while the request was in flight. Until then their original cell ids
  // and keys remain available to reject stale writes.
  React.useEffect(() => {
    if (!savedRows) return;
    const checkRows = savedRows.map((r) => ({ ...r, originalEntries: undefined, originalAttribution: r.attribution }));
    const server = currentWeekEntries.map((e) => ({ id: e.id, project_id: e.project_id, entry_date: e.entry_date,
      hours: e.hours, notes: e.notes, work_order_id: e.work_order_id, discipline_id: e.discipline_id }));
    const remaining = diffEntries(checkRows, weekDateStrings, server, currentTimesheet?.id ?? '');
    if (remaining.upserts.length || remaining.deletes.length) return;
    // Matching values alone do not prove identity: another session may have deleted and
    // recreated a cell with the same values. Never rebase onto that replacement silently.
    for (const row of savedRows) {
      for (const [day, raw] of row.hours.entries()) {
        if (!(parseHourCell(raw).value > 0)) continue;
        const date = weekDateStrings[day];
        const expectedId = row.originalEntries?.find((entry) => entry.entry_date === date)?.id ?? row.newCellIds?.[date];
        const fetched = currentWeekEntries.find((entry) => entry.entry_date === date &&
          timesheetRowKey(entry.project_id, entry.work_order_id, entry.discipline_id) ===
            timesheetRowKey(row.project_id, row.attribution?.workOrderId, row.attribution?.disciplineId));
        if (expectedId && fetched?.id !== expectedId) return;
      }
    }
    setEditRows((rows) => {
      let changed = false;
      const next = rows.map((r) => {
        const saved = savedRows.find((item) => editRowId(item) === editRowId(r));
        if (!saved) return r;
        const key = timesheetRowKey(saved.project_id, saved.attribution?.workOrderId, saved.attribution?.disciplineId);
        const cells = currentWeekEntries.filter((e) => timesheetRowKey(e.project_id, e.work_order_id, e.discipline_id) === key)
          .map((e) => ({ id: e.id, entry_date: e.entry_date, hours: e.hours, notes: e.notes ?? null,
            work_order_id: e.work_order_id ?? null, discipline_id: e.discipline_id ?? null }));
        if (JSON.stringify(r.originalAttribution) === JSON.stringify(saved.attribution) &&
            JSON.stringify(r.originalEntries) === JSON.stringify(cells)) return r;
        changed = true;
        return { ...r, originalAttribution: saved.attribution, originalEntries: cells };
      });
      return changed ? next : rows;
    });
  }, [savedRows, currentWeekEntries, weekDateStrings, currentTimesheet?.id]);

  // Server entries shaped for diffEntries (id/project/date/hours/notes per cell). `notes` lets the
  // diff detect a note-only edit (hours unchanged) and re-upsert it instead of silently dropping it.
  const serverEntriesForDiff = useMemo(
    () =>
      currentWeekEntries.map((e) => ({
        id: e.id,
        project_id: e.project_id,
        entry_date: e.entry_date,
        hours: e.hours,
        notes: e.notes ?? null,
        work_order_id: e.work_order_id ?? null,
        discipline_id: e.discipline_id ?? null,
      })),
    [currentWeekEntries]
  );

  // A project can appear in more than one attributed row.
  const pickerOptions = useMemo(
    () =>
      (allProjects ?? [])
        .filter((p) => p.status === 'Ongoing Project')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [allProjects]
  );

  // Live invalid-cell set (color-not-only: drives border + inline alert + aria-invalid).
  const invalidCells = useMemo(() => {
    const set = new Set<string>();
    editRows.forEach((r) => {
      r.hours.forEach((cell, i) => {
        if (!parseHourCell(cell).valid) set.add(`${editRowId(r)}:${i}`);
      });
    });
    return set;
  }, [editRows]);
  const duplicateRows = useMemo(() => hasDuplicateRowKeys(editRows), [editRows]);
  const editValid = useMemo(() => gridIsValid(editRows) && !duplicateRows, [editRows, duplicateRows]);
  // The week's totals from edited (string) state — invalid cells gate to 0 — via the same pure
  // selector the grid footer uses, so the header weekly total and the footer grand total agree
  // (no inline raw double-reduce that would count an invalid "25" as 25). FR-TSE-013.
  const editTotals = useMemo(() => computeTotals(editRows), [editRows]);

  // Edited rows shaped for TimesheetGrid (numeric hours for display) + the note map.
  const editGridRows = useMemo<TimesheetGridRow[]>(
    () => editRows.map((r) => {
      const key = timesheetRowKey(r.project_id, r.attribution?.workOrderId, r.attribution?.disciplineId);
      const source = currentWeekEntries.find((entry) => timesheetRowKey(entry.project_id, entry.work_order_id, entry.discipline_id) === key);
      const workOrderLabel = source?.work_order ? [source.work_order.wo_number, source.work_order.title].filter(Boolean).join(' · ') : '';
      return {
        id: editRowId(r), projectId: r.project_id, project: r.project,
        projectLegalName: (allProjects ?? []).find((p) => p.id === r.project_id)?.name,
        code: r.code, hours: r.hours.map((c) => parseHourCell(c).value || 0),
        ...(workOrderLabel ? { workOrderLabel } : {}),
        ...(source?.discipline?.name ? { disciplineLabel: source.discipline.name } : {}),
      };
    }),
    [editRows, allProjects, currentWeekEntries]
  );
  const editNotes = useMemo(
    () => Object.fromEntries(editRows.map((r) => [editRowId(r), r.note])),
    [editRows]
  );
  const editRawHours = useMemo(
    () => Object.fromEntries(editRows.map((r) => [editRowId(r), r.hours])),
    [editRows]
  );

  // ENG-1 starts once per week, at the first hour entered or the first ask to submit.
  const jobStartedWeek = useRef<string | null>(null);
  const startWeekJob = () => {
    if (jobStartedWeek.current === weekStartString) return;
    jobStartedWeek.current = weekStartString;
    safeTrack(() => trackJobStarted('ENG-1', 'CF-FC-6'));
  };
  const cancelPrefillDefault = (rowId: string) => {
    if (prefillDefault.current?.rowId === rowId) prefillDefault.current = null;
  };
  const setCell = (rowId: string, dayIndex: number, raw: string) => {
    cancelPrefillDefault(rowId);
    if (raw.trim() !== '') startWeekJob();
    setEditRows((rows) =>
      rows.map((r) =>
        editRowId(r) === rowId
          ? { ...r, hours: r.hours.map((c, i) => (i === dayIndex ? raw : c)),
              newCellIds: !r.originalEntries?.some((entry) => entry.entry_date === weekDateStrings[dayIndex]) && raw.trim()
                ? { ...r.newCellIds, [weekDateStrings[dayIndex]]: r.newCellIds?.[weekDateStrings[dayIndex]] ?? crypto.randomUUID() }
                : r.newCellIds }
          : r
      )
    );
  };
  const setNote = (rowId: string, note: string) => {
    cancelPrefillDefault(rowId);
    setEditRows((rows) => rows.map((r) => (editRowId(r) === rowId ? { ...r, note } : r)));
  };
  // #2517: a row's work order and discipline, saved with the row's lines on the next Save.
  const setAttribution = (rowId: string, attribution: NonNullable<EditRow['attribution']>) => {
    cancelPrefillDefault(rowId);
    setEditRows((rows) => rows.map((r) => (editRowId(r) === rowId ? { ...r, id: editRowId(r), attribution } : r)));
  };
  const resolvePrefillDefault = (projectId: string, orders: Array<{ id: string; status: string }>) => {
    const pending = prefillDefault.current;
    if (!pending || pending.projectId !== projectId || pending.week !== weekStartString) return;
    prefillDefault.current = null;
    if (orders.length !== 1 || orders[0].status === 'Cancelled') return;
    setEditRows((rows) => rows.map((row) => editRowId(row) === pending.rowId && row.project_id === projectId && !row.attribution?.workOrderId
      ? { ...row, id: pending.rowId, attribution: { workOrderId: orders[0].id, disciplineId: row.attribution?.disciplineId ?? null } }
      : row));
  };
  const rowAttributions = editRows.map((r, i) => ({
    projectLegalName: editGridRows[i].projectLegalName,
    code: r.code,
    rowId: editRowId(r),
    projectId: r.project_id,
    project: r.project,
    attribution: r.attribution ?? { workOrderId: null, disciplineId: null },
  }));
  const addProject = (projectId: string, attribution: NonNullable<EditRow['attribution']> = { workOrderId: null, disciplineId: null }) => {
    const proj = (allProjects ?? []).find((p) => p.id === projectId);
    if (!proj || proj.status !== 'Ongoing Project') return;
    setEditRows((rows) => [
      ...rows,
      {
        id: rows.some((r) => editRowId(r) === proj.id) ? crypto.randomUUID() : proj.id,
        project_id: proj.id,
        originalEntries: [],
        project: projectDisplayName(proj),
        code: proj.code,
        hours: ['', '', '', '', '', '', ''],
        note: '',
        attribution,
      },
    ]);
  };

  // AC-IFW-TASKS-02 prefill effect: run once per param value after allProjects loads.
  // Guard: only Ongoing Project rows are valid timesheet projects (matches picker filter);
  // unknown or non-active ids do not produce a prefilled row.
  // The reseed-survival fix above handles the case where this effect fires BEFORE the
  // server draft arrives — the reseed block re-appends the prefilled row when seedKey changes.
  React.useEffect(() => {
    if (
      !prefillProjectId ||
      !allProjects ||
      allProjects.length === 0 ||
      prefillApplied.current === prefillProjectId
    ) {
      return;
    }
    prefillApplied.current = prefillProjectId;
    if (!editRows.some((row) => row.project_id === prefillProjectId)) {
      prefillDefault.current = { rowId: prefillProjectId, projectId: prefillProjectId, week: weekStartString };
      addProject(prefillProjectId);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- addProject and editRows are read in the render where the param or project list changes, and prefillApplied stops a second run
  }, [prefillProjectId, allProjects]);

  // Delete-row confirm (mandatory destructive ConfirmDialog — FR-TSE-008/009).
  const [confirmDeleteRowId, setConfirmDeleteRowId] = useState<string | null>(null);
  const rowToDelete = editRows.find((r) => editRowId(r) === confirmDeleteRowId) ?? null;
  const pendingDeletedRow = useRef<{ sheetId: string; row: EditRow } | null>(null);
  React.useEffect(() => {
    const pending = pendingDeletedRow.current;
    if (!pending || !reconciledDelete || reconciledDelete.timesheetId !== pending.sheetId) return;
    pendingDeletedRow.current = null;
    if (reconciledDelete.entries.length === 0) return;
    setEditRows((rows) => rows.some((row) => editRowId(row) === editRowId(pending.row))
      ? rows
      : [...rows, pending.row]);
  }, [reconciledDelete]);
  const confirmDeleteRow = () => {
    if (!confirmDeleteRowId || isReconciling || deleteRow.isPending) return;
    const rowIdToDelete = confirmDeleteRowId;
    const targetRow = editRows.find((r) => editRowId(r) === rowIdToDelete);
    const persistedEntryIds = (targetRow?.originalEntries ?? []).map((e) => e.id);
    setConfirmDeleteRowId(null);

    if (persistedEntryIds.length === 0) {
      // Unsaved row — remove from edit state only (no server write needed).
      setEditRows((rows) => rows.filter((r) => editRowId(r) !== rowIdToDelete));
      return;
    }

    // Capture the row before removal so we can restore it on failure.
    const removedRow = editRows.find((r) => editRowId(r) === rowIdToDelete);
    if (removedRow && currentTimesheet) pendingDeletedRow.current = { sheetId: currentTimesheet.id, row: removedRow };

    // Remove optimistically from edit state; restore on server error (resilience F5).
    setEditRows((rows) => rows.filter((r) => editRowId(r) !== rowIdToDelete));
    deleteRow.mutate(
      { timesheetId: currentTimesheet!.id, weekStartDate: weekStartString, entryIds: persistedEntryIds,
        deletePreconditions: (targetRow?.originalEntries ?? []).map((e) => ({ id: e.id, project_id: targetRow!.project_id,
          entry_date: e.entry_date, original_work_order_id: e.work_order_id, original_discipline_id: e.discipline_id,
          original_hours: e.hours, original_notes: e.notes })) },
      {
        onSuccess: () => {
          pendingDeletedRow.current = null;
          toast(t('timesheets.toast.rowDeleted.headline', 'Row deleted'),
            t('timesheets.toast.rowDeleted.detail', 'Removed this project from the week'), 'success');
        },
        onError: (err) => {
          toast(t('timesheets.toast.deleteFailed', 'Delete failed'), classifyMutationError(err).detail, 'warning');
        },
      }
    );
  };

  // Save (explicit commit — FR-TSE-011/012/016). Builds the diff, calls saveWeek.
  const commitSave = () => {
    if (!editValid || saveWeek.isPending || isReconciling || deleteRow.isPending) return;
    const currentTimesheetId = currentTimesheet?.id ?? savedSheetIds.current.get(weekStartString) ?? null;
    const diff = diffEntries(
      editRows,
      weekDateStrings,
      serverEntriesForDiff,
      currentTimesheetId ?? ''
    );
    const changeCount = diff.upserts.length + diff.deletes.length;
    // Suppress the no-op: 0 changes never toasts a fake "0 changes saved" success — it reports an
    // honest info "Nothing to save", and we skip the write entirely (AC-IXD-TS-003, OD-UX-1).
    if (changeCount === 0) {
      toast(...saveToastForChangeCount(0, t));
      return;
    }
    const savedBuffer = editRows;
    setFailedRows(null);
    saveWeek.mutate(
      { currentTimesheetId, weekStartDate: weekStartString, diff },
      {
        // Quiet success toast; the user stays on the editable grid (no view/navigation change).
        onSuccess: (sheetId) => {
          savedSheetIds.current.set(weekStartString, sheetId);
          setStaleSeedKey(null);
          safeTrack(() => trackJobDone('CF-PM-2'));
          setEditRows((rows) => rebaseSavedRows(rows, savedBuffer, diff));
          setSavedRows(savedBuffer);
          toast(...saveToastForChangeCount(changeCount, t));
        },
        // The edits stay in the buffer; the status line says so and the toast names the reason.
        onError: (err: unknown) => {
          setFailedRows(savedBuffer);
          if ((err as { code?: string } | null)?.code === '40001') setStaleSeedKey(seedKey);
          toast(t('timesheets.toast.saveFailed', 'Save failed'), classifyMutationError(err).detail, 'warning');
        },
      }
    );
  };

  // UX-063: unsaved = the edit buffer differs from the server week (same diff Save commits).
  const dirty = useMemo(() => {
    const d = diffEntries(editRows, weekDateStrings, serverEntriesForDiff, currentTimesheet?.id ?? '');
    return d.upserts.length + d.deletes.length > 0;
  }, [editRows, weekDateStrings, serverEntriesForDiff, currentTimesheet?.id]);
  // Save intentionally commits only valid, persisted-shape rows. Keep the raw buffer guarded too:
  // text such as "8h" or a newly picked project with no valid hours cannot be saved, but leaving
  // still loses what the user typed.
  const visibleBuffer = (rows: EditRow[]) => rows.map(({ project_id, attribution, hours, note }) => ({ project_id, attribution, hours, note }));
  const hasUnsavedBuffer = dirty || JSON.stringify(visibleBuffer(editRows)) !== JSON.stringify(visibleBuffer(seedRows));

  const saveState = weekSaveState({
    reconciling: deleteRow.isPending || isReconciling,
    saving: saveWeek.isPending,
    invalid: !editValid,
    failed: failedRows === editRows,
    saved: savedRows === editRows || Boolean(savedRows && !dirty && savedRows.length === editRows.length && savedRows.every((r) => editRows.some((e) => editRowId(e) === editRowId(r)))),
    dirty,
    hasEntries: currentWeekEntries.length > 0,
  });

  const weeklyTotal = useMemo(
    () => currentWeekEntries.reduce((sum, e) => sum + e.hours, 0),
    [currentWeekEntries]
  );

  // ── Copy last week (draft weeks; pure plan + buffer seed, committed via the explicit Save) ──
  const lastWeekDateStrings = useMemo(
    () =>
      weekDates.map((d) => {
        const shifted = new Date(d);
        shifted.setDate(shifted.getDate() - 7);
        return dayKey(shifted);
      }),
    [weekDates]
  );
  // The picker refuses non-Ongoing projects — a copy must not resurrect an archived one. While
  // allProjects is still loading the source is empty (the page disables the control meanwhile).
  const copySource = useMemo(() => {
    const ongoing = new Set(
      (allProjects ?? []).filter((p) => p.status === 'Ongoing Project').map((p) => p.id)
    );
    return lastWeekEntries.filter((e) => ongoing.has(e.project_id));
  }, [lastWeekEntries, allProjects]);
  const copyPlan = useMemo(
    () =>
      planCopyLastWeekRows(
        copySource,
        lastWeekDateStrings,
        editRows,
        t('timesheets.unknownProject', 'Unknown Project')
      ),
    [copySource, lastWeekDateStrings, editRows, t]
  );
  const copyLastWeek = () => {
    if (copyPlan.addedCount === 0) return; // dead-click guard: nothing new to bring over
    setEditRows(copyPlan.rows.map((row) => ({ ...row,
      newCellIds: Object.fromEntries(row.hours.flatMap((hours, i) => hours.trim() && !row.originalEntries?.some((entry) => entry.entry_date === weekDateStrings[i])
        ? [[weekDateStrings[i], row.newCellIds?.[weekDateStrings[i]] ?? crypto.randomUUID()] as [string, string]] : [])),
    })));
    toast(
      t('timesheets:copyLastWeek.toastHeadline', 'Rows copied from last week'),
      t('timesheets:copyLastWeek.toastDetail', 'Review the copied hours, then save the week.'),
      'success'
    );
  };

  const [pendingWeekDelta, setPendingWeekDelta] = useState<number | null>(null);
  const moveWeek = (delta: number) => {
    const next = new Date(currentDate);
    next.setDate(next.getDate() + delta * 7);
    setCurrentDate(next);
  };
  const stepWeek = (delta: number) => {
    if (deleteRow.isPending || isReconciling || saveWeek.isPending || submit.isPending) return;
    if (hasUnsavedBuffer) setPendingWeekDelta(delta);
    else moveWeek(delta);
  };

  // One month and the year, as drawn: "21 – 27 Dec 2026". A week across two months names both: "29 Dec – 4 Jan 2027".
  const weekEnd = weekDates[6];
  const weekRangeLabel = weekStartDate.getMonth() === weekEnd.getMonth() && weekStartDate.getFullYear() === weekEnd.getFullYear()
    ? `${weekStartDate.getDate()} – ${formatDayYear(weekEnd)}`
    : `${formatDayRange(weekStartDate, weekEnd).split(' – ')[0]} – ${formatDayYear(weekEnd)}`;

  // Submit affordance (FR-TS-004): only the owner of a Draft sheet for this week.
  const isOwner = currentTimesheet?.user_id === signedInUserId;
  const actions = currentTimesheet
    ? timesheetActions(currentTimesheet.status as TimesheetStatus, Boolean(isOwner), false)
    : { submit: false, approve: false, reject: false };

  // OD-W3-1 (AC-W3-O1): Submit is enabled when EITHER:
  //   (a) a Draft with at least one PERSISTED entry exists (legacy: clean/already-saved), OR
  //   (b) the edit buffer has valid hours (dirty week — Submit auto-saves first then submits).
  // This eliminates the 3-step Save→Submit→Confirm for a fresh/dirty week.
  // The buffer having hours is detected via editValid && editRows.some(r => r.hours.some(h => h !== ''))
  // (equivalent: editTotals.weekly > 0 since invalid cells count as 0 and empty cells count as 0).
  const editBufferHasHours = editValid && editTotals.weekly > 0;
  // canSubmit covers BOTH the already-saved path and the auto-save-first path — but is gated on
  // `editValid` (review minor): if the visible buffer is dirty-but-INVALID (e.g. a 25h cell), do
  // NOT offer Submit against the stale persisted data and silently discard the edits; force the
  // user to fix/clear the invalid cell first (the grid shows the validation, Save stays disabled).
  const canSubmit =
    editValid && ((actions.submit && currentWeekEntries.length > 0) || editBufferHasHours);

  // OD-W3-1 (AC-W3-O1): commit the week for approval.
  //
  // If the edit buffer has unsaved valid changes (dirty), run saveWeek.mutateAsync first to
  // persist them (and create the Draft if none exists). saveWeek returns the resolved sheet id
  // so we can submit immediately — no poll/setTimeout required.
  //
  // If the buffer is clean (no diff vs. server), skip the save and submit the already-persisted
  // sheet directly (no-op-save suppression preserved).
  //
  // The confirm dialog still gates the action (consequential write), the RPC contract
  // (submit_timesheet { id }) is preserved, and the seedKey re-seed-race guard is unchanged.
  const commitSubmit = async () => {
    // Re-entrancy guard (review fix): block a synchronous double-click on the confirm before the
    // first save/submit's `isPending` becomes observable. Cleared in EVERY terminal path below
    // (save-error, no-sheet, submit success, submit error) — NOT in a finally, because the trailing
    // `submit.mutate` is fire-and-forget, so the ref must stay held until that mutation settles.
    if (submittingRef.current || !editValid || saveWeek.isPending || isReconciling || deleteRow.isPending) return;
    submittingRef.current = true;
    let sheetId = currentTimesheet?.id ?? savedSheetIds.current.get(weekStartString) ?? null;

    // Compute the diff to detect dirty state (mirrors commitSave logic).
    const diff = diffEntries(
      editRows,
      weekDateStrings,
      serverEntriesForDiff,
      sheetId ?? '',
    );
    const changeCount = diff.upserts.length + diff.deletes.length;

    if (changeCount > 0 && editValid) {
      // Dirty + valid: auto-save first, get the resolved sheet id.
      try {
        sheetId = await saveWeek.mutateAsync({
          currentTimesheetId: sheetId,
          weekStartDate: weekStartString,
          diff,
        });
        savedSheetIds.current.set(weekStartString, sheetId);
        setStaleSeedKey(null);
        setEditRows((rows) => rebaseSavedRows(rows, editRows, diff));
        setSavedRows(editRows);
      } catch (err: unknown) {
        // Auto-save failed — don't attempt the submit; surface the error.
        submittingRef.current = false;
        setConfirmSubmit(false);
        setFailedRows(editRows);
        if ((err as { code?: string } | null)?.code === '40001') setStaleSeedKey(seedKey);
        toast(
          t('timesheets.toast.saveFailed', 'Save failed'),
          classifyMutationError(err).detail,
          'warning',
        );
        return;
      }
    }

    if (!sheetId) {
      // Shouldn't happen if canSubmit is guarded correctly, but defend gracefully.
      submittingRef.current = false;
      setConfirmSubmit(false);
      return;
    }

    submit.mutate(
      { id: sheetId },
      {
        onSuccess: () => {
          submittingRef.current = false;
          setConfirmSubmit(false);
          safeTrack(() => trackJobDone('ENG-1', 'ENG-2', 'CF-FC-6'));
          // What was sent and to whom, so the tap is never silent: the week, its hours, the person it went to.
          const sentHours = formatNumberMax2(editTotals.weekly);
          toast(
            t('timesheets.toast.submitted.headline', 'Timesheet submitted'),
            approverName
              ? t('timesheets:toast.submitted.detailTo', { defaultValue: '{{hours}} hours for {{week}} sent to {{name}} for approval', hours: sentHours, week: weekRangeLabel, name: approverName })
              : t('timesheets.toast.submitted.detail', 'Sent to your line manager for approval'),
            'success',
          );
        },
        onError: (err: unknown) => {
          submittingRef.current = false;
          setConfirmSubmit(false);
          const { headline, detail } = classifyMutationError(err);
          toast(headline, detail, 'warning');
        },
      },
    );
  };

  return {
    view: { prefillDefault: prefillDefault.current, pickerOptions, invalidCells, editValid, duplicateRows, editTotals, editGridRows, editNotes, rowAttributions,
      editRawHours, rowToDelete, dirty, hasUnsavedBuffer, weeklyTotal, pendingWeekDelta, weekRangeLabel,
      isOwner, editBufferHasHours, canSubmit, confirmSubmit, saveState, staleWeek,
      copyPlan: { addedCount: copyPlan.addedCount, lastWeekHasRows: copySource.length > 0 } },
    actions: { setCell, setNote, setAttribution, resolvePrefillDefault, addProject, copyLastWeek, requestDelete: (rowId: string) => { cancelPrefillDefault(rowId); setConfirmDeleteRowId(rowId); },
      cancelDelete: () => setConfirmDeleteRowId(null), confirmDeleteRow, commitSave,
      stepWeek, cancelWeekChange: () => setPendingWeekDelta(null),
      confirmWeekChange: () => { if (pendingWeekDelta !== null) moveWeek(pendingWeekDelta); setPendingWeekDelta(null); },
      requestSubmit: () => { startWeekJob(); setConfirmSubmit(true); }, cancelSubmit: () => setConfirmSubmit(false), commitSubmit },
  };
}
