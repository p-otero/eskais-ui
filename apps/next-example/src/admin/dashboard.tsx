"use client"

import { ExportOutcomeKind, saveFile } from "@eskais/app-sdk/files"
import { useAction, useFormat, useLocalized, useResourceList, useUrlState, useView } from "@eskais/app-sdk/react"
import { useIdleHold } from "@eskais/app-sdk/auth/react"
import { useSettings } from "@eskais/app-sdk/settings/react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/select"

import { exportDashboard } from "./dashboard-export"
import { dashboardFilter, DashboardStatus } from "./dashboard-filter"
import { preferences } from "./preferences"
import { orders } from "./resources"
import { orderStatus } from "./schemas"

const statuses = Object.values(DashboardStatus)

function ExportOrders({ status }: { status: DashboardStatus }) {
  const t = useTranslations("app.dashboard")
  const exporting = useAction(exportDashboard, {
    input: { status },
    onSuccess: ({ result: outcome }) => {
      if (outcome.kind === ExportOutcomeKind.file) saveFile(outcome.file, outcome.filename)
    },
  })
  useIdleHold("export", { enabled: exporting.isPending })
  return (
    <Button variant="outline" {...exporting.props}>
      {exporting.isPending ? t("exporting") : t("export")}
    </Button>
  )
}

export function Dashboard() {
  const t = useTranslations("app.dashboard")
  const statusWords = useLocalized(orderStatus)
  const fmt = useFormat()
  const [filter, setFilter] = useUrlState(dashboardFilter)
  const { values } = useSettings(preferences)
  const { view } = useView(orders, undefined, { size: values.pageSize, url: false })
  const list = useResourceList(orders, {
    view,
    filter: filter.status === DashboardStatus.all ? {} : { status: [filter.status] },
  })
  const sum = list.rows.reduce((total, row) => total + row.total, 0)
  return (
    <section aria-label={t("latest")} className="flex flex-col gap-group">
      <div className="flex flex-wrap items-center gap-items">
        <Select
          aria-label={t("status")}
          size="sm"
          value={filter.status}
          options={statuses.map((status) => ({
            value: status,
            label: status === DashboardStatus.all ? t("all") : statusWords.label(status),
          }))}
          onValueChange={(next) => {
            if (next !== null) setFilter({ status: next })
          }}
        />
        <ExportOrders status={filter.status} />
      </div>
      <p className="text-body-sm text-muted-foreground">
        {t("summary", { count: list.rows.length, total: fmt.currency(sum) })}
      </p>
      <ul className="flex flex-col gap-items">
        {list.rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-inline">
            <span className="font-mono text-body">{row.number}</span>
            <span className="text-body-sm text-muted-foreground">
              {row.status === orderStatus.values.pending ? statusWords.label(row.status) : null}{" "}
              {fmt.relative(row.placedAt)}
            </span>
            <span className="text-body tabular-nums">{fmt.currency(row.total)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
