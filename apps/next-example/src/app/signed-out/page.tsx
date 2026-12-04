import { getTranslations } from "next-intl/server"

import { ButtonLink } from "@/components/ui/button-link"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"

export async function generateMetadata() {
  const t = await getTranslations("app.signedOut")
  return { title: t("title") }
}

export default async function SignedOutPage() {
  const t = await getTranslations("app.signedOut")
  return (
    <main className="p-inset-surface">
      <PageLayout header={<PageHeader title={t("title")} description={t("description")} />}>
        <ButtonLink href="/dashboard/" variant="outline" className="self-start">
          {t("signIn")}
        </ButtonLink>
      </PageLayout>
    </main>
  )
}
