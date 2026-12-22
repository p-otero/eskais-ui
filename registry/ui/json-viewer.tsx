"use client"

import { createParts, usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive"
import { Tree, visibleTreeRows } from "@ui-sdk/react/tree"
import { useCallback, useMemo, useRef, type FocusEvent, type KeyboardEvent } from "react"
import { flushSync } from "react-dom"

import { jsonViewerLabels, type JsonViewerLabels } from "@/components/ui/json-viewer-labels"
import { JsonKind, ROOT } from "@/components/ui/json-viewer-model"
import {
  JsonCopyTarget,
  JsonViewerMode,
  JsonViewerReason,
  jsonViewer,
  jsonViewerRemoval,
  type JsonViewerOptions,
} from "@/components/ui/json-viewer-primitive"
import { JsonViewerRow, type JsonRowContext } from "@/components/ui/json-viewer-row"
import {
  JsonViewerCopy,
  JsonViewerEditBar,
  JsonViewerModeSwitch,
  JsonViewerSearch,
} from "@/components/ui/json-viewer-toolbar"
import { JsonViewerTextPanel } from "@/components/ui/json-viewer-text-panel"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { useInstanceState } from "@/components/ui/use-instance-state"
import { useJsonViewerEdits } from "@/components/ui/use-json-viewer-edits"
import { SegmentType, useVirtualRows } from "@/components/ui/virtual-rows"
import { cn } from "@/lib/utils"
import type { JsonOperation } from "@/components/ui/json-viewer-edit"
import type { JsonViewerValueDetails } from "@/components/ui/json-viewer-editing"

const { Root: RemovalRoot } = /* @__PURE__ */ createParts(jsonViewerRemoval, {
  root: "div",
})

type JsonViewerProps = Omit<PartProps<"div">, "children" | "defaultValue" | "onCopy"> &
  Pick<
    JsonViewerOptions,
    | "value"
    | "defaultValue"
    | "onValueChange"
    | "readOnly"
    | "mode"
    | "defaultMode"
    | "onModeChange"
    | "expanded"
    | "defaultExpanded"
    | "expandDepth"
    | "onExpandedChange"
    | "selected"
    | "defaultSelected"
    | "onSelectedChange"
    | "onCopy"
  > & {
    "aria-label": string
    /** Hides the search field, the copy buttons, the switch to the text and the edit buttons. */
    toolbar?: boolean
    labels?: Partial<JsonViewerLabels>
    /** A row's height in px before it is measured. @defaultValue 28 */
    estimateSize?: number
  }

// oxlint-disable-next-line shadcn/no-arbitrary-values -- one level of nesting: a chevron plus the inline gap
const indentSize = "[--json-viewer-indent:calc(0.875rem+var(--gap-inline))]"

const frameClassName = "flex max-h-96 min-h-0 flex-1 flex-col rounded-surface border border-border bg-card"

function JsonViewer({
  "aria-label": label,
  value,
  defaultValue,
  onValueChange,
  readOnly = true,
  mode,
  defaultMode,
  onModeChange,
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
  onKeyDown,
  ...props
}: JsonViewerProps) {
  const labels = useMemo(() => ({ ...jsonViewerLabels, ...labelOverrides }), [labelOverrides])
  const handle = usePrimitive(jsonViewer, {
    value,
    defaultValue,
    onValueChange,
    readOnly,
    mode,
    defaultMode,
    onModeChange,
    expanded,
    defaultExpanded,
    expandDepth,
    onExpandedChange,
    selected,
    defaultSelected,
    onSelectedChange,
    onCopy,
  })
  const state = useInstanceState(handle)
  const { api } = handle
  const editable = !readOnly
  const text = state.mode === JsonViewerMode.text
  const index = api.index(state.value)
  const rows = useMemo(() => visibleTreeRows(index.items, state.expanded), [index, state.expanded])
  const keyAt = useCallback((at: number) => rows[at]?.item.value ?? String(at), [rows])
  const {
    anchor,
    enabled: virtualized,
    renderNow,
    scrollToIndex,
    pin,
    segments,
    measureElement,
  } = useVirtualRows({
    count: rows.length,
    estimateSize,
    getKey: keyAt,
  })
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

  const reveal = useCallback(
    (path: string | null) => {
      const at =
        path === null
          ? -1
          : visibleTreeRows(api.index().items, api.expandedPaths()).findIndex((row) => row.item.value === path)
      if (at < 0) return
      if (virtualized) {
        renderNow(at)
        scrollToIndex(at)
        return
      }
      list.current?.querySelector(`[data-index="${String(at)}"]`)?.scrollIntoView({ block: "nearest" })
    },
    [api, virtualized, renderNow, scrollToIndex],
  )
  const { actions, bar, onTreeKey, onUndoKey } = useJsonViewerEdits({
    api,
    labels,
    editable,
    index,
    list,
    reveal,
  })
  const context = useMemo<JsonRowContext>(
    () => ({ labels, matches, current, editable, actions }),
    [labels, matches, current, editable, actions],
  )

  // Perf: stable, so the memoized toolbar parts render again only when what they show changes, not on every edit.
  const header = useMemo(() => {
    const search = (run: () => unknown) => {
      flushSync(run)
      reveal(api.selectedPath())
    }
    const step = (by: 1 | -1, event: Event) => {
      search(() => api.stepMatch(by, { reason: JsonViewerReason.find, event }))
    }
    return {
      onMode: (next: JsonViewerMode, event: Event | undefined) => {
        api.setMode(next, { reason: JsonViewerReason.itemPress, ...(event ? { event } : {}) })
      },
      onQuery: (query: string, event: Event | undefined) => {
        search(() => api.setQuery(query, { reason: JsonViewerReason.find, ...(event ? { event } : {}) }))
      },
      onStep: step,
      onSearchKey: (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault()
          step(event.shiftKey ? -1 : 1, event.nativeEvent)
        } else if (event.key === "Escape" && event.currentTarget.value !== "") {
          event.preventDefault()
          event.stopPropagation()
          api.setQuery("", { reason: JsonViewerReason.find, event: event.nativeEvent })
        }
      },
      onCopy: (target: JsonCopyTarget, event: Event, whole: boolean) => {
        void api.copy(whole ? ROOT : api.selectedPath(), target, { reason: JsonViewerReason.copy, event })
      },
    }
  }, [api, reveal])

  const onRootKey = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event)
    onUndoKey(event)
  }
  const selectedNode = state.selected === null ? undefined : index.nodes.get(state.selected)
  const parentNode = selectedNode?.parent == null ? undefined : index.nodes.get(selectedNode.parent)

  return usePart(
    handle,
    "root",
    {},
    {
      ...props,
      "aria-label": label,
      className: cn("flex min-h-0 min-w-0 flex-col gap-items", indentSize, className),
      onKeyDown: onRootKey,
      onFocus: (event: FocusEvent<HTMLDivElement>) => {
        onFocus?.(event)
        if (!virtualized || !(event.target instanceof Element)) return
        const at = Number(event.target.closest<HTMLElement>("[data-index]")?.dataset.index ?? Number.NaN)
        if (!Number.isNaN(at)) pin(at)
      },
      children: (
        <>
          {toolbar && (
            <div data-slot="json-viewer-toolbar" className="flex min-w-0 flex-wrap items-center gap-items">
              {editable && <JsonViewerModeSwitch labels={labels} mode={state.mode} onMode={header.onMode} />}
              {!text && (
                <JsonViewerSearch
                  labels={labels}
                  query={state.query}
                  matches={state.matches.length}
                  match={state.match}
                  onQuery={header.onQuery}
                  onStep={header.onStep}
                  onKeyDown={header.onSearchKey}
                />
              )}
              <JsonViewerCopy
                labels={labels}
                copied={state.copied}
                path={!text}
                hasSelection={state.selected !== null}
                onCopy={header.onCopy}
              />
            </div>
          )}
          {toolbar && editable && !text && (
            <JsonViewerEditBar
              labels={labels}
              kind={selectedNode?.kind ?? null}
              named={typeof selectedNode?.name === "string" && selectedNode.parent !== null}
              position={typeof selectedNode?.name === "number" ? selectedNode.name : -1}
              siblings={parentNode?.size ?? 0}
              canUndo={state.canUndo}
              canRedo={state.canRedo}
              {...bar}
            />
          )}
          {text ? (
            <JsonViewerTextPanel
              labels={labels}
              text={state.text}
              error={state.textError}
              value={state.value}
              onText={(next) => {
                api.setText(next, { reason: JsonViewerReason.inputChange })
              }}
              onValue={(next) => {
                api.syncText(next)
              }}
            />
          ) : (
            <ScrollArea className={frameClassName}>
              <ScrollAreaViewport className="h-auto min-h-0 flex-1 p-inline">
                {rows.length === 0 && (
                  <p
                    data-slot="json-viewer-empty"
                    className="flex h-control items-center gap-inline px-(--item-padding-x) text-body-sm text-muted-foreground"
                  >
                    <span aria-hidden="true" className="font-mono">
                      {index.nodes.get(ROOT)?.kind === JsonKind.array ? "[ ]" : "{ }"}
                    </span>
                    {labels.empty}
                  </p>
                )}
                <div ref={setList} className="min-w-0">
                  <Tree
                    aria-label={label}
                    data-agent-hidden=""
                    items={index.items}
                    value={state.selected}
                    onValueChange={(path, change) => {
                      api.setSelected(path, {
                        reason: change.reason,
                        event: change.event,
                      })
                    }}
                    expanded={state.expanded}
                    onExpandedChange={(next, change) => {
                      api.setExpanded(next, {
                        reason: change.reason,
                        event: change.event,
                      })
                    }}
                    onHighlight={(_path, { index: at }) => {
                      if (virtualized && at >= 0) scrollToIndex(at)
                    }}
                    onKeyDown={onTreeKey}
                    className="flex min-w-0 flex-col outline-none"
                  >
                    {segments.map((segment) => {
                      if (segment.type === SegmentType.gap) {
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
                      const node = row && index.nodes.get(row.item.value)
                      if (!row || !node) return null
                      return (
                        <JsonViewerRow
                          key={row.item.value}
                          item={row.item}
                          node={node}
                          level={row.level}
                          at={segment.index}
                          context={context}
                          measure={measureElement}
                        />
                      )
                    })}
                  </Tree>
                </div>
              </ScrollAreaViewport>
              <ScrollAreaScrollbar
                data-agent-hidden=""
                className="top-(--surface-radius)! bottom-(--surface-radius)!"
              />
            </ScrollArea>
          )}
          {editable && (
            <RemovalRoot
              aria-label={label}
              data-agent-confirm={labels.removing}
              onRemove={(path, press) =>
                api.remove(path, press ? { reason: JsonViewerReason.removePress, event: press } : undefined)
              }
              hidden
            />
          )}
        </>
      ),
    },
  )
}

export { JsonViewer, jsonViewerLabels }
export { JsonCopyTarget, JsonKind, JsonViewerMode }
export type { JsonOperation, JsonViewerLabels, JsonViewerProps, JsonViewerValueDetails }
