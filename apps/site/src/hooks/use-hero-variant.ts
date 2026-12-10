import { useSyncExternalStore } from "react"

const HeroVariant = { a: "a", b: "b" } as const

type HeroVariant = (typeof HeroVariant)[keyof typeof HeroVariant]

const subscribeToNothing = () => () => {}

function readVariant(): HeroVariant | null {
  const value = new URLSearchParams(window.location.search).get("hero")
  return value === HeroVariant.a || value === HeroVariant.b ? value : null
}

function useHeroVariant() {
  return useSyncExternalStore(subscribeToNothing, readVariant, () => null)
}

export { HeroVariant, useHeroVariant }
