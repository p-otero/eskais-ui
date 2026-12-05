import type { AppLocale } from "../i18n/config"

declare global {
  var profileLocales: Map<string, AppLocale> | undefined
}

export const demoUser = "ana.ruiz"

// Spec: the signed-in person's saved language, as a real app keeps it on the user's profile; in memory on
// `globalThis` so the route handlers' and pages' bundles share it.
const profiles = (globalThis.profileLocales ??= new Map<string, AppLocale>())

export function savedLocale(user: string): AppLocale | undefined {
  return profiles.get(user)
}

export function saveLocale(user: string, locale: AppLocale) {
  profiles.set(user, locale)
}
