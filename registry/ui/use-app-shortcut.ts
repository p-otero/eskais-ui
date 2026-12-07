"use client"

import { use, useEffect } from "react"

import { ScopeContext, useShortcut } from "@/components/ui/use-shortcut"

/** Where shortcuts are tracked for conflicts, like the App SDK's `appShortcuts`. */
type ShortcutTracker = {
  add(entry: { keys: string; id: string; label?: string | undefined; scope?: string | undefined }): () => void
}

type AppShortcutOptions = {
  /** Who owns it, for conflicts: a page's or an action's id. */
  id: string
  tracker: ShortcutTracker
  /** What `ShortcutsDialog` lists it as. */
  description?: string
  /** The heading `ShortcutsDialog` lists it under. */
  group?: string
  /** Checked on every key press: false lets the key through. */
  when?: () => boolean
  enabled?: boolean
}

/**
 * Tracks a shortcut another part registers (a `Button shortcut`) in `tracker`, with the `ShortcutScope` it's in,
 * so a second owner of the same keys where both run is reported.
 */
function useShortcutOwner(keys: string | undefined, { id, tracker, description, enabled = true }: AppShortcutOptions) {
  const scope = use(ScopeContext)?.scope
  useEffect(() => {
    if (keys === undefined || keys === "" || !enabled) return undefined
    return tracker.add({ keys, id, label: description, scope })
  }, [keys, id, tracker, description, scope, enabled])
}

/**
 * A tracked shortcut: runs `handler` while mounted (in its `ShortcutScope`, never while typing in a field), is
 * listed by `ShortcutsDialog`, and is added to `tracker`, which reports collisions.
 */
function useAppShortcut(keys: string | undefined, handler: () => void, options: AppShortcutOptions) {
  const enabled = options.enabled ?? true
  useShortcut(
    keys,
    () => {
      handler()
    },
    {
      description: options.description,
      group: options.group,
      when: options.when,
      enabled,
    },
  )
  useShortcutOwner(keys, options)
}

export { useAppShortcut, useShortcutOwner }
export type { AppShortcutOptions, ShortcutTracker }
