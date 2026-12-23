"use client"

import { MenuTrigger } from "@ui-sdk/react/menu"
import { NumberInput, NumberInputControl } from "@ui-sdk/react/number-input"
import { Toolbar, ToolbarButton, ToolbarInput, ToolbarSeparator } from "@ui-sdk/react/toolbar"
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  DownloadIcon,
  MaximizeIcon,
  MinimizeIcon,
  SearchIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import type { DocumentViewerLabels } from "@/components/ui/document-viewer-labels"
import {
  type DocumentViewerState,
  DocumentViewerStatus,
  ZOOM_MAX,
  ZOOM_MIN,
} from "@/components/ui/document-viewer-primitive"
import type { DocumentViewerApi } from "@/components/ui/document-viewer-renderer"
import { Input, InputGroup } from "@/components/ui/input"
import { Toggle } from "@/components/ui/toggle"
import { ControlTooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { DocumentKind } from "@/components/ui/document-viewer-source"

const iconButton = cn(buttonVariants({ variant: "ghost", size: "icon" }), "size-control-sm")
const separator = "mx-inline h-5 w-px shrink-0 self-center bg-border narrow:hidden"
const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]
const SEARCH_DELAY_MS = 200

type DocumentViewerToolbarProps = {
  api: DocumentViewerApi
  state: DocumentViewerState
  labels: DocumentViewerLabels
  name: string
  downloadable: boolean
  fullscreen: { available: boolean; active: boolean; toggle: (event: Event) => void } | undefined
  actions: ReactNode
}

function PageField({ api, state, labels }: Pick<DocumentViewerToolbarProps, "api" | "state" | "labels">) {
  const [draft, setDraft] = useState<number | null>(null)
  const press = { reason: "item-press" as const }
  return (
    <div
      data-slot="document-viewer-pages"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a toolbar group, not a form section: a fieldset would add form semantics
      role="group"
      aria-label={labels.pages}
      className="flex items-center gap-inline"
    >
      <ControlTooltip label={labels.previousPage}>
        <ToolbarButton
          aria-label={labels.previousPage}
          disabled={state.page <= 1}
          focusableWhenDisabled
          onClick={(event) => api.previousPage({ ...press, event: event.nativeEvent })}
          className={iconButton}
        >
          <ChevronLeftIcon className="rtl:rotate-180" />
        </ToolbarButton>
      </ControlTooltip>
      <NumberInput
        value={draft ?? state.page}
        min={1}
        max={Math.max(1, state.pageCount)}
        step={1}
        onValueChange={(value) => {
          setDraft(value)
        }}
        onValueCommit={(value, details) => {
          setDraft(null)
          if (value !== null && value !== state.page) api.goToPage(value, { reason: "input", event: details.event })
        }}
      >
        <ToolbarInput
          render={
            <NumberInputControl
              aria-label={labels.page}
              className="h-control-sm rounded-control border border-input bg-background px-inline text-center text-entry tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{ width: `${String(Math.max(2, String(state.pageCount).length) + 2)}ch` }}
            />
          }
        />
      </NumberInput>
      <span
        data-slot="document-viewer-page-count"
        className="text-body-sm whitespace-nowrap text-muted-foreground tabular-nums"
      >
        {labels.pageCount(state.pageCount)}
      </span>
      <ControlTooltip label={labels.nextPage}>
        <ToolbarButton
          aria-label={labels.nextPage}
          disabled={state.page >= state.pageCount}
          focusableWhenDisabled
          onClick={(event) => api.nextPage({ ...press, event: event.nativeEvent })}
          className={iconButton}
        >
          <ChevronRightIcon className="rtl:rotate-180" />
        </ToolbarButton>
      </ControlTooltip>
    </div>
  )
}

function ZoomControls({ api, state, labels }: Pick<DocumentViewerToolbarProps, "api" | "state" | "labels">) {
  const percent = Math.round(state.scale * 100)
  const press = { reason: "item-press" as const }
  const selected = state.zoom === "fit-width" ? "fit-width" : String(state.zoom)
  return (
    <div
      data-slot="document-viewer-zoom"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a toolbar group, not a form section: a fieldset would add form semantics
      role="group"
      aria-label={labels.zoom}
      className="flex items-center gap-inline"
    >
      <ControlTooltip label={labels.zoomOut}>
        <ToolbarButton
          aria-label={labels.zoomOut}
          disabled={state.scale <= ZOOM_MIN}
          focusableWhenDisabled
          onClick={(event) => api.zoomOut({ ...press, event: event.nativeEvent })}
          className={iconButton}
        >
          <ZoomOutIcon />
        </ToolbarButton>
      </ControlTooltip>
      <DropdownMenu
        onValueChange={(value, details) => {
          api.setZoom(value === "fit-width" ? value : Number(value), { reason: "item-press", event: details.event })
        }}
      >
        <ToolbarButton
          render={<MenuTrigger />}
          aria-label={labels.zoom}
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "gap-inline px-inline tabular-nums")}
          style={{ minWidth: "7ch" }}
        >
          {labels.zoomValue(percent)}
          <ChevronDownIcon />
        </ToolbarButton>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value={selected} aria-label={labels.zoom}>
            <DropdownMenuRadioItem value="fit-width">
              <DropdownMenuItemIndicator />
              {labels.fitWidth}
            </DropdownMenuRadioItem>
            <DropdownMenuSeparator />
            {ZOOM_PRESETS.map((preset) => (
              <DropdownMenuRadioItem key={preset} value={String(preset)}>
                <DropdownMenuItemIndicator />
                {labels.zoomValue(Math.round(preset * 100))}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ControlTooltip label={labels.zoomIn}>
        <ToolbarButton
          aria-label={labels.zoomIn}
          disabled={state.scale >= ZOOM_MAX}
          focusableWhenDisabled
          onClick={(event) => api.zoomIn({ ...press, event: event.nativeEvent })}
          className={iconButton}
        >
          <ZoomInIcon />
        </ToolbarButton>
      </ControlTooltip>
    </div>
  )
}

function SearchControls({ api, state, labels }: Pick<DocumentViewerToolbarProps, "api" | "state" | "labels">) {
  const [draft, setDraft] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const text = draft ?? state.query
  const run = (query: string, event?: Event) => {
    clearTimeout(timer.current)
    setDraft(null)
    api.search(query, { reason: "input", event })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault()
      const options = { reason: "keyboard" as const, event: event.nativeEvent }
      if (text !== state.query) run(text, event.nativeEvent)
      else if (event.shiftKey) api.previousMatch(options)
      else api.nextMatch(options)
    } else if (event.key === "Escape" && text !== "") {
      event.preventDefault()
      run("", event.nativeEvent)
    }
  }
  const searched = state.query !== "" && draft === null
  const press = { reason: "item-press" as const }
  return (
    <search data-slot="document-viewer-search" className="flex min-w-0 items-center gap-inline">
      <InputGroup className="h-control-sm w-48 min-w-24 shrink narrow:w-32">
        <SearchIcon />
        <ToolbarInput
          render={
            <Input
              type="search"
              aria-label={labels.search}
              placeholder={labels.searchPlaceholder}
              value={text}
              onChange={(event) => {
                const next = event.currentTarget.value
                setDraft(next)
                clearTimeout(timer.current)
                timer.current = setTimeout(() => {
                  run(next)
                }, SEARCH_DELAY_MS)
              }}
              onKeyDown={onKeyDown}
              className="[&::-webkit-search-cancel-button]:hidden"
            />
          }
        />
      </InputGroup>
      {searched && (
        <>
          <span
            data-slot="document-viewer-matches"
            aria-live="polite"
            className="text-caption whitespace-nowrap text-muted-foreground tabular-nums"
          >
            {state.matchCount === 0 ? labels.noMatches : labels.matches(state.match + 1, state.matchCount)}
          </span>
          <ControlTooltip label={labels.previousMatch}>
            <ToolbarButton
              aria-label={labels.previousMatch}
              disabled={state.matchCount === 0}
              focusableWhenDisabled
              onClick={(event) => api.previousMatch({ ...press, event: event.nativeEvent })}
              className={iconButton}
            >
              <ChevronUpIcon />
            </ToolbarButton>
          </ControlTooltip>
          <ControlTooltip label={labels.nextMatch}>
            <ToolbarButton
              aria-label={labels.nextMatch}
              disabled={state.matchCount === 0}
              focusableWhenDisabled
              onClick={(event) => api.nextMatch({ ...press, event: event.nativeEvent })}
              className={iconButton}
            >
              <ChevronDownIcon />
            </ToolbarButton>
          </ControlTooltip>
        </>
      )}
    </search>
  )
}

function DocumentViewerToolbar({
  api,
  state,
  labels,
  name,
  downloadable,
  fullscreen,
  actions,
}: DocumentViewerToolbarProps) {
  const ready = state.status === DocumentViewerStatus.ready && state.kind !== DocumentKind.unsupported
  const paged = ready && (state.kind === DocumentKind.pdf || state.kind === DocumentKind.docx)
  return (
    <Toolbar
      aria-label={labels.toolbar}
      render={(part) => <div {...part} data-slot="document-viewer-toolbar" />}
      className="flex min-h-control min-w-0 shrink-0 items-center gap-inline border-b bg-background px-inset-item py-inline"
    >
      <span
        data-slot="document-viewer-name"
        title={name}
        className="min-w-0 flex-1 truncate text-body-sm font-medium narrow:hidden"
      >
        {name}
      </span>
      {paged && state.pageCount > 0 && <PageField api={api} state={state} labels={labels} />}
      {paged && <ToolbarSeparator className={separator} />}
      {ready && <ZoomControls api={api} state={state} labels={labels} />}
      {ready && <ToolbarSeparator className={separator} />}
      {ready && <SearchControls api={api} state={state} labels={labels} />}
      <div className="ms-auto flex shrink-0 items-center gap-inline">
        {actions}
        {downloadable && state.status !== DocumentViewerStatus.loading && (
          <ControlTooltip label={labels.download}>
            <ToolbarButton
              aria-label={labels.download}
              render={(part) => <button {...part} data-slot="document-viewer-download" />}
              onClick={(event) => api.download({ reason: "item-press", event: event.nativeEvent })}
              className={iconButton}
            >
              <DownloadIcon />
            </ToolbarButton>
          </ControlTooltip>
        )}
        {fullscreen?.available && (
          <Toggle
            size="icon"
            aria-label={labels.fullscreen}
            pressed={fullscreen.active}
            onPressedChange={(_, details) => {
              if (details.event) fullscreen.toggle(details.event)
            }}
            className="size-control-sm"
          >
            {fullscreen.active ? <MinimizeIcon /> : <MaximizeIcon />}
          </Toggle>
        )}
      </div>
    </Toolbar>
  )
}

export { DocumentViewerToolbar }
export type { DocumentViewerToolbarProps }
