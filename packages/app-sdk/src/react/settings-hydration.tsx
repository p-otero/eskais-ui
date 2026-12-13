"use client"

import { use, type ReactNode } from "react"

import { SettingsValuesContext } from "./hooks/use-settings.ts"

export type SettingsHydrationProps = {
  /** The values a server component read, by settings key: `{ [appearance.key]: appearance.fromCookies(jar) }`. */
  values: Readonly<Record<string, unknown>>
  children: ReactNode
}

/** Hands the server's settings to `useSettings` below it, so the first render in the browser matches the server's. */
export function SettingsHydration({ values, children }: SettingsHydrationProps) {
  const outer = use(SettingsValuesContext)
  return <SettingsValuesContext value={{ ...outer, ...values }}>{children}</SettingsValuesContext>
}
