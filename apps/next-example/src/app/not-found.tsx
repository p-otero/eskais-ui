import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"

export default async function NotFound() {
  const t = await getTranslations("app.notFound")
  return <PageLayout header={<PageHeader title={t("title")} description={t("description")} />} />
}
