import { getTranslations } from "next-intl/server"

import { ButtonLink } from "@/components/ui/button-link"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"

import { defaultLocale, isAppLocale } from "../../i18n/config"
import { requestLocale } from "../../i18n/locale"
import { SignedOutNotice } from "./signed-out-notice"

export async function generateMetadata() {
  const t = await getTranslations("app.signedOut")
  return { title: t("title") }
}

export default async function SignedOutPage() {
  const t = await getTranslations("app.signedOut")
  const locale = await requestLocale()
  return (
    <main className="p-inset-surface">
      <PageLayout header={<PageHeader title={t("title")} description={t("description")} />}>
        <SignedOutNotice locale={isAppLocale(locale) ? locale : defaultLocale} at={new Date().toISOString()} />
        <ButtonLink href="/dashboard/" variant="outline" className="self-start">
          {t("signIn")}
        </ButtonLink>
      </PageLayout>
    </main>
  )
}
