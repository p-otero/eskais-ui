import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { NavItem } from "../navigation/nav.ts"

export type SettingsTitled = { readonly key: string; readonly options: { readonly label?: Text | undefined } }

/** The settings' `label`, else the catalog's `settings.<key>.title`, else `settingsScreen.title`. */
export function settingsTitle(settings: SettingsTitled, locale: Locale | undefined): string {
  const own = settings.options.label
  if (own !== undefined) return resolveText(own, locale)
  return lookup(locale, `settings.${settings.key}.title`) ?? lookup(locale, "settingsScreen.title") ?? settings.key
}

/** Its label is `settingsTitle` in the `DataLayer`'s language. */
export function settingsItem(settings: SettingsTitled, item: Partial<NavItem> & { to: string }): NavItem {
  return {
    id: `settings.${settings.key}`,
    label: (_t, locale) => settingsTitle(settings, locale),
    ...item,
  }
}
