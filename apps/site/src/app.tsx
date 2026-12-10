import { createElement, Suspense, use } from "react"

import { Appearance } from "@/components/ui/appearance"
import { SkipLink } from "@/components/ui/skip-link"
import { Spinner } from "@/components/ui/spinner"
import { ToastStack } from "@/components/ui/toast"

import { AgentApproval } from "./agent"
import { appearance } from "./appearance"
import { SiteTopbar } from "./header"
import { useRadiusParam } from "./hooks/use-hero-variant"
import { usePageHead } from "./hooks/use-page-head"
import { isDocs, loadDocs, loadLanding, loadNotFound, loadViewport } from "./preload"
import { useRoute } from "./router"

function Loading() {
  return (
    <div className="flex flex-1 items-center justify-center py-section">
      <Spinner label="Loading page" />
    </div>
  )
}

function Page({ route }: { route: string }) {
  if (route === "/") return createElement(use(loadLanding()).Landing)
  if (isDocs(route)) return createElement(use(loadDocs(route)).DocsRoutes, { route })
  if (route === "/debug/viewport") return createElement(use(loadViewport()).ViewportDebug)
  return createElement(use(loadNotFound()).NotFound)
}

function App() {
  const route = useRoute()
  usePageHead(route)
  useRadiusParam()
  return (
    <Appearance appearance={appearance} script={false}>
      <SkipLink>Skip to content</SkipLink>
      <div data-slot="site" className="flex min-h-full flex-col">
        {!isDocs(route) && <SiteTopbar />}
        <Suspense fallback={<Loading />}>
          <Page route={route} />
        </Suspense>
      </div>
      <ToastStack />
      <AgentApproval />
    </Appearance>
  )
}

export { App }
