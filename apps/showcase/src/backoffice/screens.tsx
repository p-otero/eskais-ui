import { FileFormat } from "@eskais/app-sdk/files"
import { ResourceFormMode } from "@eskais/app-sdk"

import { NarrowLayout, ResourcePage } from "@/components/ui/resource-page"

import { cancelOrder, customers, orders } from "./resources"

const exporter = { formats: [FileFormat.csv] }

const orderPage = {
  resource: orders,
  form: ResourceFormMode.page,
  rowActions: [cancelOrder],
  bulkActions: [cancelOrder],
  exporter,
  columnMenu: true,
  savedViews: true,
}

export function OrdersList() {
  return <ResourcePage {...orderPage} />
}

export function OrdersTable() {
  return <ResourcePage {...orderPage} narrow={NarrowLayout.table} />
}

export function CustomersList() {
  return <ResourcePage resource={customers} form={ResourceFormMode.page} exporter={exporter} columnMenu savedViews />
}
