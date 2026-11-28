import type { ReactNode } from "react"

import { cssVars } from "@/lib/utils"

import { useHydrated } from "../hooks/use-hydrated"

/** Leaves `children` out of the prerendered page and keeps their place, so showing them moves nothing. */
function ClientOnly({ wide, narrow, children }: { wide: number; narrow: number; children: ReactNode }) {
  if (useHydrated()) return children
  return (
    <div
      data-slot="client-only"
      className="h-(--client-only-wide) w-full narrow:h-(--client-only-narrow)"
      style={cssVars({ "--client-only-wide": `${String(wide)}px`, "--client-only-narrow": `${String(narrow)}px` })}
    />
  )
}

export { ClientOnly }
