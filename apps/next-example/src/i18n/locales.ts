import { defineLocale, defineLocales } from "@eskais/app-sdk"

import { AppLocale, defaultLocale, localeCookie, timeZone } from "./config"
import { messagesOf } from "./messages"

const localeOf = (code: AppLocale) =>
  defineLocale(code, {
    base: messagesOf[code].eskais,
    messages: { signedOut: messagesOf[code].app.signedOut },
    timeZone,
  })

// Spec: the app's languages, defined once: the server reads the request with them (`nextLocale`), the layout's
// `AppLocaleProvider` and `NavLocale` switch with them, and every App SDK text without a locale speaks the current one.
// `set` keeps the choice in the cookie, so a choice made before sign-in survives it; next-intl reads the same language.
export const appLocales = defineLocales({
  locales: [localeOf(AppLocale.en), localeOf(AppLocale.es)],
  default: defaultLocale,
  persist: { cookie: localeCookie },
})
