"use client"

import { useSettings } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { preferences } from "./preferences"

/** The chosen density for everything inside: the server's value on the first render, the new one once saved. */
export function DensityScope({ children }: { children: ReactNode }) {
  const { values } = useSettings(preferences)
  return (
    <div data-density={values.density} className="contents">
      {children}
    </div>
  )
}
