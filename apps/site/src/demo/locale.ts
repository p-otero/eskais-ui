import { defineLocale } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"

import { countries } from "./countries"
import { customers } from "./customers"
import appEn from "./messages/en.json"
import appEs from "./messages/es.json"
import { orders } from "./orders"
import { products } from "./products"

export const Language = { en: "en", es: "es" } as const
export type Language = (typeof Language)[keyof typeof Language]

const resources = [countries, customers, orders, products] as const
const timeZone = "Europe/Madrid"

/**
 * The shipped catalogs with the shop's own words over them. `strict` makes a missing message a type error: every
 * generic one, and each resource's name, field and enum value.
 */
export const locales = {
  [Language.en]: defineLocale.strict(Language.en, {
    resources,
    messages: { ...en, ...appEn },
    timeZone,
  }),
  [Language.es]: defineLocale.strict(Language.es, {
    resources,
    messages: { ...es, ...appEs },
    timeZone,
  }),
}
