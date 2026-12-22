import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavScreen } from "@/components/ui/nav-screen"
import { NavShell } from "@/components/ui/nav-shell"
import { ToastStack } from "@/components/ui/toast"

import { backOffice } from "./admin/back-office"
import { locale } from "./admin/locale"
import { nav, router } from "./admin/nav"

function BackOffice() {
  const routed = useRoutedNav(nav)
  return (
    <NavShell nav={routed} brand={<span className="text-title-sm">Back office</span>}>
      <div className="flex flex-col gap-group p-inset-surface">
        <NavBreadcrumb nav={routed} />
        <NavScreen nav={routed} />
      </div>
    </NavShell>
  )
}

export function App() {
  return (
    <DataLayer app={backOffice} router={router} locale={locale}>
      <BackOffice />
      <ToastStack />
    </DataLayer>
  )
}
