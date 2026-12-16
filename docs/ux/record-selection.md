# Record selection: the shared interaction contract

This contract applies to every field that stores one record from a growing list: a project, a work
order, a material, a company, a person. The shared part is `Combobox`
(`pmo-portal/src/components/blocks/fields/Combobox.tsx`). Its record wrappers (`ProjectSearchField`,
`MaterialItemCombobox`, `CompanyChoice`, `WarehouseField` and others) add the data binding only.
[`screen-rules.md`](screen-rules.md) ("Choices and entry") states the rules. This page states the
intent behind them, so a new consumer can check that it inherits the same job. The worked example is
the new material request form (`pages/MaterialRequestNew.tsx`).

## The ten answers

| # | Question | Answer for record selection | Where the screen answers it |
|---|---|---|---|
| 1 | Role | Anyone who fills a form that points at another record: a requester, a coordinator, an approver correcting a draft. | The field sits in the form of the role's own job. |
| 2 | Prior knowledge | The person knows the record by its everyday name and one fact about it (the size, the phase, the client). They may not know its code. | Search matches the name, the code and the distinguishing line. |
| 3 | Goal | Store the right record, then carry on with the form. | One field, one popup, focus returns to the field. |
| 4 | Decision | Which of several similar records is the right one. | Each option shows its name and its distinguishing line. |
| 5 | First cue | The record name, in the field and at the top of each option. | The name leads; the code or specification is muted. |
| 6 | Supplied context | The fact that tells similar records apart: code, unit, specification, client, legal name. | The option's `sub` line, and the same line in the chosen field. |
| 7 | Visual comparison | Similar records read as a column of the same name with a different second line. | Options with one name stack, so the differing part lines up. |
| 8 | On-demand detail | The full name and full line when they are cut short. | The `title` of the option and of the field. |
| 9 | Likely mistake | Choosing the wrong one of two records with the same name, or not finding a record that is missing. | The chosen field keeps the distinguishing line. An empty search names the way to get the record added. |
| 10 | Visible success | The field shows the chosen record with the line that identifies it, and the saved record shows the same identity. | The field after the choice, and the saved record's page. |

## Intent, interaction and recovery

| Part | The contract |
|---|---|
| Emotional intent | The person is sure which record they chose, and sure that an interruption did not lose their work. Nothing in the picker asks them to recall a code. |
| Interaction | Click or Enter opens the popup with the search focused. Typing narrows by name, code or line. Arrow keys move, Enter chooses, Escape closes without a change. Focus returns to the field. A disabled option stays readable and is skipped. Phone targets are at least 44 px. |
| Recovery | Loading, no match, empty list, failed read with Retry, and a saved record that is missing or unreadable each have their own message. An empty list says why it is empty and what to do. A form that holds unsaved choices keeps them across leaving and returning, and says so. |

## Inheriting this contract

A consumer inherits the contract and its proof when all of these match: the shared `Combobox`
version, a `sub` line that tells similar records apart, the record's permissions filter, the four
states above, and the same keyboard model. A consumer that differs in any of these needs its own
check. Two examples:

| Consumer | Matches? | Why |
|---|---|---|
| The project field of the material request form (`ProjectSearchField`) | Inherits | Same part, the code or legal name is its `sub` line, the server search keeps the keyboard model. |
| The work order field of the same form | Local difference, own check | Its list depends on the chosen project. Its empty state must name that dependency, so the form passes its own `emptyMessage` and has its own test. |

## Recurring patterns and where they live

| Pattern | Shared implementation | Gap |
|---|---|---|
| Discovery | Command palette (`src/components/shell/CommandPalette.tsx`), navigation registry | None named here |
| Filtering and sorting | `ListPage` toolbar, `table` (`Toolbar`, `SearchMini`), `FilterBar`, `ActiveContextFilter` | None named here |
| List to detail | `Drawer`, `RowOpenControl`, `RecordShell` | None named here |
| Creation and editing | `form`, `EntityFormModal`, `FormLines`, the field blocks | A device copy of unsaved input exists for site reports and the new material request only. There is no shared hook yet. |
| Approval | `RecordActionZone`, `ApprovalRow`, `dialogs` (`ReasonDialog`), `MobileDecisionBar`, `DecisionContextSummary` | None named here |
| Comparison | `figures`, `VarianceCell`, `ProgressCell`, the material request `PlanFigures` | None named here |
| Investigation | `EntityNameLink` and its typed links, `ActiveContextFilter`, `Drawer` | None named here |
| Monitoring | `DashboardPage`, `StatTiles`, `FigureCard`, `ListPageSummary` | None named here |
| Timelines | `ActivityTimeline`, `RecordActivity`, `LifecycleStepper`, the ReUI gantt and calendar | None named here |
| Bulk operations | `table` row selection, `Checkbox` mixed state, `ListPage` `bulkBar` slot | No shared bulk action bar: each screen builds its own. |
| Empty, loading, failure | `ListState`, `ReadState`, `RecordEmptyState`, the `Combobox` states | None named here |
| Recovery | `Combobox` retry and missing-record states, `ErrBanner`, `ReturnedBanner`, `UnsavedChangesDialog` | See creation and editing. |
| Notifications | `NotificationBell`, `NotificationItem`, `Toast` | None named here |
| Handovers | The missing-material request (a notification that opens the maintainer's form with the name filled in) | Only material has this route from a picker. |
| Mobile | `MobileActionBar`, `MobileDecisionBar`, table cards at 390 px, the 44 px rule | None named here |
