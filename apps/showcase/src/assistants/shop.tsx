import type { ReactNode } from "react"

import { Link } from "@/components/ui/link"
import { usePagePath } from "@/components/ui/use-page-assistant"

import { CatalogScreen } from "./catalog-screen"
import { SettingsScreen } from "./settings-screen"

const settingsRoute = "#/settings"

function goTo(href: string) {
  history.pushState(null, "", href)
}

/** A shop's back office with two screens and a client router, for an assistant to work on. */
function Shop({ children }: { children?: ReactNode }) {
  const path = usePagePath()
  return (
    <div data-assistant-room className="min-h-dvh bg-background">
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-5xl gap-group px-inset-surface pt-inset-surface text-body-sm"
      >
        <Link href="#/" onNavigate={goTo}>
          Catalog
        </Link>
        <Link href={settingsRoute} onNavigate={goTo}>
          Settings
        </Link>
      </nav>
      {path.endsWith(settingsRoute) ? <SettingsScreen /> : <CatalogScreen />}
      {children}
    </div>
  )
}

export { goTo, Shop }
