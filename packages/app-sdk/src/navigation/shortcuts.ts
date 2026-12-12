import { isRecord, isString } from "../core/guards.ts"

export type ShortcutEntry = {
  keys: string
  id: string
  label?: string | undefined
  /** Without one it runs everywhere. */
  scope?: string | undefined
}

export type ShortcutConflict = {
  keys: string
  scope: string | undefined
  /** In registration order. */
  ids: readonly string[]
}

const modifierAliases: Readonly<Record<string, string>> = { cmd: "meta", command: "meta", control: "ctrl" }
const modifierOrder = ["mod", "ctrl", "meta", "alt", "shift"]

/** Lower case, modifiers in a fixed order, `cmd` as `meta`, steps one space apart. */
export function normalizeShortcut(keys: string): string {
  return keys
    .trim()
    .split(/\s+/u)
    .map((step) => {
      const parts = step
        .toLowerCase()
        .split("+")
        .filter((part) => part !== "")
        .map((part) => modifierAliases[part] ?? part)
      const key = parts.at(-1) ?? ""
      const modifiers = parts.slice(0, -1).toSorted((a, b) => modifierOrder.indexOf(a) - modifierOrder.indexOf(b))
      return [...modifiers, key].join("+")
    })
    .join(" ")
}

const overlaps = (a: string | undefined, b: string | undefined) => a === undefined || b === undefined || a === b

function collides(a: string, b: string) {
  if (a === b) return true
  const [first] = a.split(" ")
  const [other] = b.split(" ")
  return a.includes(" ") !== b.includes(" ") && (a === other || b === first)
}

/**
 * The same keys, or a key that starts another's sequence (`g` against `g c`), in the same scope or with one of them
 * global. One owner registering twice is no conflict.
 */
export function shortcutConflicts(entries: readonly ShortcutEntry[]): ShortcutConflict[] {
  const conflicts: ShortcutConflict[] = []
  const seen = new Set<string>()
  for (const [index, entry] of entries.entries()) {
    const keys = normalizeShortcut(entry.keys)
    const ids = [entry.id]
    for (const other of entries.slice(index + 1)) {
      if (other.id === entry.id || ids.includes(other.id)) continue
      if (overlaps(entry.scope, other.scope) && collides(keys, normalizeShortcut(other.keys))) ids.push(other.id)
    }
    const key = `${keys}|${entry.scope ?? ""}`
    if (ids.length > 1 && !seen.has(key)) {
      seen.add(key)
      conflicts.push({ keys, scope: entry.scope, ids })
    }
  }
  return conflicts
}

export type ShortcutRegistry = {
  add(entry: ShortcutEntry): () => void
  entries(): readonly ShortcutEntry[]
  conflicts(): ShortcutConflict[]
}

export function createShortcutRegistry(
  options: { onConflict?: (conflict: ShortcutConflict) => void } = {},
): ShortcutRegistry {
  const current = new Set<ShortcutEntry>()
  return {
    add(entry) {
      const own = { ...entry }
      const before = shortcutConflicts([...current]).length
      current.add(own)
      const found = shortcutConflicts([...current])
      if (found.length > before) {
        for (const conflict of found) if (conflict.ids.includes(own.id)) options.onConflict?.(conflict)
      }
      return () => {
        current.delete(own)
      }
    },
    entries: () => [...current],
    conflicts: () => shortcutConflicts([...current]),
  }
}

function inProduction() {
  const runtime: unknown = Reflect.get(globalThis, "process")
  return isRecord(runtime) && isRecord(runtime.env) && isString(runtime.env.NODE_ENV)
    ? runtime.env.NODE_ENV === "production"
    : false
}

/** Silent in production builds. */
export function warnInDevelopment(message: string) {
  if (inProduction()) return
  // oxlint-disable-next-line no-console -- Spec: conflicts and slow reads are reported to the developer in the console
  console.warn(message)
}

/** Silent in production builds. */
export function warnShortcutConflict(conflict: ShortcutConflict) {
  const where = conflict.scope === undefined ? "" : ` in ${conflict.scope}`
  warnInDevelopment(
    `Shortcut "${conflict.keys}"${where} is taken by ${conflict.ids.map((id) => `"${id}"`).join(" and ")}.`,
  )
}

/** `NavShell`, `NavCommand` and the resource blocks register here. */
export const appShortcuts: ShortcutRegistry = createShortcutRegistry({ onConflict: warnShortcutConflict })
