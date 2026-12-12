import {
  count,
  defineCommand,
  defineNav,
  defineSearch,
  localPreferences,
  msg,
  navItem,
  tanstackRouter,
  type Nav,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router"
import type { AnyRoute } from "@tanstack/react-router"
import { EraserIcon, RefreshCwIcon, ShieldIcon, SquareKanbanIcon } from "lucide-react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavShell } from "@/components/ui/nav-shell"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceBoard } from "@/components/ui/resource-board"
import { ResourceImport } from "@/components/ui/resource-import"
import { NarrowLayout, ResourcePage } from "@/components/ui/resource-page"
import { tanstackRoutes } from "@/components/ui/resource-routes"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { locale } from "./locale"
import { countries, customerImport, customers, orderBoard, orders, products, session, tags } from "./resources"
import { OrderStatus } from "./schemas"
import { shellLabels } from "./shell-labels"

const client = createDataClient()

const nav: Nav<AnyRoute> = defineNav({
  router: tanstackRouter(() => router),
  session,
  preferences: localPreferences("showcase-backoffice"),
  routes: tanstackRoutes({ parent: () => rootRoute, client }),
  items: [
    {
      group: "operations",
      label: msg("nav.operations"),
      items: [
        navItem(orders, { mobile: true, badge: count(orders, { status: [OrderStatus.pending] }) }),
        { id: "orders-board", label: msg("nav.board"), to: "/orders-board", icon: SquareKanbanIcon },
        navItem(customers, { mobile: true }),
      ],
    },
    { group: "catalog", label: msg("nav.catalog"), items: [navItem(products)] },
    {
      group: "reference",
      label: msg("nav.reference"),
      collapsible: true,
      items: [navItem(countries), navItem(tags)],
    },
  ],
})

const search = defineSearch({
  resources: [{ resource: customers, fields: ["name", "email"] }, { resource: orders, fields: ["number"] }, products],
})

const commands = [
  defineCommand({
    id: "data.refresh",
    label: msg("commands.refresh"),
    icon: RefreshCwIcon,
    shortcut: "mod+shift+r",
    run: () => client.invalidateQueries(),
  }),
  defineCommand({
    id: "preferences.clear",
    label: msg("commands.clear"),
    icon: EraserIcon,
    confirm: {
      title: msg("commands.clearTitle"),
      description: msg("commands.clearDescription"),
      tone: "destructive",
    },
    run: () => {
      localStorage.clear()
    },
  }),
  defineCommand({
    id: "permissions.review",
    label: msg("commands.permissions"),
    icon: ShieldIcon,
    can: () => ({ allowed: false, reason: msg("app.adminOnly") }),
    run: () => undefined,
  }),
]

function Root() {
  return (
    <DataLayer client={client} session={session} router={nav.router} locale={locale}>
      <NavShell
        nav={nav}
        commands={commands}
        search={search}
        brand={<span className="text-title-sm">Backoffice</span>}
        labels={shellLabels}
      >
        <div className="flex flex-col gap-group p-inset-surface">
          <NavBreadcrumb nav={nav} />
          <Outlet />
        </div>
      </NavShell>
      <ToastStack labels={{ close: locale.t("app.close") }} />
    </DataLayer>
  )
}

function Home() {
  return (
    <PageLayout header={<PageHeader title="Backoffice" description={locale.t("app.home")} />}>
      <ResourceImport importer={customerImport} />
    </PageLayout>
  )
}

function OrdersBoard() {
  return (
    <PageLayout header={<PageHeader title={locale.t("nav.board")} />}>
      <ResourceBoard board={orderBoard} />
    </PageLayout>
  )
}

function OrdersTable() {
  return <ResourcePage resource={orders} narrow={NarrowLayout.table} />
}

const rootRoute = createRootRoute({ component: Root })
const home = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home })
const ordersBoard = createRoute({
  getParentRoute: () => rootRoute,
  path: "/orders-board",
  component: OrdersBoard,
})
const ordersTable = createRoute({
  getParentRoute: () => rootRoute,
  path: "/orders-table",
  component: OrdersTable,
})
const router = createRouter({
  routeTree: rootRoute.addChildren([home, ordersBoard, ordersTable, ...nav.routes()]),
  history: createHashHistory(),
})

export function BackofficeDemo() {
  return <RouterProvider router={router} />
}
