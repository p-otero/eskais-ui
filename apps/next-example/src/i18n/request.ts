import { getRequestConfig } from "next-intl/server"

import { defaultLocale, isAppLocale } from "./config"
import { requestLocale } from "./locale"
import { messagesOf } from "./messages"

export default getRequestConfig(async () => {
  const resolved = await requestLocale()
  const locale = isAppLocale(resolved) ? resolved : defaultLocale
  // Spec: one zone for the server and the browser, so dates and relative times render the same in both.
  return { locale, timeZone: "Europe/Madrid", messages: messagesOf[locale] }
})
