"use client"

import { LocaleProvider } from "@eskais/app-sdk/react"
import { useRouter } from "next/navigation"
import type { ReactNode } from "react"

import { saveLocale } from "./actions"
import { appLocales } from "./locales"

// Spec: the app's languages for every page, signed in or not, starting in the one the server resolved for the
// request. A switch is instant for App SDK's words and keeps the choice in the locales' cookie; then the profile
// keeps it too and the server components (next-intl's words, the page title) render again in it.
export function AppLocaleProvider({ locale, children }: { locale: string; children: ReactNode }) {
  const router = useRouter()
  return (
    <LocaleProvider
      locale={locale}
      locales={appLocales}
      onLocaleChange={(code) => void saveLocale(code).then(() => router.refresh())}
    >
      {children}
    </LocaleProvider>
  )
}
