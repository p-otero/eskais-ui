import { defineApp, defineLocale } from "@eskais/app-sdk"

import { AppLocale, localeCookie, timeZone } from "./config"
import { messagesOf } from "./messages"

const spanish = () => import("../admin/es")

// Spec: the definitions say their words in English. The server loads their Spanish before it renders, the browser with
// the first screen that shows them.
const spanishWords = {
  countries: spanish,
  customers: spanish,
  "order-lines": spanish,
  orders: spanish,
  products: spanish,
  "purchase-orders": spanish,
  "settings.preferences": spanish,
  "settings.store": spanish,
  team: spanish,
}

const localeOf = (code: AppLocale) =>
  defineLocale(code, {
    base: messagesOf[code].eskais,
    messages: { signedOut: messagesOf[code].app.signedOut },
    timeZone,
    ...(code === AppLocale.es ? { words: spanishWords } : {}),
  })

// Spec: the app's languages, defined once: the server reads the request with them (`nextLocale`), the layout's
// `AppLocaleProvider` and `NavLocale` switch with them, and every App SDK text without a locale speaks the current one.
// `set` keeps the choice in the cookie, so a choice made before sign-in survives it; next-intl reads the same language.
// The first is the default, `defaultLocale`.
export const appLocales = defineApp({
  locales: [localeOf(AppLocale.es), localeOf(AppLocale.en)],
  localeChoice: { persist: { cookie: localeCookie } },
}).locales
