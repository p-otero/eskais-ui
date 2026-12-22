import { createChange, definePrimitive, dispatch, type ChangeDetails } from "@ui-sdk/core"
import { visibleTreeRows } from "@ui-sdk/react/tree"

import { callOf, jsonViewerEditing, type JsonViewerValueDetails } from "@/components/ui/json-viewer-editing"
import type { JsonSyntaxError } from "@/components/ui/json-viewer-edit"
import {
  JsonViewerMode,
  ROOT,
  ancestorsOf,
  branchesTo,
  copyText,
  findJson,
  indexOf,
  opens,
  previewOf,
  resolvePath,
  type JsonIndex,
  type JsonNode,
} from "@/components/ui/json-viewer-model"
import { settled, unavailable, type ActionCall } from "@/lib/action-refusal"

/**
 * Why branches opened, the selection moved, a value was copied or the JSON changed: the tree's own reasons, a search
 * ("find-match", which isn't in UI SDK's shared vocabulary, for typing a query or stepping through its matches), an
 * edit (a field committed, a shortcut, a press, typing in the text) or a call.
 */
const JsonViewerReason = {
  itemPress: "item-press",
  triggerPress: "trigger-press",
  navigation: "list-navigation",
  findInPage: "find-in-page",
  find: "find-match",
  copy: "copy",
  inputCommit: "input-commit",
  inputChange: "input-change",
  shortcut: "shortcut",
  moveKey: "move-key",
  action: "action",
  removePress: "remove-press",
  undo: "undo",
  redo: "redo",
  imperative: "imperative",
} as const
type JsonViewerReason = (typeof JsonViewerReason)[keyof typeof JsonViewerReason]

/** What Copy writes: the node's path (`$.users[0].name`) or its value. */
const JsonCopyTarget = { path: "path", value: "value" } as const
type JsonCopyTarget = (typeof JsonCopyTarget)[keyof typeof JsonCopyTarget]

type JsonViewerCall = { reason?: JsonViewerReason; event?: Event }
type ResolvedCall = ActionCall & { reason: JsonViewerReason }

type JsonViewerOptions = {
  /** The JSON, when the app holds it. */
  value?: unknown
  defaultValue?: unknown
  onValueChange?: (value: unknown, details: JsonViewerValueDetails) => void
  /** `false` lets people and agents edit the JSON. @defaultValue true */
  readOnly?: boolean
  mode?: JsonViewerMode
  defaultMode?: JsonViewerMode
  onModeChange?: (mode: JsonViewerMode, details: ChangeDetails<JsonViewerReason>) => void
  expanded?: readonly string[]
  defaultExpanded?: readonly string[]
  /** How many levels open at first when `defaultExpanded` isn't given. @defaultValue 1 */
  expandDepth?: number
  onExpandedChange?: (expanded: string[], details: ChangeDetails<JsonViewerReason>) => void
  selected?: string | null
  defaultSelected?: string | null
  onSelectedChange?: (path: string | null, details: ChangeDetails<JsonViewerReason>) => void
  onCopy?: (
    text: string,
    details: ChangeDetails<JsonViewerReason> & {
      path: string
      target: JsonCopyTarget
    },
  ) => void
}

type JsonViewerState = {
  value: unknown
  mode: JsonViewerMode
  /** The JSON as the text mode holds it, which may not parse. */
  text: string
  textError: JsonSyntaxError | null
  canUndo: boolean
  canRedo: boolean
  expanded: string[]
  selected: string | null
  query: string
  matches: string[]
  match: number
  copied: JsonCopyTarget | null
}

const COPIED_FOR = 2000
const AGENT_ITEMS = 500

const isCopyTarget = (value: unknown): value is JsonCopyTarget =>
  value === JsonCopyTarget.path || value === JsonCopyTarget.value

const initialValue = (options: JsonViewerOptions) =>
  options.value === undefined ? options.defaultValue : options.value

/**
 * A JSON value as a tree: branches that open, one selected node to copy, and a search that opens the way to each
 * match. Agents `expand` and `collapse` a path, `select` one, `find` text and `copy` a path or value. With
 * `readOnly: false` they also `set`, `insert`, `rename`, `convert` and `move` entries, `undo` and `redo`, and switch
 * to the text with `setMode`; `remove` is on the `json-viewer-removal` part, which asks a person first.
 */
const jsonViewer = definePrimitive({
  name: "json-viewer",
  options: {
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    readOnly: "boolean",
    mode: "value",
    defaultMode: "value",
    onModeChange: "callback",
    expanded: "list",
    defaultExpanded: "list",
    expandDepth: "value",
    onExpandedChange: "callback",
    selected: "value",
    defaultSelected: "value",
    onSelectedChange: "callback",
    onCopy: "callback",
  },
  state: (options: JsonViewerOptions): JsonViewerState => {
    const value = initialValue(options)
    return {
      value,
      mode: options.mode ?? options.defaultMode ?? JsonViewerMode.tree,
      text: "",
      textError: null,
      canUndo: false,
      canRedo: false,
      expanded: [
        ...(options.expanded ?? options.defaultExpanded ?? branchesTo(indexOf(value), options.expandDepth ?? 1)),
      ],
      selected: (options.selected === undefined ? options.defaultSelected : options.selected) ?? null,
      query: "",
      matches: [],
      match: -1,
      copied: null,
    }
  },
  sync: (options) => ({
    ...(options.value === undefined ? {} : { value: options.value }),
    ...(options.mode === undefined ? {} : { mode: options.mode }),
    ...(options.expanded === undefined ? {} : { expanded: [...options.expanded] }),
    ...(options.selected === undefined ? {} : { selected: options.selected }),
  }),
  controlled: ["value", "mode", "expanded", "selected"],
  api: (context) => {
    const change = createChange(context)
    let timer: ReturnType<typeof setTimeout> | undefined
    context.onDestroy(() => {
      clearTimeout(timer)
    })
    let last: JsonIndex | undefined
    // Workaround: a render passes the value it read, so a compiler that memoizes calls keeps the index in step with it.
    const index = (value: unknown = context.store.get().value) => {
      last = indexOf(value, last)
      return last
    }
    const nodeAt = (path: unknown, action: string): JsonNode => {
      const found = typeof path === "string" ? resolvePath(index(), path) : undefined
      const node = found === undefined ? undefined : index().nodes.get(found)
      if (!node) throw new RangeError(`\`${action}\` found no path "${String(path)}" in the JSON.`)
      return node
    }
    const branchAt = (path: unknown, action: string) => {
      const node = nodeAt(path, action)
      if (!opens(node.kind)) throw new RangeError(`"${node.path}" is a ${node.kind}, which doesn't open.`)
      return node
    }
    const openTo = (paths: readonly string[], action: string, call: ResolvedCall) => {
      const { expanded } = context.store.get()
      const missing = paths.filter((path) => !expanded.includes(path))
      return missing.length === 0 || settled(change("expanded", [...expanded, ...missing], call), action, call)
    }
    const selectNode = (node: JsonNode, action: string, call: ResolvedCall) => {
      if (!openTo(ancestorsOf(index().nodes, node.path), action, call)) return false
      if (context.store.get().selected === node.path) return true
      return settled(change("selected", node.path, call), action, call)
    }
    const goTo = (match: number, call: ResolvedCall, action: string) => {
      const { matches } = context.store.get()
      const path = matches[match]
      if (path === undefined) return false
      context.store.set({ match })
      return selectNode(nodeAt(path, action), action, call)
    }
    const editing = jsonViewerEditing({
      store: context.store,
      options: context.options,
      index,
      changeValue: (value, details) => change("value", value, details),
      changeMode: (mode, call) => change("mode", mode, call),
      changeExpanded: (expanded, call) => change("expanded", expanded, call),
      changeSelected: (path, call) => change("selected", path, call),
      nodeAt,
    })

    const api = {
      ...editing,
      index,
      setExpanded(expanded: readonly string[], call?: JsonViewerCall) {
        const resolved = callOf(call, JsonViewerReason.itemPress)
        return settled(change("expanded", [...expanded], resolved), "setExpanded", resolved)
      },
      setSelected(path: string | null, call?: JsonViewerCall) {
        const resolved = callOf(call, JsonViewerReason.itemPress)
        return settled(change("selected", path, resolved), "select", resolved)
      },
      /** Opens a branch and the branches it's in. */
      expand(path: string, call?: JsonViewerCall) {
        const node = branchAt(path, "expand")
        const resolved = callOf(call, JsonViewerReason.triggerPress)
        if (node.parent === null) return true
        return openTo([...ancestorsOf(index().nodes, node.path), node.path], "expand", resolved)
      },
      collapse(path: string, call?: JsonViewerCall) {
        const node = branchAt(path, "collapse")
        const resolved = callOf(call, JsonViewerReason.triggerPress)
        const { expanded } = context.store.get()
        if (!expanded.includes(node.path)) return true
        return settled(
          change(
            "expanded",
            expanded.filter((open) => open !== node.path),
            resolved,
          ),
          "collapse",
          resolved,
        )
      },
      /** Selects a node, opening the branches it's in. */
      select(path: string, call?: JsonViewerCall) {
        return selectNode(nodeAt(path, "select"), "select", callOf(call, JsonViewerReason.itemPress))
      },
      /** The query as a person types it: matches keys and values, and selects the first match. */
      setQuery(query: string, call?: JsonViewerCall) {
        const matches = findJson(index(), query)
        context.store.set({
          query,
          matches,
          match: matches.length > 0 ? 0 : -1,
        })
        if (matches.length > 0) goTo(0, callOf(call, JsonViewerReason.find), "find")
        return matches
      },
      /** Selects the first key or value that holds `text`; an agent's step fails when nothing does. */
      find(text: string, call?: JsonViewerCall) {
        const resolved = callOf(call, JsonViewerReason.find)
        if (typeof text !== "string" || text.trim() === "") throw new TypeError("`find` needs the text to look for.")
        if (context.store.get().mode === JsonViewerMode.text)
          return unavailable("find", "isn't available while the JSON shows as text", resolved)
        const matches = api.setQuery(text, call)
        if (matches.length === 0) return unavailable("find", `found no key or value holding "${text}"`, resolved)
        return matches
      },
      /** Moves to the next match, or the previous one with `step` -1, wrapping round. */
      stepMatch(step: 1 | -1, call?: JsonViewerCall) {
        const resolved = callOf(call, JsonViewerReason.find)
        const { matches, match } = context.store.get()
        if (matches.length === 0) return unavailable(step > 0 ? "next" : "previous", "has no match to go to", resolved)
        return goTo((match + step + matches.length) % matches.length, resolved, step > 0 ? "next" : "previous")
      },
      /** Copies a node's path or value; the selected node's, or the whole value, when `path` is left out. */
      copy(path?: string | null, target: JsonCopyTarget = JsonCopyTarget.value, call?: JsonViewerCall) {
        const resolved = callOf(call, JsonViewerReason.copy)
        if (!isCopyTarget(target)) throw new RangeError(`\`copy\` copies "path" or "value", not "${String(target)}".`)
        const node = nodeAt(path ?? context.store.get().selected ?? ROOT, "copy")
        const text = target === JsonCopyTarget.path ? node.path : copyText(node)
        const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard
        if (!clipboard) return unavailable("copy", "isn't available: the page has no clipboard access", resolved)
        return clipboard.writeText(text).then(
          () => {
            clearTimeout(timer)
            context.store.set({ copied: target })
            timer = setTimeout(() => {
              context.store.set({ copied: null })
            }, COPIED_FOR)
            dispatch(context, "onCopy", text, {
              ...resolved,
              path: node.path,
              target,
            })
            return true
          },
          () => unavailable("copy", "was blocked by the browser", resolved),
        )
      },
      selectedPath: () => context.store.get().selected,
      expandedPaths: () => context.store.get().expanded,
      /** The rows that show, as agents list them, up to 500. */
      entries: () =>
        visibleTreeRows(index().items, context.store.get().expanded)
          .slice(0, AGENT_ITEMS)
          .flatMap(({ item }) => {
            const node = index().nodes.get(item.value)
            return node
              ? [
                  {
                    value: node.path,
                    label: `${node.path}: ${previewOf(node)}`,
                  },
                ]
              : []
          }),
    }
    return api
  },
  slots: (slot) => ({
    root: slot<
      {},
      {
        copied: JsonCopyTarget | null
        selected: string | null
        mode: JsonViewerMode
      }
    >({
      state: (state) => ({
        copied: state.copied,
        selected: state.selected,
        mode: state.mode,
      }),
      attrs: (state) => ({
        role: "region",
        "data-copied": state.copied ?? undefined,
        "data-mode": state.mode,
      }),
    }),
  }),
  agent: {
    actions: [
      "expand",
      "collapse",
      "select",
      "find",
      "copy",
      "set",
      "insert",
      "rename",
      "convert",
      "move",
      "undo",
      "redo",
      "setMode",
    ],
    items: (api) => api.entries(),
  },
})

type JsonViewerRemovalOptions = {
  /** Removes the entry at a path; throws with why when it can't. */
  onRemove?: (path: unknown, press?: Event) => unknown
}

// Security: `remove` apart from the viewer's other actions, so it carries `data-agent-confirm` and they don't.
const jsonViewerRemoval = definePrimitive({
  name: "json-viewer-removal",
  options: { onRemove: "action" },
  state: (_options: JsonViewerRemovalOptions) => ({}),
  api: (context) => ({
    /** Removes the entry at `path`, an object's key or an array's item. */
    remove(path: unknown, press?: Event) {
      return context.options().onRemove?.(path, press) ?? false
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["remove"] },
})

export { JsonCopyTarget, JsonViewerMode, JsonViewerReason, jsonViewer, jsonViewerRemoval }
export type { JsonViewerCall, JsonViewerOptions, JsonViewerState, ResolvedCall }
