"use client"

import {
  ArrowDownIcon,
  ArrowUpIcon,
  BracesIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CopyIcon,
  PencilIcon,
  PlusIcon,
  Redo2Icon,
  SearchIcon,
  TextCursorInputIcon,
  Trash2Icon,
  Undo2Icon,
  type LucideIcon,
} from "lucide-react"
import { MenuTrigger } from "@ui-sdk/react/menu"
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar"
import { memo, type ComponentProps, type KeyboardEvent } from "react"

import { Button } from "@/components/ui/button"
import { buttonVariants } from "@/components/ui/button-variants"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"
import { Input, InputGroup } from "@/components/ui/input"
import type { JsonViewerLabels } from "@/components/ui/json-viewer-labels"
import { JsonKind } from "@/components/ui/json-viewer-model"
import { JsonCopyTarget, JsonViewerMode } from "@/components/ui/json-viewer-primitive"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { ControlTooltip } from "@/components/ui/tooltip"
import { isOneOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const hiddenBehindJsonViewerActions = { "data-agent-hidden": "" }
const kinds = Object.values(JsonKind)
const modes = Object.values(JsonViewerMode)

type JsonViewerSearchBarProps = {
  labels: JsonViewerLabels
  query: string
  matches: number
  match: number
  onQuery: (query: string, event: Event | undefined) => void
  onStep: (by: 1 | -1, event: Event) => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
}

const JsonViewerSearch = memo(function JsonViewerSearch({
  labels,
  query,
  matches,
  match,
  onQuery,
  onStep,
  onKeyDown,
}: JsonViewerSearchBarProps) {
  return (
    <>
      <InputGroup render={<search />} className="h-control-sm min-w-32 flex-1">
        <SearchIcon />
        <Input
          type="search"
          aria-label={labels.search}
          placeholder={labels.searchPlaceholder}
          value={query}
          onValueChange={(next, details) => {
            onQuery(next, details.event)
          }}
          onKeyDown={onKeyDown}
          className="[&::-webkit-search-cancel-button]:hidden"
        />
      </InputGroup>
      {query.trim() !== "" && (
        <div className="flex items-center gap-inline">
          <span
            data-slot="json-viewer-matches"
            aria-live="polite"
            className="text-caption whitespace-nowrap text-muted-foreground tabular-nums"
          >
            {matches === 0 ? labels.noMatches : labels.matches(match + 1, matches)}
          </span>
          <Button
            size="icon"
            variant="ghost"
            aria-label={labels.previousMatch}
            {...hiddenBehindJsonViewerActions}
            disabled={matches === 0}
            focusableWhenDisabled
            onClick={(event) => {
              onStep(-1, event.nativeEvent)
            }}
            className="size-control-sm"
          >
            <ChevronUpIcon />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={labels.nextMatch}
            {...hiddenBehindJsonViewerActions}
            disabled={matches === 0}
            focusableWhenDisabled
            onClick={(event) => {
              onStep(1, event.nativeEvent)
            }}
            className="size-control-sm"
          >
            <ChevronDownIcon />
          </Button>
        </div>
      )}
    </>
  )
})

type JsonViewerCopyProps = {
  labels: JsonViewerLabels
  copied: JsonCopyTarget | null
  /** Whether Copy path shows: the text mode has no rows to name. */
  path: boolean
  hasSelection: boolean
  onCopy: (target: JsonCopyTarget, event: Event, whole: boolean) => void
}

const JsonViewerCopy = memo(function JsonViewerCopy({
  labels,
  copied,
  path,
  hasSelection,
  onCopy,
}: JsonViewerCopyProps) {
  const icon = (target: JsonCopyTarget) => (copied === target ? <CheckIcon /> : <CopyIcon />)
  return (
    <div className="flex items-center gap-inline">
      {path && (
        <Button
          size="sm"
          variant="outline"
          {...hiddenBehindJsonViewerActions}
          disabled={!hasSelection}
          focusableWhenDisabled
          onClick={(event) => {
            onCopy(JsonCopyTarget.path, event.nativeEvent, false)
          }}
        >
          {icon(JsonCopyTarget.path)}
          {copied === JsonCopyTarget.path ? labels.copied : labels.copyPath}
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        {...hiddenBehindJsonViewerActions}
        onClick={(event) => {
          onCopy(JsonCopyTarget.value, event.nativeEvent, !path)
        }}
      >
        {icon(JsonCopyTarget.value)}
        {copied === JsonCopyTarget.value ? labels.copied : labels.copyValue}
      </Button>
    </div>
  )
})

const JsonViewerModeSwitch = memo(function JsonViewerModeSwitch({
  labels,
  mode,
  onMode,
}: {
  labels: JsonViewerLabels
  mode: JsonViewerMode
  onMode: (mode: JsonViewerMode, event: Event | undefined) => void
}) {
  return (
    <SegmentedControl<JsonViewerMode>
      aria-label={labels.mode}
      {...hiddenBehindJsonViewerActions}
      value={mode}
      onValueChange={(next, details) => {
        if (isOneOf(modes, next)) onMode(next, details.event)
        details.cancel()
      }}
      className="h-control-sm"
    >
      <SegmentedControlIndicator />
      <SegmentedControlItem value={JsonViewerMode.tree} className="h-full text-body-sm">
        {labels.tree}
      </SegmentedControlItem>
      <SegmentedControlItem value={JsonViewerMode.text} className="h-full text-body-sm">
        {labels.text}
      </SegmentedControlItem>
    </SegmentedControl>
  )
})

type JsonViewerEditBarProps = {
  labels: JsonViewerLabels
  /** The selected item's kind, or null when nothing is selected. */
  kind: JsonKind | null
  /** Whether the selected item has a key a person can rename. */
  named: boolean
  /** The selected item's index in its array, or -1 when it isn't in one. */
  position: number
  /** How many items the selected item's array holds, when it's in one. */
  siblings: number
  canUndo: boolean
  canRedo: boolean
  onAdd: (event: Event) => void
  onEditValue: () => void
  onRename: () => void
  onConvert: (kind: JsonKind, event: Event | undefined) => void
  onMoveUp: (event: Event) => void
  onMoveDown: (event: Event) => void
  onRemove: (event: Event) => void
  onUndo: (event: Event) => void
  onRedo: (event: Event) => void
}

const toolButtonClassName = cn(
  buttonVariants({ variant: "ghost", size: "icon" }),
  "size-control-sm text-muted-foreground data-open:bg-accent data-open:text-accent-foreground",
)

// Perf: a button renders again only when its own label, state or handler does, since each carries a tooltip.
const ToolButton = memo(function ToolButton({
  label,
  icon: Icon,
  mirrored = false,
  onPress,
  className,
  ...props
}: Omit<ComponentProps<typeof ToolbarButton>, "aria-label" | "onClick" | "children"> & {
  label: string
  icon: LucideIcon
  /** Mirrors the icon in right-to-left, for one that points a direction. */
  mirrored?: boolean
  onPress: (event: Event) => void
}) {
  return (
    <ControlTooltip label={label}>
      <ToolbarButton
        aria-label={label}
        focusableWhenDisabled
        onClick={(event) => {
          onPress(event.nativeEvent)
        }}
        className={cn(toolButtonClassName, className)}
        {...props}
      >
        <Icon className={mirrored ? "rtl:-scale-x-100" : undefined} />
      </ToolbarButton>
    </ControlTooltip>
  )
})

const separatorClassName = "h-4 w-px shrink-0 self-center bg-border"

// Perf: memoized with stable handlers, so an edit renders the bar only when what it offers changes.
const JsonViewerEditBar = memo(function JsonViewerEditBar({
  labels,
  kind: selectedKind,
  named,
  position,
  siblings,
  canUndo,
  canRedo,
  onAdd,
  onEditValue,
  onRename,
  onConvert,
  onMoveUp,
  onMoveDown,
  onRemove,
  onUndo,
  onRedo,
}: JsonViewerEditBarProps) {
  const leaf = selectedKind !== null && selectedKind !== JsonKind.object && selectedKind !== JsonKind.array
  return (
    <Toolbar
      aria-label={labels.editBar}
      {...hiddenBehindJsonViewerActions}
      className="flex min-w-0 flex-wrap items-center gap-inline narrow:gap-0"
      render={(part) => <div {...part} data-slot="json-viewer-edit-bar" />}
    >
      <ToolButton label={labels.add} icon={PlusIcon} onPress={onAdd} />
      <ToolButton label={labels.edit} icon={PencilIcon} disabled={!leaf} onPress={onEditValue} />
      <ToolButton label={labels.rename} icon={TextCursorInputIcon} disabled={!named} onPress={onRename} />
      <DropdownMenu>
        <ControlTooltip label={labels.changeKind}>
          <ToolbarButton
            render={<MenuTrigger />}
            aria-label={labels.changeKind}
            disabled={selectedKind === null}
            focusableWhenDisabled
            className={toolButtonClassName}
          >
            <BracesIcon />
          </ToolbarButton>
        </ControlTooltip>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup
            aria-label={labels.changeKind}
            value={selectedKind}
            onValueChange={(kind, details) => {
              if (isOneOf(kinds, kind)) onConvert(kind, details.event)
            }}
          >
            {kinds.map((kind) => (
              <DropdownMenuRadioItem key={kind} value={kind}>
                <DropdownMenuItemIndicator />
                {labels.kinds[kind]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolButton label={labels.moveUp} icon={ArrowUpIcon} disabled={position <= 0} onPress={onMoveUp} />
      <ToolButton
        label={labels.moveDown}
        icon={ArrowDownIcon}
        disabled={position < 0 || position >= siblings - 1}
        onPress={onMoveDown}
      />
      <ToolButton
        label={labels.remove}
        icon={Trash2Icon}
        data-agent-confirm={labels.removing}
        disabled={selectedKind === null}
        onPress={onRemove}
        className="hover:text-destructive"
      />
      <ToolbarSeparator className={separatorClassName} />
      <ToolButton label={labels.undo} icon={Undo2Icon} mirrored disabled={!canUndo} onPress={onUndo} />
      <ToolButton label={labels.redo} icon={Redo2Icon} mirrored disabled={!canRedo} onPress={onRedo} />
    </Toolbar>
  )
})

export { JsonViewerCopy, JsonViewerEditBar, JsonViewerModeSwitch, JsonViewerSearch }
