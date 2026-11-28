import { useEffect, useState } from "react"

import { readSeeds } from "../theme-seeds"
import { contrastRatio, type Seeds } from "../theme-snippet"

type Measured = {
  seeds: Seeds
  primary: number | null
  text: number | null
  link: number | null
}

const themeDefaults: Measured = {
  seeds: { brand: "oklch(0.205 0 0)", linkBrand: "oklch(0.55 0.2 260)", neutralHue: 0, neutralChroma: 0, radius: 1 },
  primary: null,
  text: null,
  link: null,
}

function measure(): Measured {
  return {
    seeds: readSeeds(),
    primary: contrastRatio("var(--primary-foreground)", "var(--primary)"),
    text: contrastRatio("var(--foreground)", "var(--background)"),
    link: contrastRatio("var(--link)", "var(--muted)"),
  }
}

const remeasureAfterAppearanceWrites = (set: (measured: Measured) => void) =>
  requestAnimationFrame(() => set(measure()))

type Subscribable = { subscribe: (listener: () => void) => () => void }

type Sources = {
  colorScheme: Subscribable
  theme: Subscribable
  palette: Subscribable
  density: Subscribable
  radius: Subscribable
}

function useThemeMeasurements(appearance: Sources, store: Subscribable) {
  const [measured, setMeasured] = useState(themeDefaults)
  useEffect(() => {
    const frame = remeasureAfterAppearanceWrites(setMeasured)
    const { colorScheme, theme, palette, density, radius } = appearance
    const stops = [colorScheme, theme, palette, density, radius, store].map((source) =>
      source.subscribe(() => remeasureAfterAppearanceWrites(setMeasured)),
    )
    return () => {
      cancelAnimationFrame(frame)
      for (const stop of stops) stop()
    }
  }, [appearance, store])
  return [measured, setMeasured] as const
}

export { measure, useThemeMeasurements }
