import { JsonKind, entriesOf, kindOf, opens, parsePath, pathOf, type JsonKey } from "@/components/ui/json-viewer-model"
import { isRecord } from "@/lib/narrow"

/** What an edit does, which `onValueChange` reports as `details.operation`. */
const JsonOperation = {
  set: "set",
  insert: "insert",
  remove: "remove",
  rename: "rename",
  move: "move",
  convert: "convert",
  replace: "replace",
  undo: "undo",
  redo: "redo",
} as const
type JsonOperation = (typeof JsonOperation)[keyof typeof JsonOperation]

type JsonEdit =
  | { operation: typeof JsonOperation.set; path: readonly JsonKey[]; value: unknown }
  | {
      operation: typeof JsonOperation.insert
      path: readonly JsonKey[]
      key: JsonKey
      value: unknown
    }
  | { operation: typeof JsonOperation.remove; path: readonly JsonKey[] }
  | { operation: typeof JsonOperation.rename; path: readonly JsonKey[]; key: string }
  | { operation: typeof JsonOperation.move; path: readonly JsonKey[]; index: number }
  | { operation: typeof JsonOperation.convert; path: readonly JsonKey[]; kind: JsonKind }

/** Why an edit can't apply: the path is gone, it's the root, the key is taken, the index is out of range… */
const JsonEditErrorCode = {
  missing: "missing",
  root: "root",
  notContainer: "not-container",
  notArray: "not-array",
  duplicateKey: "duplicate-key",
  outOfRange: "out-of-range",
  notJson: "not-json",
} as const
type JsonEditErrorCode = (typeof JsonEditErrorCode)[keyof typeof JsonEditErrorCode]

/** Why an edit can't apply, in words an agent's refusal reads after the action's name. */
type JsonEditError =
  | { code: typeof JsonEditErrorCode.missing; path: string }
  | { code: typeof JsonEditErrorCode.root }
  | { code: typeof JsonEditErrorCode.notContainer; path: string; kind: JsonKind }
  | { code: typeof JsonEditErrorCode.notArray; path: string }
  | { code: typeof JsonEditErrorCode.duplicateKey; key: string }
  | { code: typeof JsonEditErrorCode.outOfRange; index: number; size: number }
  | { code: typeof JsonEditErrorCode.notJson }

type JsonEditResult =
  | {
      value: unknown
      /** Where the edited entry is now: the new key or index, or the parent of an entry removed. */
      path: string
    }
  | { error: JsonEditError }

const missing = Symbol("missing")

function getIn(root: unknown, keys: readonly JsonKey[]): unknown {
  let value = root
  for (const key of keys) {
    if (Array.isArray(value) && typeof key === "number" && key < value.length) value = value[key]
    else if (isRecord(value) && typeof key === "string" && Object.hasOwn(value, key)) value = value[key]
    else return missing
  }
  return value
}

function updateIn(root: unknown, keys: readonly JsonKey[], update: (value: unknown) => unknown): unknown {
  if (keys.length === 0) return update(root)
  const [key, ...rest] = keys
  if (Array.isArray(root) && typeof key === "number") {
    const list: readonly unknown[] = root
    const copy = [...list]
    copy[key] = updateIn(list[key], rest, update)
    return copy
  }
  if (isRecord(root) && typeof key === "string") return { ...root, [key]: updateIn(root[key], rest, update) }
  return root
}

/** Whether a value is JSON: what `JSON.stringify` writes back as it was, with no cycles, functions or `undefined`. */
function isJson(value: unknown, seen = new Set<unknown>()): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true
  if (typeof value === "number") return Number.isFinite(value)
  if (typeof value !== "object" || seen.has(value)) return false
  seen.add(value)
  const fits = Array.isArray(value)
    ? value.every((item: unknown) => isJson(item, seen))
    : isRecord(value) && Object.values(value).every((item) => isJson(item, seen))
  seen.delete(value)
  return fits
}

const parentOf = (keys: readonly JsonKey[]) => keys.slice(0, -1)

function containerAt(root: unknown, keys: readonly JsonKey[]): { value: unknown; kind: JsonKind } | JsonEditError {
  const value = getIn(root, keys)
  if (value === missing) return { code: JsonEditErrorCode.missing, path: pathOf(keys) }
  const kind = kindOf(value)
  if (!opens(kind)) return { code: JsonEditErrorCode.notContainer, path: pathOf(keys), kind }
  return { value, kind }
}

function insertAt(container: unknown, key: JsonKey, value: unknown, at?: number): unknown {
  if (Array.isArray(container)) {
    const list: readonly unknown[] = container
    const copy = [...list]
    copy.splice(typeof key === "number" ? key : copy.length, 0, value)
    return copy
  }
  const entries = isRecord(container) ? Object.entries(container) : []
  entries.splice(at ?? entries.length, 0, [String(key), value])
  return Object.fromEntries(entries)
}

/**
 * A value of another kind, keeping what can be kept: a number's or boolean's text, a string that reads as a number or
 * `true`, an array's items as an object's `0`, `1`… and an object's values as an array.
 */
function convertValue(value: unknown, kind: JsonKind): unknown {
  const from = kindOf(value)
  if (from === kind) return value
  switch (kind) {
    case JsonKind.string:
      if (typeof value === "number" || typeof value === "boolean") return String(value)
      return opens(from) ? JSON.stringify(value) : ""
    case JsonKind.number: {
      if (typeof value === "boolean") return value ? 1 : 0
      const number = typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN
      return Number.isFinite(number) ? number : 0
    }
    case JsonKind.boolean:
      if (typeof value === "string") return value.trim() !== "" && value.trim() !== "false" && value.trim() !== "0"
      if (typeof value === "number") return value !== 0
      return opens(from) && entriesOf(value).length > 0
    case JsonKind.null:
      return null
    case JsonKind.object:
      return Array.isArray(value) ? Object.fromEntries(value.map((item: unknown, at) => [String(at), item])) : {}
    case JsonKind.array:
      if (isRecord(value)) return Object.values(value)
      return value === null ? [] : [value]
  }
}

/** The value a new entry starts with: an empty value of its siblings' kind, or an empty string. */
function emptyLike(kind: JsonKind | undefined): unknown {
  switch (kind) {
    case JsonKind.number:
      return 0
    case JsonKind.boolean:
      return false
    case JsonKind.null:
      return null
    case JsonKind.object:
      return {}
    case JsonKind.array:
      return []
    default:
      return ""
  }
}

/** A key the object doesn't have yet: `base`, then `base 2`, `base 3`… */
function freeKey(record: unknown, base: string): string {
  const taken = isRecord(record) ? record : {}
  if (!Object.hasOwn(taken, base)) return base
  let count = 2
  while (Object.hasOwn(taken, `${base} ${String(count)}`)) count++
  return `${base} ${String(count)}`
}

/** Applies one edit to a JSON value, sharing whatever it doesn't change. `at` places a new key among an object's. */
function applyEdit(root: unknown, edit: JsonEdit, at?: number): JsonEditResult {
  const { path } = edit
  switch (edit.operation) {
    case JsonOperation.set:
    case JsonOperation.convert: {
      if (getIn(root, path) === missing) return { error: { code: JsonEditErrorCode.missing, path: pathOf(path) } }
      if (edit.operation === JsonOperation.set && !isJson(edit.value))
        return { error: { code: JsonEditErrorCode.notJson } }
      const value = edit.operation === JsonOperation.set ? edit.value : convertValue(getIn(root, path), edit.kind)
      return { value: updateIn(root, path, () => value), path: pathOf(path) }
    }
    case JsonOperation.insert: {
      const parent = containerAt(root, path)
      if ("code" in parent) return { error: parent }
      if (!isJson(edit.value)) return { error: { code: JsonEditErrorCode.notJson } }
      if (parent.kind === JsonKind.array) {
        const size = entriesOf(parent.value).length
        const index = typeof edit.key === "number" ? edit.key : Number.NaN
        if (!Number.isInteger(index) || index < 0 || index > size)
          return { error: { code: JsonEditErrorCode.outOfRange, index, size } }
        return {
          value: updateIn(root, path, (list) => insertAt(list, index, edit.value)),
          path: pathOf([...path, index]),
        }
      }
      const key = String(edit.key)
      if (isRecord(parent.value) && Object.hasOwn(parent.value, key))
        return { error: { code: JsonEditErrorCode.duplicateKey, key } }
      return {
        value: updateIn(root, path, (record) => insertAt(record, key, edit.value, at)),
        path: pathOf([...path, key]),
      }
    }
    case JsonOperation.remove: {
      if (path.length === 0) return { error: { code: JsonEditErrorCode.root } }
      if (getIn(root, path) === missing) return { error: { code: JsonEditErrorCode.missing, path: pathOf(path) } }
      const key = path.at(-1)
      const value = updateIn(root, parentOf(path), (container) => {
        if (Array.isArray(container)) {
          const list: readonly unknown[] = container
          return list.filter((_item, index) => index !== key)
        }
        return isRecord(container)
          ? Object.fromEntries(Object.entries(container).filter(([name]) => name !== key))
          : container
      })
      return { value, path: pathOf(parentOf(path)) }
    }
    case JsonOperation.rename: {
      if (path.length === 0) return { error: { code: JsonEditErrorCode.root } }
      const parent = getIn(root, parentOf(path))
      const from = path.at(-1)
      if (!isRecord(parent) || typeof from !== "string" || !Object.hasOwn(parent, from))
        return {
          error: Array.isArray(parent)
            ? {
                code: JsonEditErrorCode.notContainer,
                path: pathOf(path),
                kind: JsonKind.array,
              }
            : { code: JsonEditErrorCode.missing, path: pathOf(path) },
        }
      const to = edit.key
      if (to === from) return { value: root, path: pathOf(path) }
      if (Object.hasOwn(parent, to)) return { error: { code: JsonEditErrorCode.duplicateKey, key: to } }
      const entries = Object.entries(parent).map(([name, item]): [string, unknown] => [name === from ? to : name, item])
      return {
        value: updateIn(root, parentOf(path), () => Object.fromEntries(entries)),
        path: pathOf([...parentOf(path), to]),
      }
    }
    case JsonOperation.move: {
      const list = getIn(root, parentOf(path))
      const from = path.at(-1)
      if (!Array.isArray(list) || typeof from !== "number" || from >= list.length)
        return {
          error:
            list === missing || !Array.isArray(list)
              ? { code: JsonEditErrorCode.notArray, path: pathOf(path) }
              : { code: JsonEditErrorCode.missing, path: pathOf(path) },
        }
      const to = edit.index
      if (!Number.isInteger(to) || to < 0 || to >= list.length)
        return {
          error: { code: JsonEditErrorCode.outOfRange, index: to, size: list.length },
        }
      const items: readonly unknown[] = list
      const copy = [...items]
      const [item] = copy.splice(from, 1)
      copy.splice(to, 0, item)
      return {
        value: updateIn(root, parentOf(path), () => copy),
        path: pathOf([...parentOf(path), to]),
      }
    }
  }
}

const startsWith = (keys: readonly JsonKey[], prefix: readonly JsonKey[]) =>
  prefix.length <= keys.length && prefix.every((key, at) => keys[at] === key)

/** Where a path the tree had open or selected went after an edit, or `null` when its entry went with it. */
function remapPath(path: string, edit: JsonEdit): string | null {
  const keys = parsePath(path)
  if (!keys) return null
  const parent = edit.operation === JsonOperation.insert ? edit.path : parentOf(edit.path)
  const depth = parent.length
  if (!startsWith(keys, parent) || keys.length === depth) return path
  const key = keys[depth]
  const next = [...keys]
  const target = edit.path.at(-1)
  switch (edit.operation) {
    case JsonOperation.insert:
      if (typeof key === "number" && typeof edit.key === "number" && key >= edit.key) next[depth] = key + 1
      break
    case JsonOperation.remove:
      if (key === target) return null
      if (typeof key === "number" && typeof target === "number" && key > target) next[depth] = key - 1
      break
    case JsonOperation.rename:
      if (key === target) next[depth] = edit.key
      break
    case JsonOperation.move:
      if (typeof key !== "number" || typeof target !== "number") break
      if (key === target) next[depth] = edit.index
      else if (target < key && key <= edit.index) next[depth] = key - 1
      else if (edit.index <= key && key < target) next[depth] = key + 1
      break
    default:
      return path
  }
  return pathOf(next)
}

/** Where JSON text stops being JSON, from 1: its line and column. */
type JsonSyntaxError = { line: number; column: number; offset: number }

const whitespace = new Set([" ", "\t", "\n", "\r"])
const Punctuation = {
  openObject: "{",
  closeObject: "}",
  openArray: "[",
  closeArray: "]",
  colon: ":",
  comma: ",",
} as const
const literal = /(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/y
const stringAt = /"(?:[^"\\]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"/y

const hasControl = (token: string) => [...token].some((char) => char.charCodeAt(0) < 0x20)

function syntaxErrorOffset(text: string): number {
  let at = 0
  const skip = () => {
    while (at < text.length && whitespace.has(text.charAt(at))) at++
  }
  const value = (): boolean => {
    skip()
    const char = text.charAt(at)
    if (char === Punctuation.openObject || char === Punctuation.openArray) {
      const close = char === Punctuation.openObject ? Punctuation.closeObject : Punctuation.closeArray
      at++
      skip()
      if (text.charAt(at) === close) {
        at++
        return true
      }
      for (;;) {
        if (char === Punctuation.openObject) {
          skip()
          stringAt.lastIndex = at
          const key = stringAt.exec(text)
          if (!key || hasControl(key[0])) return false
          at += key[0].length
          skip()
          if (text.charAt(at) !== Punctuation.colon) return false
          at++
        }
        if (!value()) return false
        skip()
        if (text.charAt(at) === close) {
          at++
          return true
        }
        if (text.charAt(at) !== Punctuation.comma) return false
        at++
      }
    }
    const pattern = char === '"' ? stringAt : literal
    pattern.lastIndex = at
    const token = pattern.exec(text)
    if (!token || (pattern === stringAt && hasControl(token[0]))) return false
    at += token[0].length
    return true
  }
  if (value()) {
    skip()
    if (at === text.length) return -1
  }
  return at
}

/** The value of JSON text, or where it breaks. */
function parseJsonText(text: string): { value: unknown } | { error: JsonSyntaxError } {
  try {
    const value: unknown = JSON.parse(text)
    return { value }
  } catch {
    const offset = Math.max(0, syntaxErrorOffset(text))
    const before = text.slice(0, offset).split("\n")
    return {
      error: {
        line: before.length,
        column: (before.at(-1)?.length ?? 0) + 1,
        offset,
      },
    }
  }
}

export {
  JsonEditErrorCode,
  JsonOperation,
  applyEdit,
  convertValue,
  emptyLike,
  freeKey,
  getIn,
  isJson,
  missing,
  parseJsonText,
  remapPath,
}
export type { JsonEdit, JsonEditError, JsonEditResult, JsonSyntaxError }
