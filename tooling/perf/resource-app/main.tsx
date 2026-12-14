import { createSession, historyRouter, ResourceFormMode } from "@eskais/app-sdk"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"
import { createRoot } from "react-dom/client"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavScreen } from "@/components/ui/nav-screen"
import { NavShell } from "@/components/ui/nav-shell"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { locale, nav } from "./resources"

import "./index.css"

const client = createDataClient()
const router = historyRouter()
const session = createSession({ user: { name: "Ana Ruiz" } })
const form = window.location.search.includes("form=dialog") ? ResourceFormMode.dialog : ResourceFormMode.page

function Admin() {
  const routed = useRoutedNav(nav)
  return (
    <NavShell nav={routed} brand={<span className="text-title-sm">Store</span>}>
      <div className="flex flex-col gap-group p-inset-surface">
        <NavBreadcrumb nav={routed} />
        <NavScreen nav={routed} form={form} />
      </div>
    </NavShell>
  )
}

const root = document.querySelector("#root")
if (root)
  createRoot(root).render(
    <DataLayer client={client} session={session} router={router} locale={locale}>
      <Admin />
      <ToastStack />
    </DataLayer>,
  )
