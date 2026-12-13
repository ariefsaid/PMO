/* eslint-disable react-refresh/only-export-components -- this file only re-exports the figure parts; it holds no component */
// The figure parts: what a screen shows as a number. A screen imports them from '@/src/components/blocks/figures'.
export { FigureContent, FIGURE_LINE_CLASS, type FigureContentProps } from './FigureContent';
export { Figure, type FigureTier } from './Figure';
export { FigureScope, FigureHiddenLine, FigureHelpList } from './FigureScope';
export {
  FigureScopeContext,
  useFigureScope,
  useFigureReport,
  type HiddenFigure,
  type FigureHelpEntry,
  type FigureScopeValue,
} from './useFigureScope';
export { StatTiles, type StatTile, type StatTilesProps } from './StatTiles';
export { ProgressBar, type ProgressBarProps, type ProgressTone } from './ProgressBar';
export { TaxBasisLabel, type TaxBasisLabelProps } from './TaxBasisLabel';
export { WithheldPrice } from './WithheldPrice';
export { chartTheme, tintStatusFill } from './chartTheme';
export { KPITile, KPIRow, KPITileError, type KPIRowProps, type KPITileProps, type KPITone, type KPIDelta } from './KPITile';
export { FigureFrame } from './FigureFrame';
export { ChartFigureLabel } from './ChartFigureLabel';
