import { createChange, definePrimitive, dispatch, type ChangeDetails } from "@ui-sdk/core"
import { visibleTreeRows } from "@ui-sdk/react/tree"

import {
  ancestorsOf,
  copyText,
  findJson,
  opens,
  previewOf,
  resolvePath,
  type JsonIndex,
  type JsonNode,
} from "@/components/ui/json-viewer-model"
import { settled, unavailable, type ActionCall } from "@/lib/action-refusal"

/**
 * Why branches opened, the selection moved or a value was copied: the tree's own reasons, a search ("find-match",
 * which isn't in UI SDK's shared vocabulary, for typing a query or stepping through its matches), or a call.
 */
const JsonViewerReason = {
  itemPress: "item-press",
  triggerPress: "trigger-press",
  navigation: "list-navigation",
  findInPage: "find-in-page",
  find: "find-match",
  copy: "copy",
  imperative: "imperative",
} as const
type JsonViewerReason = (typeof JsonViewerReason)[keyof typeof JsonViewerReason]

/** What Copy writes: the node's path (`$.users[0].name`) or its value. */
const JsonCopyTarget = { path: "path", value: "value" } as const
type JsonCopyTarget = (typeof JsonCopyTarget)[keyof typeof JsonCopyTarget]

type JsonViewerCall = { reason?: JsonViewerReason; event?: Event }

type JsonViewerOptions = {
  index?: JsonIndex
  expanded?: readonly string[]
  defaultExpanded?: readonly string[]
  onExpandedChange?: (expanded: string[], details: ChangeDetails<JsonViewerReason>) => void
  selected?: string | null
  defaultSelected?: string | null
  onSelectedChange?: (path: string | null, details: ChangeDetails<JsonViewerReason>) => void
  onCopy?: (text: string, details: ChangeDetails<JsonViewerReason> & { path: string; target: JsonCopyTarget }) => void
}

const COPIED_FOR = 2000
const AGENT_ITEMS = 500

const isCopyTarget = (value: unknown): value is JsonCopyTarget =>
  value === JsonCopyTarget.path || value === JsonCopyTarget.value

function callOf(
  call: JsonViewerCall | undefined,
  fallback: JsonViewerReason,
): ActionCall & { reason: JsonViewerReason } {
  if (!call?.event) return { reason: call?.reason ?? JsonViewerReason.imperative }
  return { reason: call.reason ?? fallback, event: call.event }
}

const emptyIndex: JsonIndex = { items: [], nodes: new Map(), order: [] }

/**
 * A JSON value as a tree: branches that open, one selected node to copy, and a search that opens the way to each
 * match. Agents `expand` and `collapse` a path, `select` one, `find` text and `copy` a path or value.
 */
const jsonViewer = definePrimitive({
  name: "json-viewer",
  options: {
    index: "value",
    expanded: "list",
    defaultExpanded: "list",
    onExpandedChange: "callback",
    selected: "value",
    defaultSelected: "value",
    onSelectedChange: "callback",
    onCopy: "callback",
  },
  state: (options: JsonViewerOptions) => ({
    expanded: [...(options.expanded ?? options.defaultExpanded ?? [])],
    selected: (options.selected === undefined ? options.defaultSelected : options.selected) ?? null,
    query: "",
    matches: [] as string[],
    match: -1,
    copied: null as JsonCopyTarget | null,
  }),
  sync: (options) => ({
    ...(options.expanded === undefined ? {} : { expanded: [...options.expanded] }),
    ...(options.selected === undefined ? {} : { selected: options.selected }),
  }),
  controlled: ["expanded", "selected"],
  api: (context) => {
    const change = createChange(context)
    let timer: ReturnType<typeof setTimeout> | undefined
    context.onDestroy(() => {
      clearTimeout(timer)
    })
    const index = () => context.options().index ?? emptyIndex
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
    const openTo = (paths: readonly string[], action: string, call: ActionCall & { reason: JsonViewerReason }) => {
      const { expanded } = context.store.get()
      const missing = paths.filter((path) => !expanded.includes(path))
      return missing.length === 0 || settled(change("expanded", [...expanded, ...missing], call), action, call)
    }
    const selectNode = (node: JsonNode, action: string, call: ActionCall & { reason: JsonViewerReason }) => {
      if (!openTo(ancestorsOf(index().nodes, node.path), action, call)) return false
      if (context.store.get().selected === node.path) return true
      return settled(change("selected", node.path, call), action, call)
    }
    const goTo = (match: number, call: ActionCall & { reason: JsonViewerReason }, action: string) => {
      const { matches } = context.store.get()
      const path = matches[match]
      if (path === undefined) return false
      context.store.set({ match })
      return selectNode(nodeAt(path, action), action, call)
    }

    const api = {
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
        context.store.set({ query, matches, match: matches.length > 0 ? 0 : -1 })
        if (matches.length > 0) goTo(0, callOf(call, JsonViewerReason.find), "find")
        return matches
      },
      /** Selects the first key or value that holds `text`; an agent's step fails when nothing does. */
      find(text: string, call?: JsonViewerCall) {
        const resolved = callOf(call, JsonViewerReason.find)
        if (typeof text !== "string" || text.trim() === "") throw new TypeError("`find` needs the text to look for.")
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
        const node = nodeAt(path ?? context.store.get().selected ?? "$", "copy")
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
            dispatch(context, "onCopy", text, { ...resolved, path: node.path, target })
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
            return node ? [{ value: node.path, label: `${node.path}: ${previewOf(node)}` }] : []
          }),
    }
    return api
  },
  slots: (slot) => ({
    root: slot<{}, { copied: JsonCopyTarget | null; selected: string | null }>({
      state: (state) => ({ copied: state.copied, selected: state.selected }),
      attrs: (state) => ({ role: "region", "data-copied": state.copied ?? undefined }),
    }),
  }),
  agent: { actions: ["expand", "collapse", "select", "find", "copy"], items: (api) => api.entries() },
})

export { JsonCopyTarget, JsonViewerReason, jsonViewer }
export type { JsonViewerCall, JsonViewerOptions }
