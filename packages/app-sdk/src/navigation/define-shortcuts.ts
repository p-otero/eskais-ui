import { ValueType } from "../core/constants.ts"
import { isRecord } from "../core/guards.ts"
import { refuse, type Allowed, type Refusal } from "../core/refusal.ts"
import type { Text } from "../i18n/locale.ts"
import { keyHandler } from "./key-match.ts"
import type { RouterAdapter } from "./router.ts"
import { shortcutConflicts, warnShortcutConflict, type ShortcutConflict } from "./shortcuts.ts"

/** What a shortcut's `run` gets: the router it runs under, and the key press (none from the palette or an agent). */
export type ShortcutContext = {
  readonly router: RouterAdapter | undefined
  readonly event: KeyboardEvent | undefined
}

export type ShortcutDef = {
  /** Stable, for conflicts and for running it by id: `orders.new`. */
  id: string
  /** `"n"`, `"mod+k"`, `"shift+?"` or a sequence `"g o"`; `mod` is ⌘ on Apple's platforms, Ctrl elsewhere. */
  keys: string
  run: (context: ShortcutContext) => void
  /** Whether it may run now; a refusal's reason says why to an agent. Checked on each press. */
  when?: () => boolean | Refusal
  /** What `ShortcutsDialog` and the palette call it. */
  label: Text
  /** The heading it's listed under in `ShortcutsDialog` and the palette. */
  group?: Text
  /** Whether the palette lists it as a command. Default true. */
  palette?: boolean
}

/**
 * The app's keyboard shortcuts in one manifest, which drives the keys, `ShortcutsDialog` and the command palette.
 * `defineNav({ shortcuts })` adds the pages' own (`navItem(orders, { shortcut: "g o" })`) to it.
 */
export type Shortcuts = {
  readonly entries: readonly ShortcutDef[]
  find(id: string): ShortcutDef | undefined
  /** Whether `id` may run now. */
  check(id: string): Allowed
  /** Runs `id` when it may, as the palette and agents do. */
  run(id: string, context?: Partial<ShortcutContext>): Allowed
  /** Entries whose keys collide (`g` against `g o`, or the same keys twice). */
  conflicts(): ShortcutConflict[]
  /** This manifest followed by `more`. */
  with(more: Shortcuts | readonly ShortcutDef[]): Shortcuts
  /**
   * Handles the keys without a UI: listens on `target` (the document by default). Use it in an app without
   * `NavShell` or `NavCommand`, which register the manifest themselves. Returns the cleanup.
   */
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

/** The entries of a manifest, or the list itself. */
export function entriesOf(shortcuts: Shortcuts | readonly ShortcutDef[]): readonly ShortcutDef[] {
  return isShortcuts(shortcuts) ? shortcuts.entries : shortcuts
}

/** A manifest of `entries` as they are: no check for repeated ids, no warning for collisions. */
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

/**
 * The app's shortcuts: `defineShortcuts([{ id: "orders.new", keys: "n", label: msg("orders.new"), run: ({ router })
 * => router?.navigate("/orders/new") }])`. Two entries with one id throw; keys that collide are reported in the
 * console in development.
 */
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
