import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"

import appEn from "../messages/en.json"
import appEs from "../messages/es.json"
import { AppLocale } from "./config"

export const messagesOf = {
  [AppLocale.en]: { ...appEn, eskais: { ...en, ...appEn.eskais } },
  [AppLocale.es]: { ...appEs, eskais: { ...es, ...appEs.eskais } },
}
