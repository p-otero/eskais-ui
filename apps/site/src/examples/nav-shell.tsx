import type { CSSProperties } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavShell } from "@/components/ui/nav-shell"
import { ResourcePage } from "@/components/ui/resource-page"

import { Backoffice, customers } from "./app-sdk-backoffice"

const pane = { "--shell-height": "36rem" } as CSSProperties

export default function NavShellDemo() {
  return (
    <Backoffice>
      {(nav) => (
        <div className="h-144 w-full overflow-y-auto rounded-surface border bg-background">
          <NavShell
            nav={nav}
            brand="Backoffice"
            as="div"
            style={pane}
            mainId="nav-shell-demo-main"
            storageKey="docs-nav-shell"
          >
            <div className="flex flex-col gap-group p-inset-surface">
              <NavBreadcrumb nav={nav} />
              <ResourcePage resource={customers} />
            </div>
          </NavShell>
        </div>
      )}
    </Backoffice>
  )
}
