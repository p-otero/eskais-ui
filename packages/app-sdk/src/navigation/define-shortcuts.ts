import { ValueType } from "../core/constants.ts"
import { isRecord } from "../core/guards.ts"
import { refuse, type Allowed, type Refusal } from "../core/refusal.ts"
import type { Text } from "../i18n/locale.ts"
import { keyHandler } from "./key-match.ts"
import type { RouterAdapter } from "./router.ts"
import { shortcutConflicts, warnShortcutConflict, type ShortcutConflict } from "./shortcuts.ts"

/** No key press from the palette or an agent. */
export type ShortcutContext = {
  readonly router: RouterAdapter | undefined
  readonly event: KeyboardEvent | undefined
}

export type ShortcutDef = {
  /** Stable: conflicts and runs by id use it. */
  id: string
  /** `"n"`, `"mod+k"`, `"shift+?"` or a sequence `"g o"`; `mod` is ⌘ on Apple's platforms, Ctrl elsewhere. */
  keys: string
  run: (context: ShortcutContext) => void
  /** Checked on each press. */
  when?: () => boolean | Refusal
  label: Text
  group?: Text
  /** Default true. */
  palette?: boolean
}

export type Shortcuts = {
  readonly entries: readonly ShortcutDef[]
  find(id: string): ShortcutDef | undefined
  check(id: string): Allowed
  run(id: string, context?: Partial<ShortcutContext>): Allowed
  conflicts(): ShortcutConflict[]
  /** `more` comes after this manifest's entries. */
  with(more: Shortcuts | readonly ShortcutDef[]): Shortcuts
  /** Listens on `target`, the document by default; `NavShell` and `NavCommand` already do. Returns the cleanup. */
  attach(options?: { target?: EventTarget; router?: RouterAdapter }): () => void
}

function allowedOf(def: ShortcutDef): Allowed {
  const answer = def.when?.() ?? true
  if (answer === true) return true
  return answer === false ? refuse(`the shortcut "${def.id}" isn't available here`) : answer
}

function isShortcuts(value: unknown): value is Shortcuts {
  return isRecord(value) && Array.isArray(value.entries)
}

export function entriesOf(shortcuts: Shortcuts | readonly ShortcutDef[]): readonly ShortcutDef[] {
  return isShortcuts(shortcuts) ? shortcuts.entries : shortcuts
}

export function shortcutsOf(entries: readonly ShortcutDef[]): Shortcuts {
  const find = (id: string) => entries.find((entry) => entry.id === id)
  const check = (id: string): Allowed => {
    const def = find(id)
    return def ? allowedOf(def) : refuse(`no shortcut named "${id}"`)
  }
  const conflicts = () => shortcutConflicts(entries.map((entry) => ({ keys: entry.keys, id: entry.id })))
  const shortcuts: Shortcuts = {
    entries,
    find,
    check,
    run(id, context = {}) {
      const allowed = check(id)
      if (allowed !== true) return allowed
      find(id)?.run({ router: context.router, event: context.event })
      return true
    },
    conflicts,
    with: (more) => shortcutsOf([...entries, ...entriesOf(more)]),
    attach(options = {}) {
      const target = options.target ?? (typeof document === ValueType.undefined ? undefined : document)
      if (!target) return () => undefined
      const handle = keyHandler(() =>
        entries
          .filter((entry) => allowedOf(entry) === true)
          .map((entry) => ({ keys: entry.keys, run: (event) => entry.run({ router: options.router, event }) })),
      )
      const onKey = (event: Event) => {
        if (event instanceof KeyboardEvent) handle(event)
      }
      target.addEventListener("keydown", onKey)
      return () => target.removeEventListener("keydown", onKey)
    },
  }
  return shortcuts
}

/** Throws on two entries with one id; keys that collide are reported in the console in development. */
export function defineShortcuts(entries: readonly ShortcutDef[]): Shortcuts {
  const ids = new Set<string>()
  for (const entry of entries) {
    if (ids.has(entry.id)) throw new Error(`defineShortcuts: two shortcuts are named "${entry.id}".`)
    ids.add(entry.id)
  }
  const shortcuts = shortcutsOf(entries)
  for (const conflict of shortcuts.conflicts()) warnShortcutConflict(conflict)
  return shortcuts
}
