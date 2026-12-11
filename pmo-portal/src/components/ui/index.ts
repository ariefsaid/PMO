// Shared primitive library — single import surface for the 6 program surfaces.
export { cn } from './cn';
export { useIsNarrow } from './useIsNarrow';
export { Icon, type IconProps } from './icons';
export { ICON_PATHS, type IconName } from './iconPaths';
export { chartTheme } from './chartTheme';

export { Button, type ButtonProps, type ButtonVariant, type ButtonSize } from './Button';
export { buttonClasses } from './buttonClasses';
export { Avatar, type AvatarProps, type AvatarSize } from '@/src/components/blocks/Avatar';
export { Checkbox, type CheckboxProps } from '@/src/components/blocks/Checkbox';
export { Switch, type SwitchProps } from '@/src/components/blocks/Switch';
export { TaxBasisLabel, type TaxBasisLabelProps } from './TaxBasisLabel';
export { RecordReference, type RecordReferenceProps } from '@/src/components/blocks/RecordReference';
export { StatusPill, Badge, type StatusVariant, type StatusPillProps, type BadgeProps } from './StatusPill';
export { Card, CardHead, CardPad, type CardProps, type CardHeadingLevel } from './Card';
export { KPITile, KPIRow, type KPIRowProps, type KPITileProps, type KPITone, type KPIDelta } from './KPITile';
export { LateText, type LateTextProps } from '@/src/components/blocks/LateText';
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
export { ViewToggle, type ViewOption, type ViewToggleProps } from '@/src/components/blocks/ViewToggle';
export { ProgressBar, type ProgressBarProps, type ProgressTone } from './ProgressBar';
export { ListState, type ListStateProps } from './ListState';
export {
  ReadState,
  type ReadStateProps,
  type ReadStateLoadingOptions,
} from '@/src/components/blocks/ReadState';
export {
  resolveReadState,
  type ReadQueryLike,
  type ReadStatePhase,
  type ResolveReadStateOptions,
} from './readStateModel';
export { WhenNearViewport, type WhenNearViewportProps } from '@/src/components/blocks/WhenNearViewport';
export { Tooltip, TOOLTIP_OPEN_DELAY_MS, type TooltipProps } from '@/src/components/blocks/Tooltip';
export { ToastProvider, useToast, type ToastKind } from './Toast';
export {
  ConfirmDialog,
  type ConfirmDialogProps,
  type ConfirmTone,
} from './ConfirmDialog';
export { UnsavedChangesDialog, type UnsavedChangesDialogProps } from './UnsavedChangesDialog';
export { DecisionContextSummary, type DecisionContextSummaryProps } from '@/src/components/blocks/DecisionContextSummary';
export { Drawer, DrawerSection, DrawerTotals, type DrawerProps, type DrawerTotalRow } from './Drawer';
export { FormLines, FormLine, FormLineFigure, type FormLinesProps, type FormLinesHead } from './FormLines';

export { Kanban, KanbanColumn, KanbanCard, type KanbanColumnProps, type KanbanCardProps, type DropState } from '@/src/components/blocks/Kanban';
export { KanbanStageIndicator, type KanbanStageItem, type KanbanStageIndicatorProps } from '@/src/components/blocks/KanbanStageIndicator';
export {
  LifecycleStepper,
  type LifecycleStep,
  type StepState,
  type LifecycleStepperProps,
} from '@/src/components/blocks/LifecycleStepper';
export { Funnel, type FunnelStage, type FunnelProps } from '@/src/components/blocks/Funnel';
export { GateNotice, type GateNoticeProps } from '@/src/components/blocks/GateNotice';
export { AccessDenied, type AccessDeniedProps } from '@/src/components/blocks/AccessDenied';
export { PageHeader, type PageHeaderProps } from './PageHeader';
export { RecordHeader, type RecordHeaderProps, type PageStat } from './RecordHeader';
export { RecordShell, type RecordShellProps, type RecordTrailPart, type RecordPanelOptions } from './RecordShell';
export { RecordSection, RecordStack, type RecordSectionProps } from './RecordSection';
export { ReasonDialog, type ReasonDialogProps, type ReasonKind } from './ReasonDialog';
export { FigureScope, FigureHiddenLine, FigureHelpList } from './FigureScope';
export { HelpPopover, type HelpPopoverProps } from '@/src/components/blocks/HelpPopover';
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
export { MobileToolbarDisclosure, type MobileToolbarDisclosureProps } from '@/src/components/blocks/MobileToolbarDisclosure';
export { tabId, tabPanelId } from './tabIds';
export { Tabs, type TabItem, type TabsProps } from '@/src/components/blocks/Tabs';
export { StatTiles, type StatTile, type StatTilesProps } from './StatTiles';
export {
  TimesheetGrid,
  type TimesheetDay,
  type TimesheetGridRow,
  type TimesheetGridProps,
} from '@/src/components/blocks/TimesheetGrid';
export { ErrBanner, type ErrBannerProps } from '@/src/components/blocks/ErrBanner';
export { ReturnedBanner, type ReturnedBannerProps } from '@/src/components/blocks/ReturnedBanner';
export { ApprovalRow, type ApprovalRowProps } from '@/src/components/blocks/ApprovalRow';
export { ProjectNameLink, type ProjectNameLinkProps } from '@/src/components/blocks/ProjectNameLink';
export { CompanyNameLink, type CompanyNameLinkProps } from '@/src/components/blocks/CompanyNameLink';
export { ContactNameLink, type ContactNameLinkProps } from '@/src/components/blocks/ContactNameLink';
export { RecordActionZone, type RecordActionZoneProps } from './RecordActionZone';
export { MobileActionBar } from './MobileActionBar';
export { MobileDecisionBar, type MobileDecisionAction, type MobileDecisionBarProps } from './MobileDecisionBar';
export { MobileActionStrip, type MobileActionStripProps } from './MobileActionStrip';

// --- CRUD form primitives (Phase 1, crud-components §2) ---
export {
  FieldShell,
  FieldError,
  TextField,
  NumberField,
  TextArea,
  SelectField,
  FormGrid,
  FormSection,
  FormActions,
  type FieldShellProps,
  type FieldErrorProps,
  type TextFieldProps,
  type NumberFieldProps,
  type TextAreaProps,
  type SelectFieldProps,
  type SelectOption,
  type FormGridProps,
  type FormSectionProps,
  type FormActionsProps,
} from './FormFields';
export { DateField, type DateFieldProps } from './DateField';
export { FormFooter, type FormFooterProps } from './FormFooter';
export { useMoneyInputMask } from './useMoneyInputMask';
export { Combobox, type ComboboxProps, type ComboboxOption } from './Combobox';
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
export { FilterBar, type FilterBarProps, type FilterBarFilter } from '@/src/components/blocks/FilterBar';
export { useUrlFilters } from './useUrlFilters';
export { parsePageParam, useClampPage } from './usePageParam';
export { useIsDesktop } from './useIsDesktop';
