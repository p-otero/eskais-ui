import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"

export async function generateMetadata() {
  const t = await getTranslations("app.terms")
  return { title: t("title") }
}

/** The document the new-customer flow's consent links to, at the version it records. */
export default async function TermsPage() {
  const t = await getTranslations("app.terms")
  return (
    <PageLayout header={<PageHeader title={t("title")} description={t("version")} />}>
      <p className="text-body">{t("body")}</p>
    </PageLayout>
  )
}
