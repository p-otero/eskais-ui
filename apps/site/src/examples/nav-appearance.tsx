import { memoryPreferences } from "@eskais/app-sdk/settings"
import { defineAppearance } from "@eskais/app-sdk/appearance"
import { useAppearance } from "@eskais/app-sdk/settings/react"
import type { ReactNode } from "react"

import { NavAppearance } from "@/components/ui/nav-appearance"
import { cn } from "@/lib/utils"

import { Backoffice } from "./app-sdk-backoffice"

const appearance = defineAppearance({
  id: "docs-appearance",
  storage: memoryPreferences(),
  organization: { storage: memoryPreferences() },
  crossTab: false,
})

function Preview({ children }: { children: ReactNode }) {
  const { className, ...attributes } = appearance.attributes(useAppearance(appearance))
  return (
    <div {...attributes} className={cn("rounded-surface bg-background p-inset-surface text-foreground", className)}>
      {children}
    </div>
  )
}

export default function NavAppearanceDemo() {
  return (
    <Backoffice>
      {() => (
        <Preview>
          <NavAppearance appearance={appearance} className="max-w-xl" />
        </Preview>
      )}
    </Backoffice>
  )
}
