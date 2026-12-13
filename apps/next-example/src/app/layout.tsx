import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { getTranslations } from "next-intl/server"
import type { ReactNode } from "react"

import { requestLocale } from "../i18n/locale"
import { AppLocaleProvider } from "../i18n/locale-provider"

import "./globals.css"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app")
  return { title: { template: "%s · Backoffice", default: "Backoffice" }, description: t("description") }
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await requestLocale()
  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider>
          <AppLocaleProvider locale={locale}>{children}</AppLocaleProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
