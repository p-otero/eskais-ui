"use client"

import { use, useEffect, useMemo, useSyncExternalStore } from "react"

import type { AppearanceSettings, AppearanceValues } from "../../appearance/appearance.ts"
import { SettingsValuesContext } from "./use-settings.ts"

/**
 * The look in effect, previews included, without a `DataLayer`. Under `SettingsHydration` the server's values render
 * first, so the first render in the browser matches the server's `<html>`.
 */
export function useAppearance<Theme extends string, Palette extends string>(
  appearance: AppearanceSettings<Theme, Palette>,
): AppearanceValues<Theme, Palette> {
  const hydrated = use(SettingsValuesContext)
  const mine = appearance.user ? hydrated[appearance.user.id] : undefined
  const theirs = appearance.organization ? hydrated[appearance.organization.id] : undefined
  const server = useMemo(() => appearance.resolve({ user: mine, organization: theirs }), [appearance, mine, theirs])
  useEffect(() => appearance.attach(), [appearance])
  return useSyncExternalStore(appearance.subscribe, appearance.getSnapshot, () => server)
}
