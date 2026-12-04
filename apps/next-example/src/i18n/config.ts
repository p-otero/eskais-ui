export const AppLocale = { en: "en", es: "es" } as const
export type AppLocale = (typeof AppLocale)[keyof typeof AppLocale]

export const localeCookie = "backoffice-locale"
export const defaultLocale: AppLocale = AppLocale.es

export function isAppLocale(value: unknown): value is AppLocale {
  return value === AppLocale.en || value === AppLocale.es
}
