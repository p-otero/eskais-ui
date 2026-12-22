import { useText } from "@eskais/app-sdk/react"

import { ResourceTable } from "@/components/ui/resource-table"

import { orders, orderWorkflow } from "./admin/resources"
import { orderStatus } from "./admin/schemas"

const awaiting = { status: orderStatus.values.submitted }

export function ApprovalsScreen() {
  const t = useText()
  return (
    <section className="flex flex-col gap-group" aria-label={t("nav.approvals")}>
      <h1 className="text-display-sm">{t("nav.approvals")}</h1>
      <ResourceTable
        resource={orders}
        filter={awaiting}
        rowActions={[orderWorkflow.actions.approve, orderWorkflow.actions.reject]}
        bulkActions={[orderWorkflow.actions.approve, orderWorkflow.actions.reject]}
      />
    </section>
  )
}
