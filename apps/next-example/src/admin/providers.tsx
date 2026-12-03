"use client"

import { createSession, dataLabelsEs, localPreferences } from "@eskais/app-sdk"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"
import { useMemo, useState, type ReactNode } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavShell } from "@/components/ui/nav-shell"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { nav } from "./nav"
import { canFor, type User } from "./permissions"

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

function AdminShell({ children }: { children: ReactNode }) {
  const routed = useRoutedNav(nav)
  return (
    <NavShell
      nav={routed}
      brand={<span className="text-title-sm">Backoffice</span>}
      storageKey="next-example-sidebar"
      labels={shellLabels}
      documentTitle={false}
    >
      <div className="flex flex-col gap-group p-inset-surface">
        <NavBreadcrumb nav={routed} />
        {children}
      </div>
    </NavShell>
  )
}

/** The browser's side of the app: the query cache, the Next.js router, the session from the server's user. */
export function AdminProviders({ user, children }: { user: User; children: ReactNode }) {
  const router = useNextRouter()
  const [client] = useState(() => createDataClient())
  const [preferences] = useState(() => localPreferences("next-example"))
  const session = useMemo(() => createSession({ user, can: canFor(user.role) }), [user])
  return (
    <DataLayer
      client={client}
      session={session}
      router={router}
      labels={dataLabelsEs}
      locale="es"
      preferences={preferences}
    >
      <AdminShell>{children}</AdminShell>
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}
