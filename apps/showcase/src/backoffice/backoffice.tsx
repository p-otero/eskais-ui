import { count, dataLabelsEs, defineNav, localPreferences, navItem, tanstackRouter, type Nav } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  type AnyRoute,
} from "@tanstack/react-router"
import { SettingsIcon } from "lucide-react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavShell } from "@/components/ui/nav-shell"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceImport } from "@/components/ui/resource-import"
import { tanstackRoutes } from "@/components/ui/resource-routes"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { countries, customerImport, customers, orders, OrderStatus, segments, session } from "./resources"

const client = createDataClient()

const shellLabels = {
  sidebar: "Principal",
  mobileNav: "Barra inferior",
  openSearch: "Buscar",
  palette: "Paleta de comandos",
  search: "Busca una página o un comando",
  empty: "Sin resultados",
  more: "Más",
  skipToContent: "Ir al contenido",
  openNavigation: "Abrir navegación",
  closeNavigation: "Cerrar navegación",
  collapseSidebar: "Plegar la barra lateral",
  expandSidebar: "Desplegar la barra lateral",
}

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
        navItem(customers, { mobile: true }),
        navItem(orders, { shortcut: "g o", mobile: true, badge: count(orders, { status: [OrderStatus.pending] }) }),
      ],
    },
    {
      group: "reference",
      label: "Datos maestros",
      collapsible: true,
      items: [navItem(countries), navItem(segments)],
    },
    {
      group: "system",
      label: "Sistema",
      items: [{ id: "settings", label: "Ajustes", icon: SettingsIcon, to: "/settings", can: "settings.read" }],
    },
  ],
})

function Root() {
  return (
    <DataLayer client={client} session={session} router={nav.router} labels={dataLabelsEs} locale="es">
      <NavShell
        nav={nav}
        brand={<span className="text-title-sm">Backoffice</span>}
        storageKey="showcase-backoffice-sidebar"
        labels={shellLabels}
      >
        <div className="flex flex-col gap-group p-inset-surface">
          <NavBreadcrumb nav={nav} />
          <Outlet />
        </div>
      </NavShell>
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const rootRoute = createRootRoute({ component: Root })

const routeTree = rootRoute.addChildren([
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: function Home() {
      return (
        <PageLayout
          header={<PageHeader title="Backoffice" description="Clientes, pedidos y países sobre memoryService." />}
        >
          <p className="text-body text-muted-foreground">
            Elige una sección en la barra lateral, o pulsa g c para ir a clientes y n para dar uno de alta.
          </p>
          <div>
            <ResourceImport importer={customerImport} />
          </div>
        </PageLayout>
      )
    },
  }),
  ...nav.routes(),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: function Settings() {
      return <PageLayout header={<PageHeader title="Ajustes" />} />
    },
  }),
])

const router = createRouter({ routeTree, history: createHashHistory() })

function BackofficeDemo() {
  return <RouterProvider router={router} />
}

export { BackofficeDemo }
