import { defineLocale } from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json"

import appEn from "./messages/en.json"
import appEs from "./messages/es.json"

export const Language = { en: "en", es: "es" } as const
export type Language = (typeof Language)[keyof typeof Language]

const timeZone = "Europe/Madrid"

const spanish = () => import("./es")

/**
 * The shop's languages. Its definitions are worded in English where they're declared; their Spanish loads with the first
 * screen that shows one. The catalogs hold the sentences of the shop's own screens.
 */
export const locales = {
  [Language.en]: defineLocale(Language.en, { messages: appEn, timeZone }),
  [Language.es]: defineLocale(Language.es, {
    base: es,
    messages: appEs,
    timeZone,
    words: {
      countries: spanish,
      customers: spanish,
      orders: spanish,
      products: spanish,
      "settings.preferences": spanish,
    },
  }),
}
