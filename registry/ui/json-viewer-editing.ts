import type { ChangeDetails, Store } from "@ui-sdk/core"

import {
  JsonEditErrorCode,
  JsonOperation,
  applyEdit,
  emptyLike,
  freeKey,
  parseJsonText,
  remapPath,
  type JsonEdit,
  type JsonEditError,
} from "@/components/ui/json-viewer-edit"
import {
  JsonKind,
  JsonViewerMode,
  ROOT,
  indexOf,
  opens,
  parsePath,
  pathOf,
  type JsonIndex,
  type JsonKey,
  type JsonNode,
} from "@/components/ui/json-viewer-model"
import type {
  JsonViewerCall,
  JsonViewerOptions,
  JsonViewerReason,
  JsonViewerState,
  ResolvedCall,
} from "@/components/ui/json-viewer-primitive"
import { isOneOf } from "@/lib/narrow"
import { settled, unavailable } from "@/lib/action-refusal"

/** What `onValueChange` hears besides the value: the path the change reached and what it did there. */
type JsonViewerValueDetails = ChangeDetails<JsonViewerReason> & {
  path: string
  operation: JsonOperation
}

type EditingContext = {
  store: Store<JsonViewerState>
  options: () => JsonViewerOptions
  index: () => JsonIndex
  changeValue: (value: unknown, details: ResolvedCall & { path: string; operation: JsonOperation }) => boolean
  changeMode: (mode: JsonViewerMode, call: ResolvedCall) => boolean
  changeExpanded: (expanded: string[], call: ResolvedCall) => boolean
  changeSelected: (path: string | null, call: ResolvedCall) => boolean
  nodeAt: (path: unknown, action: string) => JsonNode
}

const HISTORY_LIMIT = 200
const kinds = Object.values(JsonKind)
const modes = Object.values(JsonViewerMode)

function callOf(call: JsonViewerCall | undefined, fallback: JsonViewerReason): ResolvedCall {
  if (!call?.event) return { reason: call?.reason ?? "imperative" }
  return { reason: call.reason ?? fallback, event: call.event }
}

function whyNot(error: JsonEditError): string {
  switch (error.code) {
    case JsonEditErrorCode.missing:
      return `found no path "${error.path}" in the JSON`
    case JsonEditErrorCode.root:
      return "can't change the root's key or remove the root"
    case JsonEditErrorCode.notContainer:
      return `can't add to "${error.path}": a ${error.kind} holds no entries`
    case JsonEditErrorCode.notArray:
      return `can only move an array's items, and "${error.path}" isn't one`
    case JsonEditErrorCode.duplicateKey:
      return `can't use "${error.key}": the object already has it`
    case JsonEditErrorCode.outOfRange:
      return `can't use index ${String(error.index)}: the array has ${String(error.size)} items`
    case JsonEditErrorCode.notJson:
      return "needs a JSON value: no undefined, functions, NaN or cycles"
  }
}

const format = (value: unknown) => JSON.stringify(value, null, 2)

/** The edits of a JSON viewer: each one a step back for undo, with the open branches and selection following. */
function jsonViewerEditing(context: EditingContext) {
  const { store } = context
  let past: unknown[] = []
  let future: unknown[] = []
  let present: unknown = store.get().value
  let typing = false
  let textOf: unknown

  const remember = () => {
    store.set({ canUndo: past.length > 0, canRedo: future.length > 0 })
  }
  const record = (before: unknown, after: unknown, joins = false) => {
    if (present !== before) {
      past = []
      future = []
    }
    if (!joins) past = [...past.slice(-HISTORY_LIMIT + 1), before]
    future = []
    present = after
    remember()
  }

  const available = (action: string, call: ResolvedCall) => {
    if (context.options().readOnly !== false) return unavailable(action, "isn't available: the JSON is read-only", call)
    const { mode, textError } = store.get()
    if (mode === JsonViewerMode.text && textError)
      return unavailable(
        action,
        `isn't available while the text isn't JSON (line ${String(textError.line)}, column ${String(textError.column)})`,
        call,
      )
    return true
  }

  const follow = (edit: JsonEdit | null, value: unknown, focus: string | null, call: ResolvedCall) => {
    const next = indexOf(value, context.index())
    const { expanded, selected } = store.get()
    const moved = (path: string) => (edit ? remapPath(path, edit) : path)
    const open = [
      ...new Set(
        expanded.flatMap((path) => {
          const to = moved(path)
          const node = to === null ? undefined : next.nodes.get(to)
          return node && opens(node.kind) ? [node.path] : []
        }),
      ),
    ]
    if (open.length !== expanded.length || open.some((path, at) => path !== expanded[at]))
      context.changeExpanded(open, call)
    const target = focus ?? (selected === null ? null : moved(selected))
    const selection = target !== null && next.nodes.has(target) && target !== ROOT ? target : null
    if (selection !== selected) context.changeSelected(selection, call)
  }

  const removalFocus = (keys: readonly JsonKey[]) => {
    const index = context.index()
    const parent = pathOf(keys.slice(0, -1))
    const siblings = (parent === ROOT ? index.items : (index.nodes.get(parent)?.item?.children ?? [])).map(
      (item) => item.value,
    )
    const position = siblings.indexOf(pathOf(keys))
    return (value: unknown) => {
      const next = indexOf(value, index)
      const list = parent === ROOT ? next.items : (next.nodes.get(parent)?.item?.children ?? [])
      return (list[position] ?? list[position - 1])?.value ?? (parent === ROOT ? null : parent)
    }
  }

  const apply = (action: string, edit: JsonEdit, call: ResolvedCall, at?: number) => {
    if (!available(action, call)) return false
    const before = store.get().value
    const result = applyEdit(before, edit, at)
    if ("error" in result) return unavailable(action, whyNot(result.error), call)
    if (result.value === before) return true
    const focus = edit.operation === JsonOperation.remove ? removalFocus(edit.path) : () => result.path
    const accepted = context.changeValue(result.value, {
      ...call,
      path: result.path,
      operation: edit.operation,
    })
    if (!settled(accepted, action, call)) return false
    record(before, result.value)
    typing = false
    if (store.get().mode === JsonViewerMode.text) {
      textOf = result.value
      store.set({ text: format(result.value), textError: null })
    }
    follow(edit, result.value, focus(result.value), call)
    return true
  }

  const keysAt = (path: unknown, action: string) => {
    const node = context.nodeAt(path, action)
    return { node, keys: parsePath(node.path) ?? [] }
  }

  const step = (direction: typeof JsonOperation.undo | typeof JsonOperation.redo, call: ResolvedCall) => {
    if (!available(direction, call)) return false
    const { value } = store.get()
    if (value !== present) {
      past = []
      future = []
      remember()
    }
    const stack = direction === JsonOperation.undo ? past : future
    const target = stack.at(-1)
    if (stack.length === 0)
      return unavailable(direction, `has nothing to ${direction === JsonOperation.undo ? "undo" : "redo"}`, call)
    if (
      !settled(
        context.changeValue(target, {
          ...call,
          path: ROOT,
          operation: direction,
        }),
        direction,
        call,
      )
    )
      return false
    if (direction === JsonOperation.undo) {
      past = past.slice(0, -1)
      future = [...future, value]
    } else {
      future = future.slice(0, -1)
      past = [...past, value]
    }
    present = target
    typing = false
    remember()
    if (store.get().mode === JsonViewerMode.text) {
      textOf = target
      store.set({ text: format(target), textError: null })
    }
    follow(null, target, null, call)
    return true
  }

  const move = (path: string, index: number, call?: JsonViewerCall) => {
    const resolved = callOf(call, "move-key")
    if (!available("move", resolved)) return false
    return apply("move", { operation: "move", path: keysAt(path, "move").keys, index }, resolved)
  }

  return {
    /** Why an edit wouldn't apply, for a field to say before it commits; `null` when it would. */
    check(edit: JsonEdit): JsonEditError | null {
      const result = applyEdit(store.get().value, edit)
      return "error" in result ? result.error : null
    },
    /** Replaces the value at `path`; `$` replaces the whole JSON. */
    set(path: string, value: unknown, call?: JsonViewerCall) {
      const resolved = callOf(call, "input-commit")
      if (!available("set", resolved)) return false
      return apply("set", { operation: "set", path: keysAt(path, "set").keys, value }, resolved)
    },
    /** Adds an entry to the object or array at `path`: a new key, or an item at an index (the end when left out). */
    insert(path: string, key?: string | number, value: unknown = null, call?: JsonViewerCall) {
      const resolved = callOf(call, "action")
      if (!available("insert", resolved)) return false
      const { node, keys } = keysAt(path, "insert")
      const at =
        node.kind === JsonKind.array && (key === undefined || (typeof key === "string" && /^\d+$/.test(key)))
          ? key === undefined
            ? node.size
            : Number(key)
          : key
      if (at === undefined) return unavailable("insert", "needs the new entry's key", resolved)
      return apply("insert", { operation: "insert", path: keys, key: at, value }, resolved)
    },
    /**
     * A person's Add: a new entry beside the selected one, or at the end of an open or empty object or array, with an
     * empty value of its siblings' kind, under a key that's free. Returns the new entry's path.
     */
    add(path: string | null, newKey: string, call?: JsonViewerCall): string | false {
      const resolved = callOf(call, "action")
      if (!available("insert", resolved)) return false
      const index = context.index()
      const node = index.nodes.get(path ?? ROOT) ?? index.nodes.get(ROOT)
      if (!node) return false
      const inside =
        node.path === ROOT || (opens(node.kind) && (node.size === 0 || store.get().expanded.includes(node.path)))
      const parent = inside ? node : index.nodes.get(node.parent ?? ROOT)
      if (!parent || !opens(parent.kind)) return false
      const keys = parsePath(parent.path) ?? []
      const siblings = (parent.path === ROOT ? index.items : (parent.item?.children ?? [])).map((item) => item.value)
      const position = inside ? siblings.length : siblings.indexOf(node.path) + 1
      const value = emptyLike(index.nodes.get(siblings.at(position - 1) ?? "")?.kind)
      const key = parent.kind === JsonKind.array ? position : freeKey(parent.value, newKey)
      if (!apply("insert", { operation: "insert", path: keys, key, value }, resolved, position)) return false
      return pathOf([...keys, key])
    },
    /** Removes an object's key or an array's item. */
    remove(path: unknown, call?: JsonViewerCall) {
      const resolved = callOf(call, "remove-press")
      if (!available("remove", resolved)) return false
      return apply("remove", { operation: "remove", path: keysAt(path, "remove").keys }, resolved)
    },
    /** Renames an object's key, keeping its place among the others. */
    rename(path: string, key: string, call?: JsonViewerCall) {
      const resolved = callOf(call, "input-commit")
      if (!available("rename", resolved)) return false
      if (typeof key !== "string") throw new TypeError("`rename` needs the new key, a string.")
      return apply("rename", { operation: "rename", path: keysAt(path, "rename").keys, key }, resolved)
    },
    /** Changes a value's kind, keeping what can be kept: `"42"` becomes 42, an array's items an object's `0`, `1`… */
    convert(path: string, kind: JsonKind, call?: JsonViewerCall) {
      const resolved = callOf(call, "item-press")
      if (!isOneOf(kinds, kind))
        throw new RangeError(`\`convert\` takes one of ${kinds.join(", ")}, not "${String(kind)}".`)
      if (!available("convert", resolved)) return false
      return apply("convert", { operation: "convert", path: keysAt(path, "convert").keys, kind }, resolved)
    },
    /** Moves an array's item to another index. */
    move,
    /** Moves an array's item one place up (-1) or down (1). */
    shift(path: string, by: 1 | -1, call?: JsonViewerCall) {
      const node = context.nodeAt(path, "move")
      const at = typeof node.name === "number" ? node.name + by : Number.NaN
      return move(node.path, at, call)
    },
    undo(call?: JsonViewerCall) {
      return step(JsonOperation.undo, callOf(call, "undo"))
    },
    redo(call?: JsonViewerCall) {
      return step(JsonOperation.redo, callOf(call, "redo"))
    },
    /** Shows the tree or the text; the tree waits until the text is JSON. */
    setMode(mode: JsonViewerMode, call?: JsonViewerCall) {
      const resolved = callOf(call, "item-press")
      if (!isOneOf(modes, mode)) throw new RangeError(`\`setMode\` takes "tree" or "text", not "${String(mode)}".`)
      const state = store.get()
      if (state.mode === mode) return true
      if (mode === JsonViewerMode.text) {
        if (context.options().readOnly !== false)
          return unavailable("setMode", "can't show the text: the JSON is read-only", resolved)
        if (!settled(context.changeMode(mode, resolved), "setMode", resolved)) return false
        textOf = state.value
        typing = false
        store.set({ text: format(state.value), textError: null })
        return true
      }
      const parsed = parseJsonText(state.text)
      if ("error" in parsed)
        return unavailable(
          "setMode",
          `can't show the tree: the text isn't JSON (line ${String(parsed.error.line)}, column ${String(parsed.error.column)})`,
          resolved,
        )
      if (format(parsed.value) !== format(state.value)) {
        const accepted = context.changeValue(parsed.value, {
          ...resolved,
          path: ROOT,
          operation: JsonOperation.replace,
        })
        if (!settled(accepted, "setMode", resolved)) return false
        record(state.value, parsed.value, typing)
      }
      typing = false
      if (!settled(context.changeMode(mode, resolved), "setMode", resolved)) return false
      follow(null, store.get().value, null, resolved)
      return true
    },
    /** The text as a person types it: each change that parses becomes the value, all of them one step back. */
    setText(text: string, call?: JsonViewerCall) {
      const resolved = callOf(call, "input-change")
      const state = store.get()
      if (state.mode !== JsonViewerMode.text || text === state.text) return false
      const parsed = parseJsonText(text)
      store.set({ text, textError: "error" in parsed ? parsed.error : null })
      if ("error" in parsed || format(parsed.value) === format(state.value)) return true
      if (
        !context.changeValue(parsed.value, {
          ...resolved,
          path: ROOT,
          operation: JsonOperation.replace,
        })
      )
        return false
      record(state.value, parsed.value, typing)
      typing = true
      textOf = parsed.value
      return true
    },
    /** Writes the value into the text again when it changed from outside the text, unless the text has an error. */
    syncText(value: unknown) {
      const state = store.get()
      if (state.mode !== JsonViewerMode.text || value !== state.value || value === textOf || state.textError) return
      textOf = state.value
      store.set({ text: format(state.value) })
    },
  }
}

export { callOf, jsonViewerEditing }
export type { JsonViewerValueDetails }
