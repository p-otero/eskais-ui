"use client"

import { usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive"
import {
  Tree,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
  visibleTreeRows,
  type TreeItemData,
} from "@ui-sdk/react/tree"
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, CopyIcon, SearchIcon } from "lucide-react"
import { memo, useCallback, useMemo, useRef, type FocusEvent, type KeyboardEvent } from "react"
import { flushSync } from "react-dom"

import { Button } from "@/components/ui/button"
import { Input, InputGroup } from "@/components/ui/input"
import {
  JsonKind,
  branchesTo,
  indexJson,
  previewOf,
  type JsonIndex,
  type JsonNode,
} from "@/components/ui/json-viewer-model"
import {
  JsonCopyTarget,
  JsonViewerReason,
  jsonViewer,
  type JsonViewerOptions,
} from "@/components/ui/json-viewer-primitive"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { useInstanceState } from "@/components/ui/use-instance-state"
import { useVirtualRows } from "@/components/ui/virtual-rows"
import { cn, cssVars } from "@/lib/utils"

type JsonViewerLabels = {
  search: string
  /** Read in the search field while it's empty. */
  searchPlaceholder: string
  /** "2 / 5": the match selected and how many there are. */
  matches: (current: number, total: number) => string
  noMatches: string
  previousMatch: string
  nextMatch: string
  copyPath: string
  copyValue: string
  copied: string
  /** Shown in place of the rows of an object or array that holds nothing. */
  empty: string
  /** Read after a value's row: "string", "3 items". */
  kind: (node: JsonNode) => string
}

const jsonViewerLabels: JsonViewerLabels = {
  search: "Find in JSON",
  searchPlaceholder: "Find a key or value",
  matches: (current, total) => `${String(current)} / ${String(total)}`,
  noMatches: "0 / 0",
  previousMatch: "Previous match",
  nextMatch: "Next match",
  copyPath: "Copy path",
  copyValue: "Copy value",
  copied: "Copied",
  empty: "No entries",
  kind: (node) =>
    node.kind === JsonKind.object || node.kind === JsonKind.array
      ? `${node.kind}, ${String(node.size)} ${node.size === 1 ? "entry" : "entries"}`
      : node.kind,
}

type JsonViewerProps = Omit<PartProps<"div">, "children" | "defaultValue" | "onCopy"> & {
  "aria-label": string
  /** Any JSON value: what `JSON.parse` returns. */
  value: unknown
  /** The branches open at first, as paths. By default the top level's own branches. */
  defaultExpanded?: readonly string[]
  /** How many levels open at first when `defaultExpanded` isn't given. @defaultValue 1 */
  expandDepth?: number
  expanded?: readonly string[]
  onExpandedChange?: JsonViewerOptions["onExpandedChange"]
  selected?: string | null
  defaultSelected?: string | null
  onSelectedChange?: JsonViewerOptions["onSelectedChange"]
  onCopy?: JsonViewerOptions["onCopy"]
  /** Hides the search field and the copy buttons. */
  toolbar?: boolean
  labels?: Partial<JsonViewerLabels>
  /** A row's height in px before it is measured. @defaultValue 28 */
  estimateSize?: number
}

const valueClassNames: Record<JsonKind, string> = {
  object: "text-muted-foreground",
  array: "text-muted-foreground",
  string: "text-syntax-string",
  number: "text-syntax-number",
  boolean: "text-syntax-keyword",
  null: "text-syntax-keyword italic",
}

const rowClassName =
  "relative flex h-control-sm pointer-coarse:h-(--control-height-touch) min-w-0 items-center gap-inline rounded-control pe-(--item-padding-x) font-mono text-body-sm transition-colors duration-micro ease-standard [:focus-visible>&]:item-highlight hover:bg-accent data-selected:bg-accent data-selected:text-accent-foreground [[data-match]>&]:bg-warning-soft [[data-current-match]>&]:ring-1 [[data-current-match]>&]:ring-inset [[data-current-match]>&]:ring-warning-border"
// oxlint-disable-next-line shadcn/no-arbitrary-values -- each level indents by a chevron plus the inline gap, from the item inset
const levelIndent = "ps-[calc((var(--tree-level)-1)*var(--json-viewer-indent)+var(--item-padding-x))]"
// oxlint-disable-next-line shadcn/no-arbitrary-values -- one level of nesting: a chevron plus the inline gap
const indentSize = "[--json-viewer-indent:calc(0.875rem+var(--gap-inline))]"

type RowContext = { index: JsonIndex; labels: JsonViewerLabels; matches: ReadonlySet<string>; current: string | null }

type JsonViewerRowProps = {
  item: TreeItemData
  level: number
  at: number
  context: RowContext
  measure?: (el: HTMLElement | null) => (() => void) | undefined
}

const JsonViewerRow = memo(function JsonViewerRow({ item, level, at, context, measure }: JsonViewerRowProps) {
  const node = context.index.nodes.get(item.value)
  if (!node) return null
  const branch = item.children !== undefined
  const index = node.parent !== null && context.index.nodes.get(node.parent)?.kind === JsonKind.array
  return (
    <TreeItem
      value={item.value}
      label={item.label}
      ref={measure}
      data-index={at}
      data-kind={node.kind}
      data-match={context.matches.has(node.path) ? "" : undefined}
      data-current-match={context.current === node.path ? "" : undefined}
      style={cssVars({ "--tree-level": level })}
      className="outline-none"
    >
      <TreeItemLabel className={cn(rowClassName, levelIndent)}>
        {branch ? (
          <TreeItemIndicator className="inline-flex shrink-0 text-muted-foreground transition-transform duration-micro ease-standard data-expanded:rotate-90 rtl:-scale-x-100 rtl:data-expanded:-rotate-90 [&_svg]:size-3.5">
            <ChevronRightIcon />
          </TreeItemIndicator>
        ) : (
          <span aria-hidden="true" className="size-3.5 shrink-0" />
        )}
        <span
          dir="auto"
          data-slot="json-viewer-key"
          className={cn("max-w-1/2 shrink-0 truncate", index ? "text-muted-foreground" : "text-syntax-property")}
        >
          {node.key}
        </span>
        <span aria-hidden="true" className="-ms-inline text-syntax-punctuation">
          :
        </span>
        <span dir="auto" data-slot="json-viewer-value" className={cn("min-w-0 truncate", valueClassNames[node.kind])}>
          {previewOf(node)}
        </span>
        <span className="sr-only">, {context.labels.kind(node)}</span>
      </TreeItemLabel>
    </TreeItem>
  )
})

const hiddenBehindJsonViewerActions = { "data-agent-hidden": "" }

function JsonViewer({
  "aria-label": label,
  value,
  defaultExpanded,
  expandDepth = 1,
  expanded,
  onExpandedChange,
  selected,
  defaultSelected,
  onSelectedChange,
  onCopy,
  toolbar = true,
  labels: labelOverrides,
  estimateSize = 28,
  className,
  onFocus,
  ...props
}: JsonViewerProps) {
  const labels = useMemo(() => ({ ...jsonViewerLabels, ...labelOverrides }), [labelOverrides])
  const index = useMemo(() => indexJson(value), [value])
  const handle = usePrimitive(jsonViewer, {
    index,
    expanded,
    defaultExpanded: defaultExpanded ?? branchesTo(index, expandDepth),
    onExpandedChange,
    selected,
    defaultSelected,
    onSelectedChange,
    onCopy,
  })
  const state = useInstanceState(handle)
  const { api } = handle
  const rows = useMemo(() => visibleTreeRows(index.items, state.expanded), [index, state.expanded])
  const keyAt = useCallback((at: number) => rows[at]?.item.value ?? String(at), [rows])
  const { anchor, ...virtual } = useVirtualRows({ count: rows.length, estimateSize, getKey: keyAt })
  const list = useRef<HTMLElement | null>(null)
  const setList = useCallback(
    (node: HTMLElement | null) => {
      list.current = node
      anchor(node)
    },
    [anchor],
  )
  const current = state.match >= 0 ? (state.matches[state.match] ?? null) : null
  const matches = useMemo(() => new Set(state.matches), [state.matches])
  const context = useMemo<RowContext>(() => ({ index, labels, matches, current }), [index, labels, matches, current])

  const reveal = () => {
    const path = api.selectedPath()
    const at = visibleTreeRows(index.items, api.expandedPaths()).findIndex((row) => row.item.value === path)
    if (at < 0) return
    if (virtual.enabled) {
      virtual.renderNow(at)
      virtual.scrollToIndex(at)
      return
    }
    list.current?.querySelector(`[data-index="${String(at)}"]`)?.scrollIntoView({ block: "nearest" })
  }
  const search = (run: () => unknown) => {
    flushSync(run)
    reveal()
  }
  const step = (by: 1 | -1, event: Event) => {
    search(() => api.stepMatch(by, { reason: JsonViewerReason.find, event }))
  }
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault()
      step(event.shiftKey ? -1 : 1, event.nativeEvent)
    } else if (event.key === "Escape" && state.query !== "") {
      event.preventDefault()
      event.stopPropagation()
      api.setQuery("", { reason: JsonViewerReason.find, event: event.nativeEvent })
    }
  }
  const copy = (target: JsonCopyTarget, event: Event) => {
    void api.copy(state.selected, target, { reason: JsonViewerReason.copy, event })
  }
  const copiedIcon = (target: JsonCopyTarget) => (state.copied === target ? <CheckIcon /> : <CopyIcon />)

  return usePart(
    handle,
    "root",
    {},
    {
      ...props,
      "aria-label": label,
      className: cn("flex min-h-0 min-w-0 flex-col gap-items", indentSize, className),
      onFocus: (event: FocusEvent<HTMLDivElement>) => {
        onFocus?.(event)
        if (!virtual.enabled || !(event.target instanceof Element)) return
        const at = Number(event.target.closest<HTMLElement>("[data-index]")?.dataset.index ?? Number.NaN)
        if (!Number.isNaN(at)) virtual.pin(at)
      },
      children: (
        <>
          {toolbar && (
            <div data-slot="json-viewer-toolbar" className="flex min-w-0 flex-wrap items-center gap-items">
              <InputGroup render={<search />} className="h-control-sm min-w-32 flex-1">
                <SearchIcon />
                <Input
                  type="search"
                  aria-label={labels.search}
                  placeholder={labels.searchPlaceholder}
                  value={state.query}
                  onValueChange={(query, details) => {
                    search(() => api.setQuery(query, { reason: JsonViewerReason.find, event: details.event }))
                  }}
                  onKeyDown={onSearchKey}
                  className="[&::-webkit-search-cancel-button]:hidden"
                />
              </InputGroup>
              {state.query.trim() !== "" && (
                <div className="flex items-center gap-inline">
                  <span
                    data-slot="json-viewer-matches"
                    aria-live="polite"
                    className="text-caption whitespace-nowrap text-muted-foreground tabular-nums"
                  >
                    {state.matches.length === 0
                      ? labels.noMatches
                      : labels.matches(state.match + 1, state.matches.length)}
                  </span>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={labels.previousMatch}
                    {...hiddenBehindJsonViewerActions}
                    disabled={state.matches.length === 0}
                    focusableWhenDisabled
                    onClick={(event) => {
                      step(-1, event.nativeEvent)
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
                    disabled={state.matches.length === 0}
                    focusableWhenDisabled
                    onClick={(event) => {
                      step(1, event.nativeEvent)
                    }}
                    className="size-control-sm"
                  >
                    <ChevronDownIcon />
                  </Button>
                </div>
              )}
              <div className="flex items-center gap-inline">
                <Button
                  size="sm"
                  variant="outline"
                  {...hiddenBehindJsonViewerActions}
                  disabled={state.selected === null}
                  focusableWhenDisabled
                  onClick={(event) => {
                    copy(JsonCopyTarget.path, event.nativeEvent)
                  }}
                >
                  {copiedIcon(JsonCopyTarget.path)}
                  {state.copied === JsonCopyTarget.path ? labels.copied : labels.copyPath}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  {...hiddenBehindJsonViewerActions}
                  onClick={(event) => {
                    copy(JsonCopyTarget.value, event.nativeEvent)
                  }}
                >
                  {copiedIcon(JsonCopyTarget.value)}
                  {state.copied === JsonCopyTarget.value ? labels.copied : labels.copyValue}
                </Button>
              </div>
            </div>
          )}
          <ScrollArea className="flex max-h-96 min-h-0 flex-1 flex-col rounded-surface border border-border bg-card">
            <ScrollAreaViewport className="h-auto min-h-0 flex-1 p-inline">
              {rows.length === 0 && (
                <p
                  data-slot="json-viewer-empty"
                  className="flex h-control items-center gap-inline px-(--item-padding-x) text-body-sm text-muted-foreground"
                >
                  <span aria-hidden="true" className="font-mono">
                    {index.nodes.get("$")?.kind === JsonKind.array ? "[ ]" : "{ }"}
                  </span>
                  {labels.empty}
                </p>
              )}
              <div ref={setList} className="min-w-0">
                <Tree
                  aria-label={label}
                  {...hiddenBehindJsonViewerActions}
                  items={index.items}
                  value={state.selected}
                  onValueChange={(path, change) => {
                    api.setSelected(path, { reason: change.reason, event: change.event })
                  }}
                  expanded={state.expanded}
                  onExpandedChange={(next, change) => {
                    api.setExpanded(next, { reason: change.reason, event: change.event })
                  }}
                  onHighlight={(_path, { index: at }) => {
                    if (virtual.enabled && at >= 0) virtual.scrollToIndex(at)
                  }}
                  className="flex min-w-0 flex-col outline-none"
                >
                  {virtual.segments.map((segment) => {
                    if (segment.type === "gap") {
                      return (
                        <div
                          key={segment.key}
                          aria-hidden="true"
                          data-slot="json-viewer-gap"
                          style={{ height: segment.size }}
                        />
                      )
                    }
                    const row = rows[segment.index]
                    if (!row) return null
                    return (
                      <JsonViewerRow
                        key={row.item.value}
                        item={row.item}
                        level={row.level}
                        at={segment.index}
                        context={context}
                        measure={virtual.measureElement}
                      />
                    )
                  })}
                </Tree>
              </div>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar data-agent-hidden="" className="top-(--surface-radius)! bottom-(--surface-radius)!" />
          </ScrollArea>
        </>
      ),
    },
  )
}

export { JsonViewer, jsonViewerLabels }
export { JsonCopyTarget, JsonKind }
export type { JsonViewerLabels, JsonViewerProps }
