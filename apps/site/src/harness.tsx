import type { RouterAdapter } from "@eskais/app-sdk"
import { AppTestHarness } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { toast } from "@/components/ui/toast"

import { preloadRoute } from "./preload"
import { navigate, replaceNavigate, routeCommitted, routeFromPathname, subscribe } from "./router"

let pendingRoute: Promise<void> = Promise.resolve()

const siteRouter: RouterAdapter = {
  kind: "history",
  href: (to) => to,
  location: () => ({
    pathname: routeFromPathname(location.pathname),
    search: location.search,
    hash: location.hash,
  }),
  subscribe,
  navigate(to, options) {
    const clean = to.split(/[?#]/u)[0] ?? "/"
    const normalized = routeFromPathname(clean)
    pendingRoute = Promise.resolve(preloadRoute(normalized)).then(
      () => undefined,
      () => undefined,
    )
    if (options?.replace) replaceNavigate(normalized)
    else navigate(normalized)
  },
}

export function SiteTestHarness({ children }: { children: ReactNode }) {
  return (
    <AppTestHarness
      router={siteRouter}
      onReset={() => {
        toast.dismiss()
        document.documentElement.classList.remove("dark")
        delete document.documentElement.dataset.theme
        delete document.documentElement.dataset.density
        delete document.documentElement.dataset.radius
        delete document.documentElement.dataset.elevation
        delete document.documentElement.dataset.palette
        window.scrollTo(0, 0)
      }}
      onSettled={async () => {
        await pendingRoute
        await routeCommitted()
        const loadingSelector = "[data-site-pending]"
        if (typeof document !== "undefined") {
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => resolve())
          })
          if (document.querySelector(loadingSelector) !== null) {
            await new Promise<void>((resolve) => {
              const check = () => {
                if (document.querySelector(loadingSelector) === null) {
                  observer.disconnect()
                  resolve()
                }
              }
              const observer = new MutationObserver(check)
              observer.observe(document.documentElement, { subtree: true, childList: true })
              check()
            })
          }
          if ("fonts" in document) {
            await document.fonts.ready
          }
        }
      }}
    >
      {children}
    </AppTestHarness>
  )
}
