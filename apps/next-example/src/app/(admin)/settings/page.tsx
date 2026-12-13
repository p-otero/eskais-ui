import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"

import { requireSession } from "../../../admin/session"
import { SettingsPanel } from "../../../admin/settings-panel"

export async function generateMetadata() {
  const t = await getTranslations("app.settings")
  return { title: t("title") }
}

export default async function SettingsPage() {
  await requireSession("/settings")
  const t = await getTranslations("app.settings")
  return (
    <PageLayout header={<PageHeader title={t("title")} description={t("description")} />}>
      <SettingsPanel />
    </PageLayout>
  )
}
