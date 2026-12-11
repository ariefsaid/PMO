// Shared primitive library — single import surface for the 6 program surfaces.
export { cn } from './cn';
export { useIsNarrow } from './useIsNarrow';
export { Icon, type IconProps } from '@/src/components/blocks/Icon';
export { ICON_PATHS, type IconName } from '@/src/components/blocks/Icon/iconPaths';
export { chartTheme } from './chartTheme';

export { Button, type ButtonProps, type ButtonVariant, type ButtonSize } from '@/src/components/blocks/ActionButton';
export { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
export { Avatar, type AvatarProps, type AvatarSize } from './Avatar';
export { Checkbox, type CheckboxProps } from './Checkbox';
export { Switch, type SwitchProps } from './Switch';
export { TaxBasisLabel, type TaxBasisLabelProps } from './TaxBasisLabel';
export { RecordReference, type RecordReferenceProps } from './RecordReference';
export { Card, CardHead, CardPad, type CardProps, type CardHeadingLevel } from '../blocks/Card';
export { KPITile, KPIRow, type KPIRowProps, type KPITileProps, type KPITone, type KPIDelta } from './KPITile';
export { LateText, type LateTextProps } from './LateText';
export { isMostUrgentLateRow } from './lateTextRows';
export {
  DataTable,
  MenuButton,
  Toolbar,
  SearchMini,
  type Column,
  type ColumnKind,
  type ColAlign,
  type SortState,
  type RowMenuItem,
  type DataTableSelection,
  type DataTableProps,
} from '@/src/components/templates/table/DataTable';
export { sortTableRows, cycleSort } from '@/src/components/templates/table/dataTableSort';
export {
  useColumnVisibility,
  type ColumnChooserItem,
  type ListColumnsConfig,
} from '@/src/components/templates/table/useColumnVisibility';
export { ColumnChooser, type ColumnChooserProps } from '@/src/components/templates/table/ColumnChooser';
export { ViewToggle, type ViewOption, type ViewToggleProps } from './ViewToggle';
export { ProgressBar, type ProgressBarProps, type ProgressTone } from './ProgressBar';
export {
  ReadState,
  type ReadStateProps,
  type ReadStateLoadingOptions,
} from './ReadState';
export {
  resolveReadState,
  type ReadQueryLike,
  type ReadStatePhase,
  type ResolveReadStateOptions,
} from './readStateModel';
export { WhenNearViewport, type WhenNearViewportProps } from './WhenNearViewport';
export { Tooltip, TOOLTIP_OPEN_DELAY_MS, type TooltipProps } from './Tooltip';
export { ToastProvider, useToast, type ToastKind } from '../blocks/Toast';
export {
  ConfirmDialog,
  type ConfirmDialogProps,
  type ConfirmTone,
} from '@/src/components/blocks/dialogs';
export { UnsavedChangesDialog, type UnsavedChangesDialogProps } from '@/src/components/blocks/dialogs';
export { DecisionContextSummary, type DecisionContextSummaryProps } from './DecisionContextSummary';
export { Drawer, DrawerSection, DrawerTotals, type DrawerProps, type DrawerTotalRow } from '../templates/Drawer';
export { FormLines, FormLine, FormLineFigure, type FormLinesProps, type FormLinesHead } from '../templates/FormLines';

export { Kanban, KanbanColumn, KanbanCard, type KanbanColumnProps, type KanbanCardProps, type DropState } from './Kanban';
export { KanbanStageIndicator, type KanbanStageItem, type KanbanStageIndicatorProps } from './KanbanStageIndicator';
export {
  LifecycleStepper,
  type LifecycleStep,
  type StepState,
  type LifecycleStepperProps,
} from './LifecycleStepper';
export { Funnel, type FunnelStage, type FunnelProps } from './Funnel';
export { GateNotice, type GateNoticeProps } from './GateNotice';
export { AccessDenied, type AccessDeniedProps } from './AccessDenied';
export { PageHeader, type PageHeaderProps } from '../templates/PageHeader';
export { RecordHeader, type RecordHeaderProps, type PageStat } from '../templates/RecordHeader';
export { RecordShell, type RecordShellProps, type RecordTrailPart, type RecordPanelOptions } from '../templates/RecordShell';
export { ReasonDialog, type ReasonDialogProps, type ReasonKind } from '@/src/components/blocks/dialogs';
export { RecordSection, RecordStack, type RecordSectionProps } from '../blocks/RecordSection';
export { FigureScope, FigureHiddenLine, FigureHelpList } from './FigureScope';
export { HelpPopover, type HelpPopoverProps } from './HelpPopover';
export { useFigureScope, useFigureReport, type HiddenFigure, type FigureHelpEntry } from './useFigureScope';
export { RecordMenu, type RecordMenuItem, type RecordMenuProps } from '../templates/RecordMenu';
export { SectionHeader, type SectionHeaderProps } from '../blocks/SectionHeader';
export {
  ListPage,
  type ListPageProps,
  type ListLayoutConfig,
  type ListSearchConfig,
  type ListViewPreset,
  type ListViewsConfig,
  type ListGroupConfig,
  type ListExportImportConfig,
  type ListShowingConfig,
  type ListSummaryConfig,
  type ListSummaryFigure,
} from '../templates/ListPage';
export { ListBody, CardGrid } from '../templates/ListBody';
export { MobileToolbarDisclosure, type MobileToolbarDisclosureProps } from './MobileToolbarDisclosure';
export { tabId, tabPanelId } from './tabIds';
export { Tabs, type TabItem, type TabsProps } from './Tabs';
export { StatTiles, type StatTile, type StatTilesProps } from './StatTiles';
export {
  TimesheetGrid,
  type TimesheetDay,
  type TimesheetGridRow,
  type TimesheetGridProps,
} from './TimesheetGrid';
export { ErrBanner, type ErrBannerProps } from './ErrBanner';
export { ReturnedBanner, type ReturnedBannerProps } from './ReturnedBanner';
export { ApprovalRow, type ApprovalRowProps } from './ApprovalRow';
export { ProjectNameLink, type ProjectNameLinkProps } from './ProjectNameLink';
export { CompanyNameLink, type CompanyNameLinkProps } from './CompanyNameLink';
export { ContactNameLink, type ContactNameLinkProps } from './ContactNameLink';
export { RecordActionZone, type RecordActionZoneProps } from '../templates/RecordActionZone';
export { MobileActionBar } from '../templates/MobileActionBar';
export { MobileDecisionBar, type MobileDecisionAction, type MobileDecisionBarProps } from '../templates/MobileDecisionBar';
export { MobileActionStrip, type MobileActionStripProps } from '../templates/MobileActionStrip';

// --- CRUD form primitives (Phase 1, crud-components §2) ---
export {
  FieldShell,
  NumberField,
  FormActions,
  type FieldShellProps,
  type NumberFieldProps,
  type FormActionsProps,
} from './FormFields';
export { FieldError, FormErrorStrip, FormGrid, FormSection, FormFooter, useEntityForm } from '@/src/components/blocks/form';
export type { FieldErrorProps, FormErrorStripProps, FormGridProps, FormSectionProps, FormFooterProps, SubmitError, UseEntityForm, UseEntityFormOptions, ValidateFn, FieldProps } from '@/src/components/blocks/form';
export { TextField, type TextFieldProps } from '@/src/components/blocks/fields/TextField';
export { TextArea, type TextAreaProps } from '@/src/components/blocks/fields/TextArea';
export { SelectField, type SelectFieldProps, type SelectOption } from '@/src/components/blocks/fields/SelectField';
export { DateField, type DateFieldProps } from '@/src/components/blocks/fields/DateField';
export { Combobox, type ComboboxProps, type ComboboxOption } from '@/src/components/blocks/fields/Combobox';
export { useMoneyInputMask } from './useMoneyInputMask';
export {
  EntityFormModal,
  type EntityFormModalProps,
  type DiscardCopy,
  type ErrorSummaryItem,
} from '../templates/EntityFormModal';
export {
export { FilterBar, type FilterBarProps, type FilterBarFilter } from './FilterBar';
export { useUrlFilters } from './useUrlFilters';
export { parsePageParam, useClampPage } from './usePageParam';
export { useIsDesktop } from './useIsDesktop';
