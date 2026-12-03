import { count, dataLabelsEs, defineNav, localPreferences, navItem, tanstackRouter, type Nav } from "@eskais/app-sdk"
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

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavShell } from "@/components/ui/nav-shell"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceImport } from "@/components/ui/resource-import"
import { tanstackRoutes } from "@/components/ui/resource-routes"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { countries, customerImport, customers, orders, products, session, tags } from "./resources"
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
      label: "Operación",
      items: [
        navItem(orders, { mobile: true, badge: count(orders, { status: [OrderStatus.pending] }) }),
        navItem(customers, { mobile: true }),
      ],
    },
    { group: "catalog", label: "Catálogo", items: [navItem(products)] },
    { group: "reference", label: "Datos maestros", collapsible: true, items: [navItem(countries), navItem(tags)] },
  ],
})

function Root() {
  return (
    <DataLayer client={client} session={session} router={nav.router} labels={dataLabelsEs} locale="es">
      <NavShell nav={nav} brand={<span className="text-title-sm">Backoffice</span>} labels={shellLabels}>
        <div className="flex flex-col gap-group p-inset-surface">
          <NavBreadcrumb nav={nav} />
          <Outlet />
        </div>
      </NavShell>
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

function Home() {
  return (
    <PageLayout
      header={<PageHeader title="Backoffice" description="Pedidos, clientes y catálogo sobre memoryService." />}
    >
      <ResourceImport importer={customerImport} />
    </PageLayout>
  )
}

const rootRoute = createRootRoute({ component: Root })
const home = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home })
const router = createRouter({ routeTree: rootRoute.addChildren([home, ...nav.routes()]), history: createHashHistory() })

export function BackofficeDemo() {
  return <RouterProvider router={router} />
}
