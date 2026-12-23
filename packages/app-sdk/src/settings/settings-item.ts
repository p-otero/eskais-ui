import { wordIn, type Locale, type Text } from "../i18n/locale.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import type { NavItem } from "../navigation/nav.ts"
import { settingsScreenEn } from "../i18n/catalog-en-parts.ts"
import { ownLookup } from "../i18n/current-locale.ts"

const english = { settingsScreen: settingsScreenEn }

export type SettingsTitled = {
  readonly id: string
  readonly options: { readonly label?: Text | undefined }
}

/** Where the words of settings go in a catalog: `settings.<id>.title`, `settings.<id>.fields.<field>`. */
export const settingsPlace = (id: string): CatalogPlace => ({
  scope: `settings.${id}`,
  key: (path) => `settings.${id}.${path}`,
})

/** Its `label`, or the catalog's `settings.<id>.title`, as `wordIn` says; else `settingsScreen.title`. */
export function settingsTitle(settings: SettingsTitled, locale: Locale | undefined): string {
  const { id, options } = settings
  return (
    wordIn(options.label, settingsPlace(id).key("title"), locale) ??
    ownLookup(english, locale, "settingsScreen.title") ??
    id
  )
}

/** Its label is `settingsTitle` in the `DataLayer`'s language. */
export function settingsItem(settings: SettingsTitled, item: Partial<NavItem> & { to: string }): NavItem {
  return {
    id: `settings.${settings.id}`,
    label: (_t, locale) => settingsTitle(settings, locale),
    ...item,
  }
}
