"use client"

import { useCallback, useMemo, useState, type KeyboardEvent, type RefObject } from "react"
import { flushSync } from "react-dom"

import type { JsonViewerLabels } from "@/components/ui/json-viewer-labels"
import {
  JsonKind,
  type JsonIndex,
  type JsonKind as JsonKindName,
  type JsonNode,
} from "@/components/ui/json-viewer-model"
import { JsonViewerReason, type JsonViewerCall, type jsonViewer } from "@/components/ui/json-viewer-primitive"
import { JsonFieldPart, type JsonRowActions } from "@/components/ui/json-viewer-row"

type JsonViewerApi = ReturnType<typeof jsonViewer>["types"]["api"]

type JsonViewerEditsOptions = {
  api: JsonViewerApi
  labels: JsonViewerLabels
  editable: boolean
  index: JsonIndex
  list: RefObject<HTMLElement | null>
  /** Renders a row and scrolls it into view, for a virtualized tree. */
  reveal: (path: string | null) => void
}

const UndoKey = { undo: "z", redo: "y" } as const

const isMod = (event: KeyboardEvent) => event.metaKey || event.ctrlKey

const pathSelector = (path: string) => `[data-json-path="${path.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"]`

const opensNode = (node: JsonNode) => node.kind === JsonKind.object || node.kind === JsonKind.array

type Editing = { path: string; part: JsonFieldPart } | null

// Perf: the open field lives outside React's state, so opening or closing one renders that row alone, not the tree.
function createEditing() {
  let current: Editing = null
  const listeners = new Set<() => void>()
  return {
    get: () => current,
    set: (next: Editing) => {
      current = next
      for (const listener of listeners) listener()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** A person's edits of the tree: the field open on a row, the keys that edit, and focus back on the row after. */
function useJsonViewerEdits({ api, labels, editable, index, list, reveal }: JsonViewerEditsOptions) {
  const [editing] = useState(createEditing)
  const setEditing = editing.set

  const focusRow = useCallback(
    (path: string | null) => {
      if (path !== null) list.current?.querySelector<HTMLElement>(pathSelector(path))?.focus()
    },
    [list],
  )
  const actions = useMemo<JsonRowActions>(
    () => ({
      start: (node, part) => {
        setEditing({ path: node.path, part })
      },
      commit: (node, part, next, event) => {
        const call: JsonViewerCall = {
          reason: JsonViewerReason.inputCommit,
          event,
        }
        const path = flushSync(() => {
          const done =
            part === JsonFieldPart.key ? api.rename(node.path, String(next), call) : api.set(node.path, next, call)
          setEditing(null)
          return done ? api.selectedPath() : node.path
        })
        if (event.type !== "blur" && event.type !== "focusout") focusRow(path)
      },
      cancel: (node) => {
        flushSync(() => {
          setEditing(null)
        })
        focusRow(node.path)
      },
      check: (edit) => api.check(edit),
      editingOf: (path) => {
        const open = editing.get()
        return open?.path === path ? open.part : null
      },
      subscribe: editing.subscribe,
    }),
    [api, editing, focusRow, setEditing],
  )

  const edit = useCallback(
    (run: () => unknown, refocus: boolean) => {
      flushSync(run)
      const path = api.selectedPath()
      reveal(path)
      if (refocus) focusRow(path)
    },
    [api, focusRow, reveal],
  )
  const startEdit = useCallback(
    (node: JsonNode | undefined, part: JsonFieldPart) => {
      if (!node) return
      const editsKey = part === JsonFieldPart.key && typeof node.name === "string" && node.parent !== null
      const editsValue = part === JsonFieldPart.value && !opensNode(node)
      if (!editsKey && !editsValue) return
      flushSync(() => {
        if (api.selectedPath() !== node.path) api.select(node.path, { reason: JsonViewerReason.itemPress })
      })
      reveal(node.path)
      setEditing({ path: node.path, part })
    },
    [api, reveal, setEditing],
  )
  const add = useCallback(
    (event: Event) => {
      const added = flushSync(() =>
        api.add(api.selectedPath(), labels.newKey, {
          reason: JsonViewerReason.action,
          event,
        }),
      )
      if (added === false) return
      reveal(added)
      const node = api.index().nodes.get(added)
      if (!node) return
      if (typeof node.name === "string") startEdit(node, JsonFieldPart.key)
      else if (opensNode(node)) focusRow(added)
      else startEdit(node, JsonFieldPart.value)
    },
    [api, focusRow, labels.newKey, reveal, startEdit],
  )
  const bar = useMemo(() => {
    const onSelected = (run: (path: string) => unknown) => {
      const path = api.selectedPath()
      if (path !== null) edit(() => run(path), false)
    }
    const startSelected = (part: JsonFieldPart) => {
      const path = api.selectedPath()
      startEdit(path === null ? undefined : api.index().nodes.get(path), part)
    }
    return {
      onAdd: add,
      onEditValue: () => {
        startSelected(JsonFieldPart.value)
      },
      onRename: () => {
        startSelected(JsonFieldPart.key)
      },
      onConvert: (kind: JsonKindName, event: Event | undefined) => {
        onSelected((path) =>
          api.convert(path, kind, { reason: JsonViewerReason.itemPress, ...(event ? { event } : {}) }),
        )
      },
      onMoveUp: (event: Event) => {
        onSelected((path) => api.shift(path, -1, { reason: JsonViewerReason.action, event }))
      },
      onMoveDown: (event: Event) => {
        onSelected((path) => api.shift(path, 1, { reason: JsonViewerReason.action, event }))
      },
      onRemove: (event: Event) => {
        onSelected((path) => api.remove(path, { reason: JsonViewerReason.removePress, event }))
      },
      onUndo: (event: Event) => {
        edit(() => api.undo({ reason: JsonViewerReason.action, event }), false)
      },
      onRedo: (event: Event) => {
        edit(() => api.redo({ reason: JsonViewerReason.action, event }), false)
      },
    }
  }, [add, api, edit, startEdit])
  const nodeOf = (target: EventTarget) =>
    target instanceof HTMLElement && target.getAttribute("role") === "treeitem"
      ? index.nodes.get(target.dataset.jsonPath ?? "")
      : undefined

  const onTreeKey = (event: KeyboardEvent<HTMLElement>) => {
    const node = nodeOf(event.target)
    if (!editable || editing.get() !== null || !node) return
    const native = event.nativeEvent
    const handled = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (event.key === "Enter" && !isMod(event) && !event.altKey) {
      handled()
      startEdit(node, opensNode(node) ? JsonFieldPart.key : JsonFieldPart.value)
    } else if (event.key === "F2") {
      handled()
      startEdit(node, typeof node.name === "string" ? JsonFieldPart.key : JsonFieldPart.value)
    } else if (event.key === "Delete" || (event.key === "Backspace" && isMod(event))) {
      handled()
      edit(
        () =>
          api.remove(node.path, {
            reason: JsonViewerReason.shortcut,
            event: native,
          }),
        true,
      )
    } else if (event.key === "Insert") {
      handled()
      add(native)
    } else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      handled()
      if (typeof node.name !== "number") return
      const by = event.key === "ArrowUp" ? -1 : 1
      edit(
        () =>
          api.shift(node.path, by, {
            reason: JsonViewerReason.moveKey,
            event: native,
          }),
        true,
      )
    }
  }
  const onUndoKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || !editable || !isMod(event) || event.altKey) return
    const { target } = event
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea") !== null))
      return
    const key = event.key.toLowerCase()
    if (key !== UndoKey.undo && key !== UndoKey.redo) return
    event.preventDefault()
    const redo = key === UndoKey.redo || event.shiftKey
    const call = {
      reason: redo ? JsonViewerReason.redo : JsonViewerReason.undo,
      event: event.nativeEvent,
    }
    edit(() => (redo ? api.redo(call) : api.undo(call)), nodeOf(target) !== undefined)
  }

  return { actions, bar, onTreeKey, onUndoKey }
}

export { useJsonViewerEdits }
