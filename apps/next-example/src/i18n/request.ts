import { getRequestConfig } from "next-intl/server"

import { defaultLocale, isAppLocale, timeZone } from "./config"
import { requestLocale } from "./locale"
import { messagesOf } from "./messages"

export default getRequestConfig(async () => {
  const resolved = await requestLocale()
  const locale = isAppLocale(resolved) ? resolved : defaultLocale
  return { locale, timeZone, messages: messagesOf[locale] }
})
