"use client"

import { exportCsv, sessionHolds } from "@eskais/app-sdk"
import { useDataLayer, useFormat, useResourceList, useSettings, useUrlState, useView } from "@eskais/app-sdk/react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/select"
import { toast } from "@/components/ui/toast"

import { dashboardFilter, DashboardStatus } from "./dashboard-filter"
import { preferences } from "./preferences"
import { orders } from "./resources"
import { OrderStatus } from "./schemas"

const statuses = Object.values(DashboardStatus)

function download(name: string, text: string) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }))
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}

function ExportOrders({ status }: { status: string }) {
  const t = useTranslations("app.dashboard")
  const { labels, session } = useDataLayer()
  const [exporting, setExporting] = useState(false)
  const run = async () => {
    setExporting(true)
    // Spec: the idle timeout mustn't sign the person out while the export reads its pages.
    const release = sessionHolds.hold("export")
    try {
      const csv = await exportCsv(
        orders,
        { filter: status === DashboardStatus.all ? {} : { status: [status] }, sort: orders.defaultSort },
        {
          columns: [
            { key: "number", label: t("number") },
            { key: "total", label: t("total") },
            { key: "status", label: t("status") },
            { key: "placedAt", label: t("placedAt") },
          ],
          context: { signal: new AbortController().signal, session },
        },
        labels.exportTooLarge,
      )
      if (typeof csv === "string") download("orders.csv", csv)
      else toast.error(csv.reason)
    } finally {
      release()
      setExporting(false)
    }
  }
  return (
    <Button variant="outline" disabled={exporting} onClick={() => void run()}>
      {exporting ? t("exporting") : t("export")}
    </Button>
  )
}

/**
 * The latest orders, filtered by a status kept in the URL, as many as the person's page size, with totals in euros
 * and placing times relative to now.
 */
export function Dashboard() {
  const t = useTranslations("app.dashboard")
  const value = useTranslations("eskais.resources.orders.values.status")
  const fmt = useFormat({ currency: "EUR" })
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
            label: status === DashboardStatus.all ? t("all") : value(status),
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
              {row.status === OrderStatus.pending ? value(row.status) : null} {fmt.relative(row.placedAt)}
            </span>
            <span className="text-body tabular-nums">{fmt.currency(row.total)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
