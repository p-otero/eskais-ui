"use client"

import { TreeItem, TreeItemIndicator, TreeItemLabel, type TreeItemData } from "@ui-sdk/react/tree"
import { ChevronRightIcon } from "lucide-react"
import {
  memo,
  useCallback,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react"

import { Input } from "@/components/ui/input"
import { JsonEditErrorCode, type JsonEdit, type JsonEditError } from "@/components/ui/json-viewer-edit"
import type { JsonViewerLabels } from "@/components/ui/json-viewer-labels"
import { JsonKind, parsePath, previewOf, type JsonNode } from "@/components/ui/json-viewer-model"
import { Switch } from "@/components/ui/switch"
import { cn, cssVars } from "@/lib/utils"

/** Which part of a row a field edits. */
const JsonFieldPart = { value: "value", key: "key" } as const
type JsonFieldPart = (typeof JsonFieldPart)[keyof typeof JsonFieldPart]

/** What a row's fields call: stable for the viewer's life, so a row renders again only when its own node does. */
type JsonRowActions = {
  start: (node: JsonNode, part: JsonFieldPart) => void
  commit: (node: JsonNode, part: JsonFieldPart, value: unknown, event: Event) => void
  cancel: (node: JsonNode) => void
  check: (edit: JsonEdit) => JsonEditError | null
  /** The part of the row at `path` a field edits now. */
  editingOf: (path: string) => JsonFieldPart | null
  subscribe: (listener: () => void) => () => void
}

type JsonRowContext = {
  labels: JsonViewerLabels
  matches: ReadonlySet<string>
  current: string | null
  editable: boolean
  actions: JsonRowActions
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
  "relative flex h-control-sm pointer-coarse:h-(--control-height-touch) min-w-0 items-center gap-inline rounded-control pe-(--item-padding-x) font-mono text-body-sm transition-colors duration-micro ease-standard [:focus-visible>&]:item-highlight hover:bg-accent data-selected:bg-accent data-selected:text-accent-foreground [[data-match]>&]:bg-warning-soft [[data-current-match]>&]:ring-1 [[data-current-match]>&]:ring-inset [[data-current-match]>&]:ring-warning-border [[data-editing]>&]:h-auto [[data-editing]>&]:min-h-control-sm [[data-editing]>&]:flex-wrap pointer-coarse:[[data-editing]>&]:min-h-(--control-height-touch)"
// oxlint-disable-next-line shadcn/no-arbitrary-values -- each level indents by a chevron plus the inline gap, from the item inset
const levelIndent = "ps-[calc((var(--tree-level)-1)*var(--json-viewer-indent)+var(--item-padding-x))]"

// Workaround: `h-field-control` from Input isn't a size tailwind-merge knows to replace.
const fieldClassName =
  "h-control-sm! min-w-16 px-(--chip-padding-x) font-mono pointer-coarse:h-(--control-height-touch)! data-[part=key]:w-auto data-[part=key]:max-w-1/2 data-[part=key]:flex-none data-[part=key]:field-sizing-content data-[part=value]:flex-1"

function draftOf(node: JsonNode, part: JsonFieldPart): string {
  if (part === JsonFieldPart.key) return node.key
  if (node.kind === JsonKind.string && typeof node.value === "string") return node.value
  return node.kind === JsonKind.null ? "null" : String(node.value)
}

type Reading = { ok: true; value: unknown } | { ok: false; message: string }

function readDraft(node: JsonNode, part: JsonFieldPart, draft: string | boolean, context: JsonRowContext): Reading {
  const { labels, actions } = context
  if (typeof draft === "boolean") return { ok: true, value: draft }
  if (part === JsonFieldPart.key) {
    const keys = parsePath(node.path) ?? []
    const error = actions.check({
      operation: "rename",
      path: keys,
      key: draft,
    })
    return error?.code === JsonEditErrorCode.duplicateKey
      ? { ok: false, message: labels.duplicateKey(draft) }
      : { ok: true, value: draft }
  }
  if (node.kind === JsonKind.number) {
    const number = draft.trim() === "" ? Number.NaN : Number(draft)
    return Number.isFinite(number) ? { ok: true, value: number } : { ok: false, message: labels.invalidNumber }
  }
  if (node.kind === JsonKind.null) {
    try {
      const literal: unknown = JSON.parse(draft)
      return {
        ok: true,
        value: typeof literal === "object" && literal !== null ? draft : literal,
      }
    } catch {
      return { ok: true, value: draft }
    }
  }
  return { ok: true, value: draft }
}

const keepFromTree = (event: KeyboardEvent<HTMLElement>) => {
  event.stopPropagation()
}

const keepPressFromTree = (event: MouseEvent<HTMLElement>) => {
  event.stopPropagation()
}

const focusOnMount = (element: HTMLElement | null) => {
  if (!element) return
  element.focus({ preventScroll: true })
  if (element instanceof HTMLInputElement) element.select()
}

function JsonViewerField({ node, part, context }: { node: JsonNode; part: JsonFieldPart; context: JsonRowContext }) {
  const [draft, setDraft] = useState<string | boolean>(() =>
    part === JsonFieldPart.value && node.kind === JsonKind.boolean ? node.value === true : draftOf(node, part),
  )
  const [error, setError] = useState<string | null>(null)
  const done = useRef(false)
  const messageId = useId()
  const { labels, actions } = context
  const commit = (event: Event) => {
    if (done.current) return
    const reading = readDraft(node, part, draft, context)
    if (!reading.ok) {
      setError(reading.message)
      return
    }
    done.current = true
    actions.commit(node, part, reading.value, event)
  }
  const cancel = () => {
    if (done.current) return
    done.current = true
    actions.cancel(node)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    if (event.key === "Enter") {
      event.preventDefault()
      commit(event.nativeEvent)
    } else if (event.key === "Escape") {
      event.preventDefault()
      cancel()
    }
  }
  const onBlur = (event: FocusEvent<HTMLElement>) => {
    if (done.current) return
    const reading = readDraft(node, part, draft, context)
    if (reading.ok) commit(event.nativeEvent)
    else cancel()
  }
  const handlers = {
    onKeyDown,
    onKeyUp: keepFromTree,
    onPointerDown: keepPressFromTree,
    onMouseDown: keepPressFromTree,
    onClick: keepPressFromTree,
    onDoubleClick: keepPressFromTree,
    onBlur,
  }
  const name = part === JsonFieldPart.key ? labels.keyField(node) : labels.valueField(node)
  const invalid = error !== null
  return (
    <>
      {typeof draft === "boolean" ? (
        <Switch
          ref={focusOnMount}
          aria-label={name}
          checked={draft}
          onCheckedChange={(checked) => {
            setDraft(checked)
          }}
          {...handlers}
        />
      ) : (
        <Input
          ref={focusOnMount}
          aria-label={name}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? messageId : undefined}
          inputMode={part === JsonFieldPart.value && node.kind === JsonKind.number ? "decimal" : undefined}
          spellCheck={false}
          autoComplete="off"
          dir="auto"
          value={draft}
          onValueChange={(text) => {
            setDraft(text)
            setError(null)
          }}
          data-part={part}
          className={fieldClassName}
          {...handlers}
        />
      )}
      {invalid && (
        <span
          id={messageId}
          role="alert"
          data-slot="json-viewer-field-error"
          className="order-last basis-full ps-(--json-viewer-indent) pb-inline font-sans text-caption text-destructive"
        >
          {error}
        </span>
      )}
    </>
  )
}

type JsonViewerRowProps = {
  item: TreeItemData
  node: JsonNode
  level: number
  at: number
  context: JsonRowContext
  measure?: (el: HTMLElement | null) => (() => void) | undefined
}

const JsonViewerRow = memo(function JsonViewerRow({ item, node, level, at, context, measure }: JsonViewerRowProps) {
  const branch = item.children !== undefined
  const indexed = typeof node.name === "number"
  const { actions, editable } = context
  const editing = useSyncExternalStore(
    actions.subscribe,
    () => actions.editingOf(node.path),
    () => null,
  )
  const startOnDoubleClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (!editable || editing !== null) return
      const onKey = event.target instanceof Element && event.target.closest("[data-slot=json-viewer-key]") !== null
      if (onKey && !indexed && node.parent !== null) actions.start(node, JsonFieldPart.key)
      else if (!branch) actions.start(node, JsonFieldPart.value)
      else if (!indexed && node.parent !== null) actions.start(node, JsonFieldPart.key)
    },
    [actions, branch, editable, editing, indexed, node],
  )
  return (
    <TreeItem
      value={item.value}
      label={item.label}
      ref={measure}
      data-index={at}
      data-json-path={node.path}
      data-kind={node.kind}
      data-match={context.matches.has(node.path) ? "" : undefined}
      data-current-match={context.current === node.path ? "" : undefined}
      data-editing={editing ?? undefined}
      style={cssVars({ "--tree-level": level })}
      className="outline-none"
    >
      <TreeItemLabel className={cn(rowClassName, levelIndent)} onDoubleClick={startOnDoubleClick}>
        {branch ? (
          <TreeItemIndicator className="inline-flex shrink-0 text-muted-foreground transition-transform duration-micro ease-standard data-expanded:rotate-90 rtl:-scale-x-100 rtl:data-expanded:-rotate-90 [&_svg]:size-3.5">
            <ChevronRightIcon />
          </TreeItemIndicator>
        ) : (
          <span aria-hidden="true" className="size-3.5 shrink-0" />
        )}
        {editing === JsonFieldPart.key ? (
          <JsonViewerField node={node} part={JsonFieldPart.key} context={context} />
        ) : (
          <span
            dir="auto"
            data-slot="json-viewer-key"
            className={cn("max-w-1/2 shrink-0 truncate", indexed ? "text-muted-foreground" : "text-syntax-property")}
          >
            {node.key}
          </span>
        )}
        <span aria-hidden="true" className="-ms-inline text-syntax-punctuation">
          :
        </span>
        {editing === JsonFieldPart.value ? (
          <JsonViewerField node={node} part={JsonFieldPart.value} context={context} />
        ) : (
          <span dir="auto" data-slot="json-viewer-value" className={cn("min-w-0 truncate", valueClassNames[node.kind])}>
            {previewOf(node)}
          </span>
        )}
        <span className="sr-only">, {context.labels.kind(node)}</span>
      </TreeItemLabel>
    </TreeItem>
  )
})

export { JsonFieldPart, JsonViewerRow }
export type { JsonRowActions, JsonRowContext }
