"use client"

import { defineLocale } from "@eskais/app-sdk"
import { LocaleProvider, useFormat, useLocale, useText } from "@eskais/app-sdk/react"
import { useRouter } from "next/navigation"

import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

import { chooseLocale } from "../../i18n/actions"
import { AppLocale, isAppLocale } from "../../i18n/config"
import appEn from "../../messages/en.json"
import appEs from "../../messages/es.json"

const timeZone = "Europe/Madrid"

const locales = {
  [AppLocale.en]: defineLocale(AppLocale.en, { messages: { signedOut: appEn.app.signedOut }, timeZone }),
  [AppLocale.es]: defineLocale(AppLocale.es, { messages: { signedOut: appEs.app.signedOut }, timeZone }),
}

function SignedOutAt({ at }: { at: string }) {
  const t = useText()
  const fmt = useFormat()
  return <p className="text-body-sm text-muted-foreground">{t("signedOut.at", { when: fmt.dateTime(at) })}</p>
}

function SignedOutLanguage() {
  const { code, setLocale } = useLocale()
  const t = useText()
  return (
    <SegmentedControl<AppLocale>
      aria-label={t("signedOut.language")}
      value={isAppLocale(code) ? code : AppLocale.es}
      onValueChange={(next) => {
        if (next) setLocale(next)
      }}
    >
      <SegmentedControlIndicator />
      <SegmentedControlItem value={AppLocale.en} lang={AppLocale.en} aria-label="English">
        EN
      </SegmentedControlItem>
      <SegmentedControlItem value={AppLocale.es} lang={AppLocale.es} aria-label="Español">
        ES
      </SegmentedControlItem>
    </SegmentedControl>
  )
}

// Spec: this page has no session, so no `DataLayer`: `LocaleProvider` alone gives `useText` and `useFormat` the
// language `nextLocale` resolved for the request, and switching it keeps the choice in a cookie for the next sign-in.
export function SignedOutNotice({ locale, at }: { locale: AppLocale; at: string }) {
  const router = useRouter()
  return (
    <LocaleProvider
      locale={locale}
      locales={locales}
      onLocaleChange={(code) => void chooseLocale(code).then(() => router.refresh())}
    >
      <div className="flex flex-col items-start gap-items">
        <SignedOutAt at={at} />
        <SignedOutLanguage />
      </div>
    </LocaleProvider>
  )
}
