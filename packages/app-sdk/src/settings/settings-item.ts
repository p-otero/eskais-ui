import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { NavItem } from "../navigation/nav.ts"

export type SettingsTitled = ({ readonly id: string } | { /** @deprecated Use `id`. */ readonly key: string }) & {
  readonly options: { readonly label?: Text | undefined }
}

const idOf = (settings: SettingsTitled) => ("id" in settings ? settings.id : settings.key)

/** The settings' `label`, else the catalog's `settings.<id>.title`, else `settingsScreen.title`. */
export function settingsTitle(settings: SettingsTitled, locale: Locale | undefined): string {
  const own = settings.options.label
  if (own !== undefined) return resolveText(own, locale)
  const id = idOf(settings)
  return lookup(locale, `settings.${id}.title`) ?? lookup(locale, "settingsScreen.title") ?? id
}

/** Its label is `settingsTitle` in the `DataLayer`'s language. */
export function settingsItem(settings: SettingsTitled, item: Partial<NavItem> & { to: string }): NavItem {
  return {
    id: `settings.${idOf(settings)}`,
    label: (_t, locale) => settingsTitle(settings, locale),
    ...item,
  }
}
