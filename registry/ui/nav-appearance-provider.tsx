"use client"

import type { AppearanceSettings } from "@eskais/app-sdk/appearance"
import { useAppearance } from "@eskais/app-sdk/settings/react"
import { useState, type ReactNode } from "react"

import { Appearance, createAppearance } from "@/components/ui/appearance"
import { useAppearanceTarget } from "@/components/ui/use-nav-appearance"

type NavAppearanceProviderProps<Theme extends string, Palette extends string> = {
  appearance: AppearanceSettings<Theme, Palette>
  children?: ReactNode
}

/**
 * Keeps `.dark`, `data-color-scheme`, `data-theme`, `data-palette`, `data-density` and `data-radius` on `<html>` set to
 * the look `defineAppearance` puts in effect, previews included. Render it once, near the app's root.
 */
function NavAppearanceProvider<Theme extends string, Palette extends string>({
  appearance,
  children,
}: NavAppearanceProviderProps<Theme, Palette>) {
  const values = useAppearance(appearance)
  const [look] = useState(() =>
    createAppearance<Theme, Palette>({
      ...values,
      themes: appearance.choices.theme,
      palettes: appearance.choices.palette,
    }),
  )
  useAppearanceTarget(appearance, look)
  return (
    <Appearance appearance={look} script={false}>
      {children}
    </Appearance>
  )
}

export { NavAppearanceProvider }
export type { NavAppearanceProviderProps }
