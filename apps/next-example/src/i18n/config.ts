export const AppLocale = { en: "en", es: "es" } as const
export type AppLocale = (typeof AppLocale)[keyof typeof AppLocale]

export const localeCookie = "backoffice-locale"
export const defaultLocale: AppLocale = AppLocale.es

// Spec: one zone for the server and the browser, so dates and relative times render the same in both.
export const timeZone = "Europe/Madrid"

export function isAppLocale(value: unknown): value is AppLocale {
  return value === AppLocale.en || value === AppLocale.es
}
