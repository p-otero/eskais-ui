import { createElement, lazy, Suspense, use } from "react"

import { Appearance } from "@/components/ui/appearance"
import { SkipLink } from "@/components/ui/skip-link"
import { Spinner } from "@/components/ui/spinner"
import { ToastStack } from "@/components/ui/toast"

import { AgentApproval } from "./agent"
import { appearance } from "./appearance"
import { SiteTopbar } from "./header"
import { usePageHead } from "./hooks/use-page-head"
import { isDocs, loadDocs, loadLanding, loadNotFound, loadViewport } from "./preload"
import { useCommitRoute, useRoute } from "./hooks/use-route"

const LazySiteTestHarness = lazy(() => import("./harness").then((module) => ({ default: module.SiteTestHarness })))
const HARNESS_ON = "1"
const harnessEnabled =
  typeof location !== "undefined" && new URLSearchParams(location.search).get("harness") === HARNESS_ON

function Loading() {
  return (
    <div data-site-pending="" className="flex flex-1 items-center justify-center py-section">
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

function SiteShell() {
  const route = useRoute()
  usePageHead(route)
  useCommitRoute(route)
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

function App() {
  if (harnessEnabled) {
    return (
      <Suspense fallback={null}>
        <LazySiteTestHarness>
          <SiteShell />
        </LazySiteTestHarness>
      </Suspense>
    )
  }
  return <SiteShell />
}

export { App }
