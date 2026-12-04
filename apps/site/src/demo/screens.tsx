import { FileFormat, msg, ResourceFormMode, SortDirection } from "@eskais/app-sdk"

import { NavGuard, NavScreen } from "@/components/ui/nav-screen"
import { NavSettings } from "@/components/ui/nav-settings"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourcePage } from "@/components/ui/resource-page"

import { blockCustomer, customers } from "./customers"
import { Dashboard } from "./dashboard"
import { nav, router } from "./nav"
import { approveOrder, cancelOrder, exportSelectedOrders, markOrderPaid, orders } from "./orders"
import { productImport, products } from "./products"
import { CustomerStatus, OrderStatus } from "./schemas"
import { preferences } from "./settings"
import { useSyncExternalStore } from "react"

const spreadsheets = { formats: [FileFormat.csv, FileFormat.xlsx] }

const orderScopes = [
  { id: "all", label: msg("demo.scopes.all"), filter: {} },
  {
    id: "pending",
    label: msg("demo.scopes.pending"),
    filter: { status: [OrderStatus.pending] },
    count: true,
  },
  {
    id: "paid",
    label: msg("demo.scopes.paid"),
    filter: { status: [OrderStatus.paid] },
  },
]

const orderPresets = [
  {
    id: "big",
    label: msg("demo.presets.bigOrders"),
    state: { sort: [{ field: "total", direction: SortDirection.desc }] },
  },
]

function OrdersList() {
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

function CustomersList() {
  return (
    <ResourcePage
      resource={customers}
      form={ResourceFormMode.page}
      scopes={[
        { id: "all", label: msg("demo.scopes.all"), filter: {} },
        {
          id: "blocked",
          label: msg("demo.scopes.blocked"),
          filter: { status: CustomerStatus.blocked },
          count: true,
        },
      ]}
      bulkActions={[blockCustomer]}
    />
  )
}

function ProductsList() {
  return (
    <ResourcePage resource={products} form={ResourceFormMode.page} importer={productImport} exporter={spreadsheets} />
  )
}

function SettingsScreen() {
  return (
    <NavGuard nav={nav} headingLevel={2}>
      <PageLayout>
        <NavSettings settings={preferences} className="max-w-xl" />
      </PageLayout>
    </NavGuard>
  )
}

const lists = {
  orders: <OrdersList />,
  customers: <CustomersList />,
  products: <ProductsList />,
}

/** The screen of the current path: the dashboard and settings pages, or a resource's list, record or form. */
export function Screen() {
  const path = useSyncExternalStore(router.subscribe, () => router.location().pathname)
  if (path === "/dashboard" || path === "/") return <Dashboard />
  if (path === "/settings") return <SettingsScreen />
  return <NavScreen nav={nav} lists={lists} />
}
