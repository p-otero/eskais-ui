import type { RouterAdapter } from "@eskais/app-sdk"
import { AppTestHarness } from "@eskais/app-sdk/react"

import { Appearance } from "@/components/ui/appearance"
import { toast } from "@/components/ui/toast"

import { appearance } from "./appearance"
import {
  readShowcaseLocation,
  subscribeShowcaseLocation,
  syncShowcaseLocation,
  useShowcasePage,
  waitShowcasePageLoaded,
  type ShowcasePageLoader,
} from "./hooks/use-showcase-page"

const showcaseRouter: RouterAdapter = {
  kind: "history",
  href: (to) => to,
  location: readShowcaseLocation,
  subscribe: subscribeShowcaseLocation,
  navigate(to, options) {
    if (options?.replace) history.replaceState(null, "", to)
    else history.pushState(null, "", to)
    syncShowcaseLocation()
  },
}

function ShowcaseHarnessBody({ resolvePage }: { resolvePage: (params: URLSearchParams) => ShowcasePageLoader }) {
  const state = useShowcasePage(resolvePage)
  if (state.Component === null) return null
  const Current = state.Component
  return state.wrapAppearance ? (
    <Appearance appearance={appearance}>
      <Current key={state.key} />
    </Appearance>
  ) : (
    <Current key={state.key} />
  )
}

export function ShowcaseHarnessRoot({ resolvePage }: { resolvePage: (params: URLSearchParams) => ShowcasePageLoader }) {
  return (
    <AppTestHarness
      router={showcaseRouter}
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
        await waitShowcasePageLoaded()
        if (typeof document !== "undefined" && "fonts" in document) {
          await document.fonts.ready
        }
      }}
    >
      <ShowcaseHarnessBody resolvePage={resolvePage} />
    </AppTestHarness>
  )
}
