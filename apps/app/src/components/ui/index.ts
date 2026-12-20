// The Lyftr mobile primitive library — read apps/app/CONVENTIONS.md before adding to
// it. This barrel resolves the same '../../src/components/ui' path the screens
// already import, so it fully replaces the old single-file ui.tsx.

// Typography — the only sanctioned way to render text (brand fonts live here).
export { AppText, Body, Label, Muted } from './Typography'
export type { AppTextProps, TextVariant, TextColor } from './Typography'

// Layout / surfaces
export { Screen } from './Screen'
export { ContentColumn, scrollBleed } from './ContentColumn'
export type { ColumnWidth } from './ContentColumn'
export { ResponsiveGrid } from './ResponsiveGrid'
export { Card } from './Card'
export { Alert } from './Alert'
export { ErrorState } from './ErrorState'
export { BarbellBroken } from './BarbellBroken'
export { StatFailure } from './StatFailure'

// Headers (web-parity)
export { PageHeader } from './PageHeader'
export { SectionHeader } from './SectionHeader'

// Controls
export { Button } from './Button'
export { IconButton } from './IconButton'
export { Icon, ICON_SIZE, ICON_STROKE } from './Icon'
export type { IconSize } from './Icon'
export { COMPACT_MAX_FONT_SCALE, interactive, SR_ONLY, TOUCH_MIN, touchPad, touchTarget } from './interaction'
export { isPlainClick, linkProps } from './link'
export type { Click } from './link'
export { LinkCard } from './LinkCard'
export { CardActions } from './CardActions'
export type { CardAction } from './CardActions'
export { useCardGrid } from './useCardGrid'
export { SegmentedControl } from './SegmentedControl'
export { FilterButton } from './FilterButton'
export { FilterSheet } from './FilterSheet'
export { ActiveFilters } from './ActiveFilters'
export { RemovableRow, useRemoval } from './RemovableRow'
export { CollapsibleChips } from './CollapsibleChips'

// Inputs
export { Field } from './Field'
export { FieldHeader, FieldTitle, RequiredLegend, RequiredMark } from './FieldHeader'
export { SearchField } from './SearchField'
export { NumberField } from './NumberField'
export { PasswordField, PasswordRule } from './PasswordField'
export { KeyboardDoneAccessory, KEYBOARD_DONE_ID } from './KeyboardDoneAccessory'
export { StepperTile } from './StepperTile'
export { IconTileGroup } from './IconTileGroup'
export { ChoiceGroup, ChoiceRow } from './ChoiceRow'
export type { ChoiceSize } from './ChoiceRow'
export { Checkbox } from './Checkbox'
export type { TileOption } from './IconTileGroup'
export { PhotoSlot } from './PhotoSlot'
export type { PhotoSlotLabels } from './PhotoSlot'
export { FormField, FormPage, useDiscardGuard, useFormKeyboardId } from './FormPage'
export type { DiscardGuard } from './FormPage'
export { DateInput } from './DateInput'

// Data display
export { ListRow } from './ListRow'
export { HistoryStatTile } from './HistoryStatTile'
export type { HistoryTileTone } from './HistoryStatTile'
export { IconTile } from './IconTile'
export type { IconTileTone } from './IconTile'
export { StatRow } from './StatRow'
export type { StatItem } from './StatRow'
export { StatTile } from './StatTile'
export { MonthBars } from './MonthBars'
export type { MonthBar } from './MonthBars'
export { ProportionBar } from './ProportionBar'
export type { ProportionTone } from './ProportionBar'
export { Tag } from './Tag'
export { ActionChip } from './ActionChip'

// Settings list — grouped iOS-style rows, reusable for any preferences screen
export { SettingsGroup } from './SettingsGroup'
export { SettingsRow } from './SettingsRow'
export { Toggle } from './Toggle'
export { EmptyState } from './EmptyState'

// Loading placeholders (skeleton screens) — reusable across list/detail pages
export { Skeleton, SkeletonList, SkeletonStatRow } from './Skeleton'
export { ListScreenSkeleton } from './ListScreenSkeleton'

// Feedback
export { Toast } from './Toast'
export { UploadStatusIcon } from './UploadStatusIcon'
export type { UploadStatus, UploadStatusKind } from './UploadStatusIcon'
export type { ToastVariant } from './Toast'
export { Sheet, SHEET_ANIM_MS } from './Sheet'
export { SheetButton } from './SheetButton'
export { ConfirmSheet } from './ConfirmSheet'
export { ActionSheet } from './ActionSheet'
export type { SheetAction } from './ActionSheet'
export type { ConfirmSheetProps } from './ConfirmSheet'
export { editAction, deleteAction, deleteConfirmProps } from './sheetActions'
export { ChartTooltip } from './ChartTooltip'
export { Menu } from './Menu'
export type { MenuItem } from './Menu'
export { Loading } from './Loading'
