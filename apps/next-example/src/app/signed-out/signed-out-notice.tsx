"use client"

import { LocaleProvider, useFormat, useLocales, useText } from "@eskais/app-sdk/react"
import { useRouter } from "next/navigation"

import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

import { chooseLocale } from "../../i18n/actions"
import { AppLocale, isAppLocale } from "../../i18n/config"
import { appLocales } from "../../i18n/locales"

function SignedOutAt({ at }: { at: string }) {
  const t = useText()
  const fmt = useFormat()
  return <p className="text-body-sm text-muted-foreground">{t("signedOut.at", { when: fmt.dateTime(at) })}</p>
}

function SignedOutLanguage() {
  const { current, set } = useLocales()
  const t = useText()
  return (
    <SegmentedControl<AppLocale>
      aria-label={t("signedOut.language")}
      value={isAppLocale(current.code) ? current.code : AppLocale.es}
      onValueChange={(next) => {
        if (next) set(next)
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

// Spec: this page has no session, so no `DataLayer`: `LocaleProvider` with the app's locales gives `useText` and
// `useFormat` the language `nextLocale` resolved for the request; switching keeps the choice in the locales' cookie,
// and `chooseLocale` saves it to the profile too.
export function SignedOutNotice({ locale, at }: { locale: AppLocale; at: string }) {
  const router = useRouter()
  return (
    <LocaleProvider
      locale={locale}
      locales={appLocales}
      onLocaleChange={(code) => void chooseLocale(code).then(() => router.refresh())}
    >
      <div className="flex flex-col items-start gap-items">
        <SignedOutAt at={at} />
        <SignedOutLanguage />
      </div>
    </LocaleProvider>
  )
}
