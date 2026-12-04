import { cookies } from "next/headers"
import { getRequestConfig } from "next-intl/server"

import { defaultLocale, isAppLocale, localeCookie } from "./config"
import { messagesOf } from "./messages"

// Spec: the language is the reader's choice in a cookie, so every path stays the same in both languages.
export default getRequestConfig(async () => {
  const chosen = (await cookies()).get(localeCookie)?.value
  const locale = isAppLocale(chosen) ? chosen : defaultLocale
  // Spec: one zone for the server and the browser, so dates and relative times render the same in both.
  return { locale, timeZone: "Europe/Madrid", messages: messagesOf[locale] }
})
