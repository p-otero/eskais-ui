"use client"

import { useFormat, useText } from "@eskais/app-sdk/react"

import { NavLocale } from "@/components/ui/nav-locale"

// Spec: this page has no session, so no `DataLayer`: the layout's `AppLocaleProvider` gives `useText` and
// `useFormat` the language `nextLocale` resolved for the request, and `NavLocale` switches it.
export function SignedOutNotice({ at }: { at: string }) {
  const t = useText()
  const fmt = useFormat()
  return (
    <div className="flex flex-col items-start gap-items">
      <p className="text-body-sm text-muted-foreground">{t("signedOut.at", { when: fmt.dateTime(at) })}</p>
      <NavLocale />
    </div>
  )
}
