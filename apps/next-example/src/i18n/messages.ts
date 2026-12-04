import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"

import appEn from "../messages/en.json"
import appEs from "../messages/es.json"
import { AppLocale } from "./config"

// Spec: App SDK's catalog under the `eskais` namespace, with the app's own keys (its resources, actions, nav) over it.
export const messagesOf = {
  [AppLocale.en]: { ...appEn, eskais: { ...en, ...appEn.eskais } },
  [AppLocale.es]: { ...appEs, eskais: { ...es, ...appEs.eskais } },
}
