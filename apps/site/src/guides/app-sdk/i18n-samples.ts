export const requestLocaleCode = `import { nextLocale } from "@eskais/app-sdk/next/server"

// After sign-in the profile's language; before, the cookie a choice left, then Accept-Language.
export const requestLocale = nextLocale({
  supported: ["en", "es"],
  fallback: "en",
  cookie: "locale",
  profile: async () => (await getSession())?.user.locale,
})`

export const localeProviderCode = `"use client"

import { LocaleProvider, useFormat, useText } from "@eskais/app-sdk/react"

// No DataLayer, no data client: the words and formats alone, seeded with the code the server resolved.
export function SignedOut({ locale, at }: { locale: string; at: string }) {
  return (
    <LocaleProvider locale={locale} locales={{ en, es }} onLocaleChange={saveChoice}>
      <SignedOutAt at={at} />
    </LocaleProvider>
  )
}

function SignedOutAt({ at }: { at: string }) {
  const t = useText()
  const fmt = useFormat()
  return <p>{t("signedOut.at", { when: fmt.dateTime(at) })}</p>
}`
