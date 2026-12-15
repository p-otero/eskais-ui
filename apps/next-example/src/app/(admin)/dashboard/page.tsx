import { defineUrlState } from "@eskais/app-sdk"
import type { SearchParams } from "@eskais/app-sdk/next/server"
import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"

import { Dashboard } from "../../../admin/dashboard"
import { dashboardFilter, DashboardStatus } from "../../../admin/dashboard-filter"
import { MarginSimulator } from "../../../admin/margin-simulator"
import { requireSession } from "../../../admin/session"

const filterState = defineUrlState(dashboardFilter)

type Props = { searchParams: Promise<SearchParams> }

export async function generateMetadata({ searchParams }: Props) {
  const t = await getTranslations("app.dashboard")
  const status = await getTranslations("eskais.resources.orders.values.status")
  const { status: chosen } = filterState.parse(await searchParams)
  return { title: chosen === DashboardStatus.all ? t("title") : `${t("title")} · ${status(chosen)}` }
}

export default async function DashboardPage() {
  await requireSession("/dashboard")
  const t = await getTranslations("app.dashboard")
  return (
    <PageLayout header={<PageHeader title={t("title")} description={t("description")} />}>
      <div className="flex flex-col gap-section">
        <Dashboard />
        <MarginSimulator />
      </div>
    </PageLayout>
  )
}
