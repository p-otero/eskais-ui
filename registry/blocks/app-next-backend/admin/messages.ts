import { defineLocale, defineLocales } from "@eskais/app-sdk"
import base from "@eskais/app-sdk/locales/en.json"

import en from "./messages/en.json"

export const appName = "App"

export const locale = defineLocale("en", { base, messages: en })

export const locales = defineLocales({ locales: [locale], default: locale.code })
