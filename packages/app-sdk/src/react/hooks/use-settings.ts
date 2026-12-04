"use client"

import { createContext, use, useEffect, useMemo, useSyncExternalStore } from "react"

import type { Allowed } from "../../core/refusal.ts"
import type { Settings, SettingsSnapshot } from "../../settings/settings.ts"
import { useDataLayer } from "../data-layer.tsx"

/** The values a server read (`settings.fromCookies(await cookies())`), by settings key, for the first render. */
export const SettingsValuesContext = createContext<Readonly<Record<string, unknown>>>({})

export type SettingsState<Values> = SettingsSnapshot<Values> & {
  /** Whether the session may change them; refused with the catalog's `notAllowed` otherwise. */
  allowed: Allowed
  set(patch: Partial<Values>): Promise<Allowed>
  reset(): Promise<Allowed>
}

/**
 * Reads and writes `defineSettings` values: `const { values, set } = useSettings(appearance)`. Writes show at once and
 * roll back if the store fails. Changes in other tabs show here too. Under `SettingsHydration`, the server's values
 * render first, so a cookie-stored setting never flashes its default.
 */
export function useSettings<Values>(settings: Settings<Values>): SettingsState<Values> {
  const { session, labels } = useDataLayer()
  const hydrated = use(SettingsValuesContext)[settings.key]
  const server = useMemo<SettingsSnapshot<Values>>(
    () => ({
      values: hydrated === undefined ? settings.options.defaults : settings.read(hydrated),
      loaded: hydrated !== undefined,
      saving: false,
      error: undefined,
    }),
    [settings, hydrated],
  )
  const snapshot = useSyncExternalStore(settings.subscribe, settings.getSnapshot, () => server)
  useEffect(() => settings.attach(), [settings])
  const asking = { session, notAllowed: labels.notAllowed }
  return {
    ...snapshot,
    allowed: settings.check(asking),
    set: (patch) => settings.set(patch, asking),
    reset: () => settings.reset(asking),
  }
}
