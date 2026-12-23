"use client"

import { createContext, use, useEffect, useMemo, useSyncExternalStore } from "react"

import type { Decision } from "../../core/decision.ts"
import type { Settings, SettingsSnapshot } from "../../settings/settings.ts"
import { useDataLayer } from "../data-layer.tsx"
import { actionLabelsOf } from "../../i18n/labels.ts"

/** The values a server read (`settings.fromCookies(await cookies())`), by settings key, for the first render. */
export const SettingsValuesContext = createContext<Readonly<Record<string, unknown>>>({})

export type SettingsState<Values> = SettingsSnapshot<Values> & {
  /** Whether the session may change them; refused with the catalog's `notAllowed` otherwise. */
  decision: Decision
  set(patch: Partial<Values>): Promise<Decision>
  reset(): Promise<Decision>
  /** With `version`: reads the server's settings again and drops the conflict. */
  reload(): Promise<Values>
  /** With `version`: sends the conflict's values again over the newer version. */
  saveAnyway(): Promise<Decision>
}

/**
 * Writes show at once and roll back if the store fails; changes in other tabs show too. Under `SettingsHydration` the
 * server's values render first.
 */
export function useSettings<Values>(settings: Settings<Values>): SettingsState<Values> {
  const { session, locale } = useDataLayer()
  const labels = actionLabelsOf(locale)
  const hydrated = use(SettingsValuesContext)[settings.id]
  const server = useMemo<SettingsSnapshot<Values>>(
    () => ({
      values: hydrated === undefined ? settings.options.defaults : settings.read(hydrated),
      loaded: hydrated !== undefined,
      isPending: false,
      error: undefined,
      version: undefined,
      conflict: undefined,
    }),
    [settings, hydrated],
  )
  const snapshot = useSyncExternalStore(settings.subscribe, settings.getSnapshot, () => server)
  useEffect(() => settings.attach(), [settings])
  const asking = { session, notAllowed: labels.notAllowed }
  return {
    ...snapshot,
    decision: settings.check(asking),
    set: (patch) => settings.set(patch, asking),
    reset: () => settings.reset(asking),
    reload: () => settings.reload(),
    saveAnyway: () => settings.saveAnyway(asking),
  }
}
