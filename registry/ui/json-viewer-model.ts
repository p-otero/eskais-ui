import type { TreeItemData } from "@ui-sdk/react/tree"

import { isRecord } from "@/lib/narrow"

/** What a JSON value is, which sets its colour and whether it opens. */
const JsonKind = {
  object: "object",
  array: "array",
  string: "string",
  number: "number",
  boolean: "boolean",
  null: "null",
} as const
type JsonKind = (typeof JsonKind)[keyof typeof JsonKind]

/** The tree, or the JSON as text in an editor. */
const JsonViewerMode = { tree: "tree", text: "text" } as const
type JsonViewerMode = (typeof JsonViewerMode)[keyof typeof JsonViewerMode]

/** A property name, or an array index. */
type JsonKey = string | number

type JsonNode = {
  /** `$.users[0].name`, the path an agent and Copy path use. */
  path: string
  /** The property name or index, as the row shows it; `$` for the root. */
  key: string
  /** The property name or the index itself; `$` for the root. */
  name: JsonKey
  kind: JsonKind
  value: unknown
  parent: string | null
  /** An object's keys or an array's items. */
  size: number
  /** The tree's item for the row; the root of an object or array has none. */
  item: TreeItemData | undefined
}

type JsonIndex = {
  items: TreeItemData[]
  nodes: ReadonlyMap<string, JsonNode>
  /** Every path in document order, for search and agents. */
  order: readonly string[]
}

const ROOT = "$"
const identifier = /^[A-Za-z_$][\w$]*$/

function childPath(parent: string, key: string | number) {
  if (typeof key === "number") return `${parent}[${String(key)}]`
  return identifier.test(key) ? `${parent}.${key}` : `${parent}[${JSON.stringify(key)}]`
}

function kindOf(value: unknown): JsonKind {
  if (value === null || value === undefined) return JsonKind.null
  if (Array.isArray(value)) return JsonKind.array
  if (typeof value === "string") return JsonKind.string
  if (typeof value === "number" || typeof value === "bigint") return JsonKind.number
  if (typeof value === "boolean") return JsonKind.boolean
  return isRecord(value) ? JsonKind.object : JsonKind.string
}

function entriesOf(value: unknown): [string | number, unknown][] {
  if (Array.isArray(value)) return value.map((item: unknown, index): [number, unknown] => [index, item])
  return isRecord(value) ? Object.entries(value) : []
}

const opens = (kind: JsonKind) => kind === JsonKind.object || kind === JsonKind.array

/**
 * The tree of a JSON value: the root's entries at the top level, or the value alone when it holds none. Given the
 * index of the value before an edit, it keeps the nodes and items of every entry the edit didn't reach, so their rows
 * don't render again.
 */
function indexJson(value: unknown, previous?: JsonIndex): JsonIndex {
  const nodes = new Map<string, JsonNode>()
  const order: string[] = []
  const reuse = (node: JsonNode) => {
    nodes.set(node.path, node)
    order.push(node.path)
    for (const child of node.item?.children ?? []) {
      const kept = previous?.nodes.get(child.value)
      if (kept) reuse(kept)
    }
  }
  const visit = (name: JsonKey, path: string, entry: unknown, parent: string | null): TreeItemData => {
    const before = previous?.nodes.get(path)
    if (before?.item && before.value === entry && before.parent === parent) {
      reuse(before)
      return before.item
    }
    const kind = kindOf(entry)
    const children = opens(kind) ? entriesOf(entry) : []
    const key = String(name)
    const item: TreeItemData = { value: path, label: key }
    const node: JsonNode = {
      path,
      key,
      name,
      kind,
      value: entry,
      parent,
      size: children.length,
      item,
    }
    nodes.set(path, node)
    order.push(path)
    if (opens(kind))
      item.children = children.map(([childKey, child]) => visit(childKey, childPath(path, childKey), child, path))
    return item
  }
  const rootKind = kindOf(value)
  if (!opens(rootKind)) return { items: [visit(ROOT, ROOT, value, null)], nodes, order }
  const entries = entriesOf(value)
  nodes.set(ROOT, {
    path: ROOT,
    key: ROOT,
    name: ROOT,
    kind: rootKind,
    value,
    parent: null,
    size: entries.length,
    item: undefined,
  })
  const items = entries.map(([key, child]) => visit(key, childPath(ROOT, key), child, ROOT))
  return { items, nodes, order }
}

const indexes = new WeakMap<object, JsonIndex>()

/** The index of a value, kept for as long as the value is, and built from `previous` the first time. */
function indexOf(value: unknown, previous?: JsonIndex): JsonIndex {
  if (typeof value !== "object" || value === null) return indexJson(value, previous)
  const known = indexes.get(value)
  if (known) return known
  const index = indexJson(value, previous)
  indexes.set(value, index)
  return index
}

const segment = /^(?:\.([A-Za-z_$][\w$]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\])/

/** The keys a path names from the root, or `undefined` when it isn't one: `$.a[0]["b c"]` is `["a", 0, "b c"]`. */
function parsePath(path: string): JsonKey[] | undefined {
  let rest = path.trim()
  if (rest.startsWith(ROOT)) rest = rest.slice(ROOT.length)
  else if (rest !== "" && !rest.startsWith(".") && !rest.startsWith("[")) rest = `.${rest}`
  const keys: JsonKey[] = []
  while (rest !== "") {
    const found = segment.exec(rest)
    if (!found) return undefined
    const [whole, name, at, quoted] = found
    if (name !== undefined) keys.push(name)
    else if (at !== undefined) keys.push(Number(at))
    else if (quoted !== undefined) {
      const parsed: unknown = JSON.parse(quoted)
      if (typeof parsed !== "string") return undefined
      keys.push(parsed)
    }
    rest = rest.slice(whole.length)
  }
  return keys
}

/** The path of the keys from the root, as the tree names it. */
const pathOf = (keys: readonly JsonKey[]) => keys.reduce<string>((path, key) => childPath(path, key), ROOT)

const PREVIEW_LENGTH = 120

/** A value on one line: a string quoted and cut, a branch as its brackets and count, language-free. */
function previewOf(node: JsonNode): string {
  switch (node.kind) {
    case JsonKind.object:
      return `{${String(node.size)}}`
    case JsonKind.array:
      return `[${String(node.size)}]`
    case JsonKind.string: {
      const text = JSON.stringify(typeof node.value === "string" ? node.value : String(node.value))
      return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH - 2)}…"` : text
    }
    case JsonKind.null:
      return "null"
    default:
      return String(node.value)
  }
}

/** What Copy value writes: a string as it is, anything else as indented JSON. */
function copyText(node: JsonNode): string {
  if (node.kind === JsonKind.string && typeof node.value === "string") return node.value
  return JSON.stringify(node.value, null, 2)
}

function ancestorsOf(nodes: ReadonlyMap<string, JsonNode>, path: string): string[] {
  const parents: string[] = []
  let parent = nodes.get(path)?.parent ?? null
  while (parent !== null && parent !== ROOT) {
    parents.unshift(parent)
    parent = nodes.get(parent)?.parent ?? null
  }
  return parents
}

/** The paths whose key or value holds `query`, case and accents aside, in document order. */
function findJson(index: JsonIndex, query: string): string[] {
  const wanted = fold(query.trim())
  if (wanted === "") return []
  return index.order.filter((path) => {
    const node = index.nodes.get(path)
    if (!node || path === ROOT) return false
    if (fold(node.key).includes(wanted)) return true
    return (
      !opens(node.kind) && fold(node.kind === JsonKind.string ? stringValue(node) : previewOf(node)).includes(wanted)
    )
  })
}

const stringValue = (node: JsonNode) => (typeof node.value === "string" ? node.value : "")

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase()

/** The branches down to `depth` levels, from the top: 1 opens the top-level entries' own children. */
function branchesTo(index: JsonIndex, depth: number): string[] {
  if (depth <= 0) return []
  return index.order.filter((path) => {
    const node = index.nodes.get(path)
    return node !== undefined && opens(node.kind) && path !== ROOT && ancestorsOf(index.nodes, path).length < depth
  })
}

/** An agent's path as written: `$.a[0]`, `a[0]`, `.a` or `[0]`. */
function resolvePath(index: JsonIndex, path: string): string | undefined {
  const trimmed = path.trim()
  const candidates = [trimmed, `${ROOT}${trimmed}`, `${ROOT}.${trimmed}`]
  return candidates.find((candidate) => index.nodes.has(candidate))
}

export {
  JsonKind,
  JsonViewerMode,
  ROOT,
  ancestorsOf,
  branchesTo,
  childPath,
  copyText,
  entriesOf,
  findJson,
  indexJson,
  indexOf,
  kindOf,
  opens,
  parsePath,
  pathOf,
  previewOf,
  resolvePath,
}
export type { JsonIndex, JsonKey, JsonNode }
