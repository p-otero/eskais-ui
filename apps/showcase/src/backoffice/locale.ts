import es from "@eskais/app-sdk/locales/es.json"
import { defineLocale } from "@eskais/app-sdk"

import messages from "./messages-es.json"

export const locale = defineLocale("es", { base: es, messages })
