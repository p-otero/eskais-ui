import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavScreen } from "@/components/ui/nav-screen"
import { NavShell } from "@/components/ui/nav-shell"
import { ToastStack } from "@/components/ui/toast"

import { locale } from "./billing/locale"
import { nav, router } from "./billing/nav"
import { PaymentBanner } from "./payment-banner"

function Workspace() {
  const routed = useRoutedNav(nav)
  return (
    <NavShell nav={routed} brand={<span className="text-title-sm">Workspace</span>}>
      <div className="flex flex-col gap-group p-inset-surface">
        <PaymentBanner />
        <NavBreadcrumb nav={routed} />
        <NavScreen nav={routed} />
      </div>
    </NavShell>
  )
}

export function App() {
  return (
    <DataLayer router={router} locale={locale}>
      <Workspace />
      <ToastStack />
    </DataLayer>
  )
}
