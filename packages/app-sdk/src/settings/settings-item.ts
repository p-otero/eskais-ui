import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { NavItem } from "../navigation/nav.ts"

/** What a settings screen is about: its key and, when given, its own title. */
export type SettingsTitled = { readonly key: string; readonly options: { readonly label?: Text | undefined } }

/** The screen's title: the settings' `label`, else the catalog's `settings.<key>.title`, else `settingsScreen.title`. */
export function settingsTitle(settings: SettingsTitled, locale: Locale | undefined): string {
  const own = settings.options.label
  if (own !== undefined) return resolveText(own, locale)
  return lookup(locale, `settings.${settings.key}.title`) ?? lookup(locale, "settingsScreen.title") ?? settings.key
}

/**
 * A nav entry for a settings screen, like `navItem` for a resource: `settingsItem(appearance, { to: "/settings" })`.
 * Its label is the settings' title in the `DataLayer`'s language.
 */
export function settingsItem(settings: SettingsTitled, item: Partial<NavItem> & { to: string }): NavItem {
  return {
    id: `settings.${settings.key}`,
    label: (_t, locale) => settingsTitle(settings, locale),
    ...item,
  }
}
