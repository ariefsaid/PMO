// Shared primitive library — single import surface for the 6 program surfaces.
export { cn } from './cn';
export { useIsNarrow } from './useIsNarrow';
export { Icon, type IconProps } from './icons';
export { ICON_PATHS, type IconName } from './iconPaths';
export { chartTheme } from './chartTheme';

export { Button, type ButtonProps, type ButtonVariant, type ButtonSize } from './Button';
export { buttonClasses } from './buttonClasses';
export { Avatar, type AvatarProps, type AvatarSize } from './Avatar';
export { Checkbox, type CheckboxProps } from './Checkbox';
export { Switch, type SwitchProps } from './Switch';
export { TaxBasisLabel, type TaxBasisLabelProps } from './TaxBasisLabel';
export { RecordReference, type RecordReferenceProps } from './RecordReference';
export { StatusPill, Badge, type StatusVariant, type StatusPillProps, type BadgeProps } from './StatusPill';
export { Card, CardHead, CardPad, type CardProps, type CardHeadingLevel } from './Card';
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
} from './DataTable';
export { sortTableRows, cycleSort } from './dataTableSort';
export {
  useColumnVisibility,
  type ColumnChooserItem,
  type ListColumnsConfig,
} from './useColumnVisibility';
export { ColumnChooser, type ColumnChooserProps } from './ColumnChooser';
export { ViewToggle, type ViewOption, type ViewToggleProps } from './ViewToggle';
export { ProgressBar, type ProgressBarProps, type ProgressTone } from './ProgressBar';
export { ListState, type ListStateProps } from './ListState';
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
export { ToastProvider, useToast, type ToastKind } from './Toast';
export {
  ConfirmDialog,
  type ConfirmDialogProps,
  type ConfirmTone,
} from './ConfirmDialog';
export { UnsavedChangesDialog, type UnsavedChangesDialogProps } from './UnsavedChangesDialog';
export { DecisionContextSummary, type DecisionContextSummaryProps } from './DecisionContextSummary';
export { Drawer, DrawerSection, DrawerTotals, type DrawerProps, type DrawerTotalRow } from './Drawer';
export { FormLines, FormLine, FormLineFigure, type FormLinesProps, type FormLinesHead } from './FormLines';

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
export { PageHeader, type PageHeaderProps } from './PageHeader';
export { RecordHeader, type RecordHeaderProps, type PageStat } from './RecordHeader';
export { RecordShell, type RecordShellProps, type RecordTrailPart, type RecordPanelOptions } from './RecordShell';
export { RecordSection, RecordStack, type RecordSectionProps } from './RecordSection';
export { ReasonDialog, type ReasonDialogProps, type ReasonKind } from './ReasonDialog';
export { FigureScope, FigureHiddenLine, FigureHelpList } from './FigureScope';
export { HelpPopover, type HelpPopoverProps } from './HelpPopover';
export { useFigureScope, useFigureReport, type HiddenFigure, type FigureHelpEntry } from './useFigureScope';
export { RecordMenu, type RecordMenuItem, type RecordMenuProps } from './RecordMenu';
export { SectionHeader, type SectionHeaderProps } from './SectionHeader';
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
} from './ListPage';
export { ListBody, CardGrid } from './ListBody';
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
export { RecordActionZone, type RecordActionZoneProps } from './RecordActionZone';
export { MobileActionBar } from './MobileActionBar';
export { MobileDecisionBar, type MobileDecisionAction, type MobileDecisionBarProps } from './MobileDecisionBar';
export { MobileActionStrip, type MobileActionStripProps } from './MobileActionStrip';

// --- CRUD form primitives (Phase 1, crud-components §2) ---
export {
  FieldShell,
  FieldError,
  NumberField,
  FormGrid,
  FormSection,
  FormActions,
  type FieldShellProps,
  type FieldErrorProps,
  type NumberFieldProps,
  type FormGridProps,
  type FormSectionProps,
  type FormActionsProps,
} from './FormFields';
export { TextField, type TextFieldProps } from '@/src/components/blocks/fields/TextField';
export { TextArea, type TextAreaProps } from '@/src/components/blocks/fields/TextArea';
export { SelectField, type SelectFieldProps, type SelectOption } from '@/src/components/blocks/fields/SelectField';
export { DateField, type DateFieldProps } from '@/src/components/blocks/fields/DateField';
export { Combobox, type ComboboxProps, type ComboboxOption } from '@/src/components/blocks/fields/Combobox';
export { FormFooter, type FormFooterProps } from './FormFooter';
export { useMoneyInputMask } from './useMoneyInputMask';
export {
  EntityFormModal,
  type EntityFormModalProps,
  type DiscardCopy,
  type ErrorSummaryItem,
  type SubmitError,
} from './EntityFormModal';
export {
  useEntityForm,
  type UseEntityForm,
  type UseEntityFormOptions,
  type ValidateFn,
  type FieldProps,
} from './useEntityForm';
export { FilterBar, type FilterBarProps, type FilterBarFilter } from './FilterBar';
export { useUrlFilters } from './useUrlFilters';
export { parsePageParam, useClampPage } from './usePageParam';
export { useIsDesktop } from './useIsDesktop';
