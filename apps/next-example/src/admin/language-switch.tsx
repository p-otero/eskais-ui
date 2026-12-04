"use client"

import { useLocale, useTranslations } from "next-intl"
import { useTransition } from "react"

import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

import { chooseLocale } from "../i18n/actions"
import { AppLocale, isAppLocale } from "../i18n/config"

/** English or Spanish, kept in a cookie: the same paths render on the server in the chosen language. */
export function LanguageSwitch() {
  const locale = useLocale()
  const t = useTranslations("app")
  const [, startTransition] = useTransition()
  return (
    <SegmentedControl<AppLocale>
      aria-label={t("language")}
      value={isAppLocale(locale) ? locale : AppLocale.es}
      onValueChange={(next) => {
        if (next) startTransition(() => chooseLocale(next))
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
