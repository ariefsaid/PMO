export { cn } from '@/src/lib/ui/cn';
export { useIsNarrow } from '@/src/hooks/useIsNarrow';
export { Icon, type IconProps } from '@/src/components/blocks/Icon';
export { ICON_PATHS, type IconName } from '@/src/components/blocks/Icon/iconPaths';
export { chartTheme } from './chartTheme';
export { Kanban, KanbanColumn, KanbanCard, type KanbanColumnProps, type KanbanCardProps, type DropState } from '@/src/components/blocks/Kanban';
export { KanbanStageIndicator, type KanbanStageItem, type KanbanStageIndicatorProps } from '@/src/components/blocks/KanbanStageIndicator';
export { Avatar, type AvatarProps, type AvatarSize } from '@/src/components/blocks/Avatar';
export { Checkbox, type CheckboxProps } from '@/src/components/blocks/Checkbox';
export { Switch, type SwitchProps } from '@/src/components/blocks/Switch';
export { Button, type ButtonProps, type ButtonVariant, type ButtonSize } from '@/src/components/blocks/ActionButton';
export { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
export { TaxBasisLabel, type TaxBasisLabelProps } from './TaxBasisLabel';
export { RecordReference, type RecordReferenceProps } from '@/src/components/blocks/RecordReference';
export { Card, CardHead, CardPad, type CardProps, type CardHeadingLevel } from '../blocks/Card';
export { KPITile, KPIRow, type KPIRowProps, type KPITileProps, type KPITone, type KPIDelta } from './KPITile';
<<<<<<< HEAD
export { LateText, type LateTextProps } from '@/src/components/blocks/LateText';
export { isMostUrgentLateRow } from './lateTextRows';
export { FilterBar, type FilterBarProps, type FilterBarFilter } from '@/src/components/blocks/FilterBar';
export { sortTableRows, cycleSort } from '@/src/components/templates/table/dataTableSort';
export { ViewToggle, type ViewOption, type ViewToggleProps } from '@/src/components/blocks/ViewToggle';
export { ColumnChooser, type ColumnChooserProps } from '@/src/components/templates/table/ColumnChooser';
export { ProgressBar, type ProgressBarProps, type ProgressTone } from './ProgressBar';
export { WhenNearViewport, type WhenNearViewportProps } from '@/src/components/blocks/WhenNearViewport';
export { Tooltip, TOOLTIP_OPEN_DELAY_MS, type TooltipProps } from '@/src/components/blocks/Tooltip';
export { ToastProvider, useToast, type ToastKind } from '../blocks/Toast';
export { DecisionContextSummary, type DecisionContextSummaryProps } from '@/src/components/blocks/DecisionContextSummary';
export { UnsavedChangesDialog, type UnsavedChangesDialogProps } from '@/src/components/blocks/dialogs';
export { Drawer, DrawerSection, DrawerTotals, type DrawerProps, type DrawerTotalRow } from '../templates/Drawer';
export { FormLines, FormLine, FormLineFigure, type FormLinesProps, type FormLinesHead } from '../templates/FormLines';
export { Funnel, type FunnelStage, type FunnelProps } from '@/src/components/blocks/Funnel';
export { GateNotice, type GateNoticeProps } from '@/src/components/blocks/GateNotice';
export { AccessDenied, type AccessDeniedProps } from '@/src/components/blocks/AccessDenied';
export { PageHeader, type PageHeaderProps } from '../templates/PageHeader';
export { RecordHeader, type RecordHeaderProps, type PageStat } from '../templates/RecordHeader';
export { RecordShell, type RecordShellProps, type RecordTrailPart, type RecordPanelOptions } from '../templates/RecordShell';
export { ReasonDialog, type ReasonDialogProps, type ReasonKind } from '@/src/components/blocks/dialogs';
export { RecordSection, RecordStack, type RecordSectionProps } from '../blocks/RecordSection';
export { FigureScope, FigureHiddenLine, FigureHelpList } from './FigureScope';
export { HelpPopover, type HelpPopoverProps } from '@/src/components/blocks/HelpPopover';
export { useFigureScope, useFigureReport, type HiddenFigure, type FigureHelpEntry } from './useFigureScope';
export { RecordMenu, type RecordMenuItem, type RecordMenuProps } from '../templates/RecordMenu';
export { SectionHeader, type SectionHeaderProps } from '../blocks/SectionHeader';
export { MobileToolbarDisclosure, type MobileToolbarDisclosureProps } from '@/src/components/blocks/MobileToolbarDisclosure';
export { ListBody, CardGrid } from '../templates/ListBody';
export { tabId, tabPanelId } from './tabIds';
export { Tabs, type TabItem, type TabsProps } from '@/src/components/blocks/Tabs';
export { StatTiles, type StatTile, type StatTilesProps } from './StatTiles';
export { ErrBanner, type ErrBannerProps } from '@/src/components/blocks/ErrBanner';
export { ReturnedBanner, type ReturnedBannerProps } from '@/src/components/blocks/ReturnedBanner';
export { ApprovalRow, type ApprovalRowProps } from '@/src/components/blocks/ApprovalRow';
export { ProjectNameLink, type ProjectNameLinkProps } from '@/src/components/blocks/ProjectNameLink';
export { CompanyNameLink, type CompanyNameLinkProps } from '@/src/components/blocks/CompanyNameLink';
export { ContactNameLink, type ContactNameLinkProps } from '@/src/components/blocks/ContactNameLink';
export { RecordActionZone, type RecordActionZoneProps } from '../templates/RecordActionZone';
export { MobileActionBar } from '../templates/MobileActionBar';
export { MobileDecisionBar, type MobileDecisionAction, type MobileDecisionBarProps } from '../templates/MobileDecisionBar';
export { MobileActionStrip, type MobileActionStripProps } from '../templates/MobileActionStrip';
export { FieldError, FormErrorStrip, FormGrid, FormSection, FormFooter, useEntityForm } from '@/src/components/blocks/form';
export type { FieldErrorProps, FormErrorStripProps, FormGridProps, FormSectionProps, FormFooterProps, SubmitError, UseEntityForm, UseEntityFormOptions, ValidateFn, FieldProps } from '@/src/components/blocks/form';
export { TextField, type TextFieldProps } from '@/src/components/blocks/fields/TextField';
export { TextArea, type TextAreaProps } from '@/src/components/blocks/fields/TextArea';
export { SelectField, type SelectFieldProps, type SelectOption } from '@/src/components/blocks/fields/SelectField';
export { DateField, type DateFieldProps } from '@/src/components/blocks/fields/DateField';
export { Combobox, type ComboboxProps, type ComboboxOption } from '@/src/components/blocks/fields/Combobox';
export { useMoneyInputMask } from './useMoneyInputMask';
export { useUrlFilters } from './useUrlFilters';
export { parsePageParam, useClampPage } from './usePageParam';
export { useIsDesktop } from './useIsDesktop';
// Shared primitive library — single import surface for the 6 program surfaces.

=======
export { LateText, type LateTextProps } from './LateText';
export { isMostUrgentLateRow } from '@/src/lib/ui/lateTextRows';
>>>>>>> 7edeac43e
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
export {
  useColumnVisibility,
  type ColumnChooserItem,
  type ListColumnsConfig,
} from '@/src/components/templates/table/useColumnVisibility';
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
<<<<<<< HEAD
} from './readStateModel';
=======
} from '@/src/lib/ui/readStateModel';
export { WhenNearViewport, type WhenNearViewportProps } from './WhenNearViewport';
export { Tooltip, TOOLTIP_OPEN_DELAY_MS, type TooltipProps } from './Tooltip';
export { ToastProvider, useToast, type ToastKind } from './Toast';
>>>>>>> 7edeac43e
export {
  ConfirmDialog,
  type ConfirmDialogProps,
  type ConfirmTone,
} from '@/src/components/blocks/dialogs';

export {
  LifecycleStepper,
  type LifecycleStep,
  type StepState,
  type LifecycleStepperProps,
} from '@/src/components/blocks/LifecycleStepper';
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
<<<<<<< HEAD
} from '../templates/ListPage';
=======
} from './ListPage';
export { ListBody, CardGrid } from './ListBody';
export { MobileToolbarDisclosure, type MobileToolbarDisclosureProps } from './MobileToolbarDisclosure';
export { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
export { Tabs, type TabItem, type TabsProps } from './Tabs';
export { StatTiles, type StatTile, type StatTilesProps } from './StatTiles';
>>>>>>> 7edeac43e
export {
  TimesheetGrid,
  type TimesheetDay,
  type TimesheetGridRow,
  type TimesheetGridProps,
} from '@/src/components/blocks/TimesheetGrid';

// --- CRUD form primitives (Phase 1, crud-components §2) ---
export {
  FieldShell,
  NumberField,
  FormActions,
  type FieldShellProps,
  type NumberFieldProps,
  type FormActionsProps,
} from './FormFields';
export {
  EntityFormModal,
  type EntityFormModalProps,
  type DiscardCopy,
  type ErrorSummaryItem,
<<<<<<< HEAD
} from '../templates/EntityFormModal';
=======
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
export { useUrlFilters } from '@/src/hooks/useUrlFilters';
export { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
export { useIsDesktop } from '@/src/hooks/useIsDesktop';
>>>>>>> 7edeac43e
