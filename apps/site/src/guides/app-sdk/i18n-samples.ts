export const appLocalesCode = `import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import { defineApp, defineLocale } from "@eskais/app-sdk"

// The app's languages, once, the default first: every definition, method and block speaks the current one.
export const app = defineApp({
  locales: [defineLocale("en", { base: en }), defineLocale("es", { base: es, words: spanishWords })],
  localeChoice: { persist: { cookie: "locale" } },
})
export const appLocales = app.locales

errors.text(error) // in the current language, on the server the request's
cancelOrder.in(english).label // an override for one call, never how the language arrives`

export const requestLocaleCode = `import { nextLocale } from "@eskais/app-sdk/next/server"

// After sign-in the profile's language; before, the locales' cookie, then Accept-Language.
export const requestLocale = nextLocale({
  locales: appLocales,
  profile: async () => (await getSession())?.user.locale,
})`

export const localeProviderCode = `"use client"

import { LocaleProvider, useFormat, useText } from "@eskais/app-sdk/react"
import { NavLocale } from "@/components/ui/nav-locale"

// Seeded with the code the server resolved; a DataLayer inside takes the same language.
export function SignedOut({ locale, at }: { locale: string; at: string }) {
  return (
    <LocaleProvider locale={locale} locales={appLocales} onLocaleChange={saveChoice}>
      <SignedOutAt at={at} />
      <NavLocale />
    </LocaleProvider>
  )
}

function SignedOutAt({ at }: { at: string }) {
  const t = useText()
  const fmt = useFormat()
  return <p>{t(words.signedOutAt({ when: fmt.dateTime(at) }))}</p>
}`

export const namesFromKeyCode = `export const orders = defineResource("purchase-orders", {
  service: restService("/api/purchase-orders"),
  title: (row) => row.number,
  fields: { id: number(), number: text({ label: "Number" }) },
}) // "Purchase orders", "New purchase order"`

export const namesWrittenCode = `export const orders = defineResource("purchase-orders", {
  one: "Pedido",
  other: "Pedidos",
  service: restService("/api/purchase-orders"),
  title: (row) => row.number,
  fields: { id: number(), number: text({ label: "Número" }) },
}) // "Pedidos", "Nuevo pedido"`
