"use client"

import { fromNextIntl } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useLocale, useTimeZone, useTranslations } from "next-intl"
import { useMemo } from "react"

import { NavSignIn } from "@/components/ui/nav-sign-in"

import { account } from "./account"
import { errors } from "./errors"
import { LanguageSwitch } from "./language-switch"

export function SignInScreen({ next }: { next: string }) {
  const code = useLocale()
  const timeZone = useTimeZone()
  const t = useTranslations("eskais")
  const app = useTranslations("app.signIn")
  const locale = useMemo(
    () => fromNextIntl(t, { locale: code, ...(timeZone === undefined ? {} : { timeZone }) }),
    [t, code, timeZone],
  )
  return (
    <DataLayer locale={locale} errors={errors}>
      <NavSignIn
        session={account}
        next={next}
        logo={<span className="text-title-sm">Backoffice</span>}
        description={app("description")}
        footer={<LanguageSwitch />}
      />
    </DataLayer>
  )
}
