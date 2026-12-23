import type { CatalogPlace } from "../i18n/translate.ts"

/** Where a language's catalog keeps the words of the resource `key`: `resources.customers.fields.name`. */
export const resourcePlace = (key: string): CatalogPlace => ({
  scope: key,
  key: (path) => `resources.${key}.${path}`,
})
