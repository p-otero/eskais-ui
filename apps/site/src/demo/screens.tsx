import { FileFormat } from "@eskais/app-sdk/files"
import { msg, ResourceFormMode, SortDirection } from "@eskais/app-sdk"

import { NavSettings } from "@/components/ui/nav-settings"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourcePage } from "@/components/ui/resource-page"

import { blockCustomer, customers } from "./customers"
import { approveOrder, cancelOrder, exportSelectedOrders, markOrderPaid, orders } from "./orders"
import { productImport, products } from "./products"
import { customerStatus, orderStatus } from "./schemas"
import { preferences } from "./settings"

const spreadsheets = { formats: [FileFormat.csv, FileFormat.xlsx] }

const orderScopes = [
  { id: "all", label: msg("demo.scopes.all"), filter: {} },
  {
    id: "pending",
    label: msg("demo.scopes.pending"),
    filter: { status: [orderStatus.values.pending] },
    count: true,
  },
  {
    id: "paid",
    label: msg("demo.scopes.paid"),
    filter: { status: [orderStatus.values.paid] },
  },
]

const orderPresets = [
  {
    id: "big",
    label: msg("demo.presets.bigOrders"),
    state: { sort: [{ field: "total", direction: SortDirection.desc }] },
  },
]

export function OrdersList() {
  return (
    <ResourcePage
      resource={orders}
      form={ResourceFormMode.page}
      view={{ scopes: orderScopes, presets: orderPresets }}
      rowActions={[markOrderPaid, approveOrder, cancelOrder]}
      bulkActions={[markOrderPaid, cancelOrder, exportSelectedOrders]}
      exporter={spreadsheets}
    />
  )
}

export function CustomersList() {
  return (
    <ResourcePage
      resource={customers}
      form={ResourceFormMode.page}
      scopes={[
        { id: "all", label: msg("demo.scopes.all"), filter: {} },
        {
          id: "blocked",
          label: msg("demo.scopes.blocked"),
          filter: { status: customerStatus.values.blocked },
          count: true,
        },
      ]}
      bulkActions={[blockCustomer]}
    />
  )
}

export function ProductsList() {
  return (
    <ResourcePage resource={products} form={ResourceFormMode.page} importer={productImport} exporter={spreadsheets} />
  )
}

export function SettingsScreen() {
  return (
    <PageLayout>
      <NavSettings settings={preferences} className="max-w-xl" />
    </PageLayout>
  )
}
