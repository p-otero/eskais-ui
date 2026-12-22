"use client"

import { useAsyncOptions, type AsyncOptionsStatus } from "@ui-sdk/react/async-options"
import type { SearchFilter } from "@ui-sdk/react/command"
import { fuzzyScore, matchRanges, matchSegments, type MatchRange } from "@ui-sdk/react/text-match"
import { useMemo, useRef, useState, type ReactNode } from "react"

import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandList,
  CommandRows,
  CommandStatus,
  type CommandData,
  type CommandDataItem,
} from "@/components/ui/command"
import { CommandDialog, CommandDialogContent } from "@/components/ui/command-dialog"
import { frameProps, type DialogButtonsProps } from "@/components/ui/dialog-window"
import { useDocumentWorkspace } from "@/components/ui/document-workspace-context"
import { type PageSource, SourcePosition } from "@/lib/page-source"
import { OptionsStatus } from "@/lib/request-status"

type DocumentQuickOpenItem = {
  value: string
  label: string
  /** A folder or path, shown after the label. */
  description?: string
  /**
   * A passage of the note, like the one a search matched: a muted second line under the label, cut at two lines,
   * with the query's words marked. Plain text; agents and screen readers read it with the label.
   */
  snippet?: string
  keywords?: readonly string[]
  /** Items with the same group are listed under it. */
  group?: string
}

type DocumentQuickOpenLabels = {
  title: string
  placeholder?: string
  /** Shown when nothing matches: text, or a function of the query. */
  empty: ReactNode | ((query: string) => ReactNode)
  /** Shown while the first results load, and read out while any load. */
  loading: string
  /** Shown, and read out, when a search fails. */
  error: string
  /** Read out once results are in. */
  count: (count: number) => string
}

const documentQuickOpenLabels: Omit<DocumentQuickOpenLabels, "title"> = {
  empty: "No matches",
  loading: "Searching…",
  error: "Couldn't search",
  count: (count) => `${String(count)} ${count === 1 ? "result" : "results"}`,
}

type DocumentQuickOpenBaseProps = {
  onOpen: (value: string) => void
  labels?: Partial<DocumentQuickOpenLabels>
} & DialogButtonsProps

type DocumentQuickOpenItemsProps = DocumentQuickOpenBaseProps & {
  items: readonly DocumentQuickOpenItem[]
  /**
   * How typing narrows `items`: `"fuzzy"` (default), `"contains"`, `"startsWith"` or a function. `false` keeps every
   * item in its order, for results your own search already matched, like a note found by its body.
   */
  filter?: SearchFilter
  /** Hears the query as it changes, to run your own search and pass its results as `items`. */
  onQueryChange?: (query: string) => void
  /** Your search's state: `"loading"` dims the list and is read out, `"error"` says the search failed. */
  status?: AsyncOptionsStatus
  source?: never
}

type DocumentQuickOpenSourceProps<T> = DocumentQuickOpenBaseProps & {
  /**
   * Searches on the server as you type, with the query as `filter.q` (no `q` while it's empty): requests wait for
   * typing to pause and a newer one aborts the last, the next page loads at the end of the list, and the server's
   * order and matches are kept, whatever the titles say.
   */
  source: PageSource<T, { q?: string }>
  /** What a result shows and the value `onOpen` gets. */
  getItem: (item: T) => DocumentQuickOpenItem
  pageSize?: number
  /** How long typing must pause before a search, in ms. Default 200. */
  debounce?: number
  items?: never
}

type DocumentQuickOpenProps<T = unknown> = DocumentQuickOpenItemsProps | DocumentQuickOpenSourceProps<T>

type QuickOpenListProps = {
  items: readonly DocumentQuickOpenItem[]
  labels: DocumentQuickOpenLabels
  onOpen: (value: string) => void
  filter?: SearchFilter
  onQueryChange?: (query: string) => void
  status?: AsyncOptionsStatus
  onLoadMore?: () => void
}

type QuickOpenCommand = CommandDataItem & { title: string; description?: string; snippet?: string }

function rangesOfEachQueryWord(text: string, query: string) {
  const ranges: MatchRange[] = []
  for (const word of new Set(query.trim().split(/\s+/u).filter(Boolean))) {
    let from = 0
    while (from < text.length) {
      const [range] = matchRanges(text.slice(from), word, "contains")
      if (!range || range.end <= range.start) break
      ranges.push({ start: from + range.start, end: from + range.end })
      from += range.end
    }
  }
  ranges.sort((a, b) => a.start - b.start)
  const merged: MatchRange[] = []
  for (const range of ranges) {
    const last = merged.at(-1)
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end)
    else merged.push({ ...range })
  }
  return merged
}

export const QuickOpenMatchMode = { fuzzy: "fuzzy", contains: "contains", startsWith: "startsWith" } as const
export type QuickOpenMatchMode = (typeof QuickOpenMatchMode)[keyof typeof QuickOpenMatchMode]

function matchModeOf(filter: SearchFilter | undefined): QuickOpenMatchMode | undefined {
  return filter === undefined ? "fuzzy" : typeof filter === "string" ? filter : undefined
}

function Marked({ segments }: { segments: readonly { text: string; match: boolean }[] }) {
  return segments.map((segment, at) =>
    // oxlint-disable-next-line react/no-array-index-key -- the text's pieces have no identity beyond their place
    segment.match ? <mark key={at}>{segment.text}</mark> : segment.text,
  )
}

function QuickOpenTitle({ text, query, mode }: { text: string; query: string; mode: QuickOpenMatchMode | undefined }) {
  const segments = useMemo(
    () => matchSegments(text, mode && query.trim() ? matchRanges(text, query, mode) : []),
    [text, query, mode],
  )
  return (
    <span data-slot="command-item-text" className="truncate">
      <Marked segments={segments} />
    </span>
  )
}

function QuickOpenSnippet({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => matchSegments(text, rangesOfEachQueryWord(text, query)), [text, query])
  return (
    <span data-slot="quick-open-snippet" className="line-clamp-2 text-caption text-muted-foreground">
      <span className="sr-only">, </span>
      {segments.map((segment, at) =>
        segment.match ? (
          // oxlint-disable-next-line react/no-array-index-key -- the snippet's pieces have no identity beyond their place
          <mark key={at} className="bg-transparent font-semibold text-current">
            {segment.text}
          </mark>
        ) : (
          segment.text
        ),
      )}
    </span>
  )
}

const snippetRows =
  "[&_[data-slot=command-item]:has(>[data-slot=quick-open-snippet])]:h-auto [&_[data-slot=command-item]:has(>[data-slot=quick-open-snippet])]:flex-col [&_[data-slot=command-item]:has(>[data-slot=quick-open-snippet])]:items-stretch [&_[data-slot=command-item]:has(>[data-slot=quick-open-snippet])]:gap-0 [&_[data-slot=command-item]:has(>[data-slot=quick-open-snippet])]:py-inset-item"
const LABEL_LINE_AND_TWO_CAPTION_LINES_PX = 52
const estimateSnippetRowSize = (item: QuickOpenCommand) =>
  item.snippet ? LABEL_LINE_AND_TWO_CAPTION_LINES_PX : undefined

// Spec: UI SDK names a listed command by its data's `label`, for agents, and searches and shows that label. The label
// is what a screen reader reads in the row (the title, the folder and the snippet), while the row shows the title and
// the search matches the title and the keywords, as before.
function groupInOrderOfFirstItem(items: readonly DocumentQuickOpenItem[]): CommandData {
  const groups = new Map<string, QuickOpenCommand[]>()
  for (const { group = "", keywords, label, ...item } of items) {
    const spoken = [label, item.description, item.snippet].filter(Boolean).join(", ")
    const command: QuickOpenCommand = {
      ...item,
      label: spoken,
      title: label,
      ...(keywords && { keywords: [...keywords] }),
    }
    groups.set(group, [...(groups.get(group) ?? []), command])
  }
  return [...groups].flatMap(([group, entries]): CommandData =>
    group ? [{ type: "group", label: group, items: entries }] : entries,
  )
}

const KEYWORD_WEIGHT = 0.95
const titleOf = (item: { label: string }) =>
  "title" in item && typeof item.title === "string" ? item.title : item.label

function searchByTitle(filter: SearchFilter | undefined): SearchFilter {
  if (filter === false) return false
  if (typeof filter === "function") return (item, query) => filter({ ...item, label: titleOf(item) }, query)
  if (filter === QuickOpenMatchMode.contains || filter === QuickOpenMatchMode.startsWith) {
    const mode = filter
    return (item, query) =>
      [titleOf(item), ...(item.keywords ?? [])].some((text) => {
        const [range] = matchRanges(text, query, mode)
        return range !== undefined && (mode === QuickOpenMatchMode.contains || range.start === 0)
      })
  }
  return (item, query) =>
    Math.max(
      fuzzyScore(titleOf(item), query),
      ...(item.keywords ?? []).map((keyword) => fuzzyScore(keyword, query) * KEYWORD_WEIGHT),
    )
}

// Perf: items go to Command as data through CommandRows, so past 50 only the rows in view mount and a vault of notes
// opens on the next frame, while typing, the arrows and agents still reach every one.
function QuickOpenList({ items, labels, onOpen, status, onQueryChange, filter, onLoadMore }: QuickOpenListProps) {
  const workspace = useDocumentWorkspace()
  const data = useMemo(() => groupInOrderOfFirstItem(items), [items])
  const search = useMemo(() => searchByTitle(filter), [filter])
  const [typedQuery, setTypedQuery] = useState("")
  const reportsSearchState = status !== undefined
  const empty = (text: string) => (typeof labels.empty === "function" ? labels.empty(text) : labels.empty)
  return (
    <Command
      items={data}
      status={status}
      filter={search}
      onLoadMore={onLoadMore}
      onQueryChange={(next) => {
        setTypedQuery(next)
        onQueryChange?.(next)
      }}
      onAction={(value) => {
        workspace.quickOpen.close()
        onOpen(value)
      }}
    >
      <CommandInput aria-label={labels.title} placeholder={labels.placeholder} />
      {reportsSearchState && (
        <CommandStatus className="sr-only">
          {(state) =>
            state.status === OptionsStatus.error
              ? labels.error
              : state.loading
                ? labels.loading
                : labels.count(state.count)
          }
        </CommandStatus>
      )}
      <CommandEmpty>
        {(state) =>
          status === OptionsStatus.error
            ? labels.error
            : state.loading
              ? labels.loading
              : state.empty
                ? empty(state.query)
                : null
        }
      </CommandEmpty>
      <CommandList className={snippetRows}>
        {(state) => (
          <CommandRows<QuickOpenCommand> items={state.items} estimateItemSize={estimateSnippetRowSize}>
            {(item) => {
              const title = (
                <>
                  <QuickOpenTitle text={item.title} query={typedQuery} mode={matchModeOf(filter)} />
                  {item.description && (
                    <span className="ms-auto shrink-0 truncate text-caption text-muted-foreground">
                      <span className="sr-only">, </span>
                      {item.description}
                    </span>
                  )}
                </>
              )
              if (!item.snippet) return title
              return (
                <>
                  <span className="flex min-w-0 items-center gap-inline">{title}</span>
                  <QuickOpenSnippet text={item.snippet} query={typedQuery} />
                </>
              )
            }}
          </CommandRows>
        )}
      </CommandList>
    </Command>
  )
}

type SourceListProps<T> = Omit<DocumentQuickOpenSourceProps<T>, "labels"> & { labels: DocumentQuickOpenLabels }

function SourceList<T>({ source, getItem, pageSize = 20, debounce = 200, labels, onOpen }: SourceListProps<T>) {
  const cursors = useRef(new Map<number, string | null>())
  const results = useAsyncOptions<DocumentQuickOpenItem>(
    async (query, { signal, page }) => {
      if (page === 0) cursors.current = new Map([[0, null]])
      const position =
        source.capabilities.position === SourcePosition.cursor
          ? { cursor: cursors.current.get(page) ?? null, direction: "forward" as const }
          : { page: page + 1 }
      const q = query.trim()
      const result = await source.fetchPage(
        { filter: q === "" ? {} : { q }, sort: [], size: pageSize, position },
        { signal },
      )
      if (result.nextCursor) cursors.current.set(page + 1, result.nextCursor)
      return { items: result.items.map(getItem), hasMore: result.hasMore ?? (result.nextCursor ?? null) !== null }
    },
    { debounce, immediate: true },
  )
  return (
    <QuickOpenList
      items={results.items}
      labels={labels}
      onOpen={onOpen}
      filter={false}
      status={results.status}
      onQueryChange={(query) => {
        results.setQuery(query)
      }}
      onLoadMore={results.loadMore}
    />
  )
}

/**
 * Ctrl/Cmd+P in a `DocumentWorkspace`: calls `onOpen` with the chosen value, then focus goes back to the document.
 * `items` are searched in the browser, or listed as they are with `filter={false}`, `onQueryChange` and `status`;
 * a `source` with `getItem` searches the server, debounced, stale responses dropped, more loading at the end.
 */
function DocumentQuickOpen<T>(props: DocumentQuickOpenProps<T>) {
  const workspace = useDocumentWorkspace()
  const labels = { title: workspace.labels.quickOpen, ...documentQuickOpenLabels, ...props.labels }
  return (
    <CommandDialog
      controller={workspace.quickOpen}
      onOpenChangeComplete={(open) => {
        if (!open) workspace.refocusDocument()
      }}
    >
      <CommandDialogContent
        title={labels.title}
        finalFocus={workspace.documentFocusTarget}
        {...frameProps({
          closeButton: props.closeButton,
          maximizable: props.maximizable,
          dialogLabels: props.dialogLabels,
        })}
      >
        {props.source ? (
          <SourceList {...props} labels={labels} />
        ) : (
          <QuickOpenList
            items={props.items}
            labels={labels}
            onOpen={props.onOpen}
            filter={props.filter}
            onQueryChange={props.onQueryChange}
            status={props.status}
          />
        )}
      </CommandDialogContent>
    </CommandDialog>
  )
}

export { DocumentQuickOpen, documentQuickOpenLabels }
export type {
  DocumentQuickOpenItem,
  DocumentQuickOpenItemsProps,
  DocumentQuickOpenLabels,
  DocumentQuickOpenProps,
  DocumentQuickOpenSourceProps,
}
