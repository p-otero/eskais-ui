"use client"

import { useSettings } from "@eskais/app-sdk/settings/react"
import type { ReactNode } from "react"

import { preferences } from "./preferences"

export function DensityScope({ children }: { children: ReactNode }) {
  const { values } = useSettings(preferences)
  return (
    <div data-density={values.density} className="contents">
      {children}
    </div>
  )
}
